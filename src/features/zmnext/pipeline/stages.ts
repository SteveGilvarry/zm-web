import { isRecord, type SettingErrors, type Settings } from '../schema/pluginSchema';
import type { Frames, PluginInfo } from './plugins';

/** One stage of a pipeline as the editor holds it. */
export interface Stage {
  /** Stays with the stage while it is renamed or moved. */
  key: string;
  id: string;
  kind: string;
  cfg: Settings;
  /** Whatever else the node holds (`queue_depth`), kept as it is. */
  rest: Record<string, unknown>;
  children: Stage[];
}

let lastKey = 0;
const newKey = () => `s${++lastKey}`;

/** The stages of a graph. Null for something that isn't one. */
export function stagesFromGraph(graph: unknown): Stage[] | null {
  const read = (nodes: unknown): Stage[] | null => {
    if (!Array.isArray(nodes)) return null;
    const out: Stage[] = [];
    for (const node of nodes) {
      if (!isRecord(node) || typeof node.kind !== 'string') return null;
      const { id, kind, cfg, config, children, ...rest } = node;
      const below = children === undefined ? [] : read(children);
      const settings = cfg ?? config ?? {};
      if (!below || !isRecord(settings)) return null;
      out.push({ key: newKey(), id: typeof id === 'string' ? id : '', kind, cfg: settings, rest, children: below });
    }
    return out;
  };
  return isRecord(graph) ? read(graph.plugins) : null;
}

export function graphFromStages(stages: Stage[]): { plugins: Record<string, unknown>[] } {
  const write = (s: Stage): Record<string, unknown> => ({
    ...(s.id && { id: s.id }),
    kind: s.kind,
    ...s.rest,
    cfg: s.cfg,
    ...(s.children.length > 0 && { children: s.children.map(write) }),
  });
  return { plugins: stages.map(write) };
}

/** A stage with where it sits and the video that reaches it. */
export interface Placed {
  stage: Stage;
  depth: number;
  parent: Stage | null;
  /** `plugins[0].children[1]`, as zm-api names it. */
  path: string;
  gets: Frames;
  /** The stage that made the pictures it gets, and their format. */
  decoder: Stage | null;
  format?: string;
}

type Infos = ReadonlyMap<string, PluginInfo>;

/** What a stage tells the others. One that lets you choose sends only what is chosen. */
export function publishedBy(info: PluginInfo, cfg: Settings = {}): string[] {
  const chosen = cfg.event_type ?? info.schema?.properties?.event_type?.default;
  return typeof chosen === 'string' && info.publishes.includes(chosen) ? [chosen] : info.publishes;
}

/** The format a decoder makes, `gray8` being another name for `gray`. */
function formatOf(stage: Stage, info: PluginInfo | undefined): string | undefined {
  const f = stage.cfg.output_format ?? info?.schema?.properties?.output_format?.default;
  return f === 'gray8' ? 'gray' : typeof f === 'string' ? f : undefined;
}

/** Every stage from the top down, each before the ones below it. */
export function placeStages(stages: Stage[], infos: Infos): Placed[] {
  const out: Placed[] = [];
  const walk = (list: Stage[], base: string, above: Omit<Placed, 'stage' | 'path'>) => {
    list.forEach((stage, i) => {
      const path = `${base}[${i}]`;
      out.push({ ...above, stage, path });
      const info = infos.get(stage.kind);
      const sends = info?.sends ?? above.gets;
      const makes = info?.sends === 'decoded';
      walk(stage.children, `${path}.children`, {
        depth: above.depth + 1,
        parent: stage,
        gets: sends,
        decoder: sends === 'compressed' ? null : makes ? stage : above.decoder,
        format: sends === 'compressed' ? undefined : makes ? formatOf(stage, info) : above.format,
      });
    });
  };
  walk(stages, 'plugins', { depth: 0, parent: null, gets: 'compressed', decoder: null });
  return out;
}

/** Zm-next refuses a stage that gets video it can't read. */
export const cannotRead = (p: Placed, infos: Infos): boolean => {
  const takes = infos.get(p.stage.kind)?.takes;
  return takes != null && takes !== p.gets;
};
/** It runs, but does nothing useful with pictures in this format. */
export const wrongFormat = (p: Placed, infos: Infos): boolean => {
  const pixels = infos.get(p.stage.kind)?.pixels ?? [];
  return !cannotRead(p, infos) && p.gets === 'decoded' && p.format != null && pixels.length > 0 && !pixels.includes(p.format);
};

/** A format of its decoder that this stage and every other one it feeds can read. */
export function betterFormat(p: Placed, placed: Placed[], infos: Infos): string | null {
  if (!p.decoder) return null;
  const offered = infos.get(p.decoder.kind)?.schema?.properties?.output_format?.enum ?? [];
  const fed = placed.filter((q) => q.decoder === p.decoder).map((q) => infos.get(q.stage.kind)?.pixels ?? []).filter((px) => px.length > 0);
  return (infos.get(p.stage.kind)?.pixels ?? []).find((f) => offered.includes(f) && fed.every((px) => px.includes(f))) ?? null;
}

/**
 * The kinds of stage that would give this one something to work on, when none
 * in the pipeline does. Null when it has what it needs. Events reach every
 * stage, so where the other one sits doesn't matter.
 */
export function missingSource(stage: Stage, placed: Placed[], infos: Infos): PluginInfo[] | null {
  const needs = infos.get(stage.kind)?.needs ?? [];
  // Number plates can be looked for in the whole picture, without a tracker.
  if (needs.length === 0 || (stage.kind === 'lpr' && stage.cfg.find_in === 'frame')) return null;
  const gives = (info: PluginInfo | undefined, cfg?: Settings) => info != null && publishedBy(info, cfg).some((e) => needs.includes(e));
  if (placed.some((q) => q.stage !== stage && gives(infos.get(q.stage.kind), q.stage.cfg))) return null;
  return [...infos.values()].filter((i) => i.offered && i.kind !== stage.kind && gives(i));
}

export function changeStage(stages: Stage[], key: string, change: (s: Stage) => Stage): Stage[] {
  return stages.map((s) => (s.key === key ? change(s) : { ...s, children: changeStage(s.children, key, change) }));
}

/** The stages without one, and all below it. */
export function withoutStage(stages: Stage[], key: string): Stage[] {
  return stages.filter((s) => s.key !== key).map((s) => ({ ...s, children: withoutStage(s.children, key) }));
}

/** `parentKey` null puts it straight under the camera. */
export function withStage(stages: Stage[], parentKey: string | null, stage: Stage): Stage[] {
  if (parentKey == null) return [...stages, stage];
  return changeStage(stages, parentKey, (s) => ({ ...s, children: [...s.children, stage] }));
}

export function countStages(stage: Stage): number {
  return 1 + stage.children.reduce((n, s) => n + countStages(s), 0);
}

const unread = (stages: Stage[], infos: Infos) => placeStages(stages, infos).filter((p) => cannotRead(p, infos)).length;

/** Where a stage may go, itself and all below it still able to read their video. Null is the camera. */
export function parentsFor(stages: Stage[], stage: Stage, infos: Infos): (Placed | null)[] {
  const others = withoutStage(stages, stage.key);
  const limit = unread(others, infos);
  return [null, ...placeStages(others, infos)].filter((p) =>
    unread(withStage(others, p?.stage.key ?? null, stage), infos) <= limit);
}

/** The stored secrets a stage uses. Each is called after the stage it was typed in, `output_mqtt.password`, and keeps that name. */
export const secretsOf = (stage: Stage): string[] =>
  Object.values(stage.cfg).flatMap((v) => (isRecord(v) && typeof v.$secret === 'string' ? [v.$secret] : []));

/** A name no other stage has, nor had when it stored a secret: a new secret under it would replace that one. */
export function freeId(stages: Stage[], kind: string, infos: Infos): string {
  const taken = new Set(placeStages(stages, infos).flatMap(({ stage }) =>
    [stage.id, ...secretsOf(stage).map((name) => name.slice(0, name.lastIndexOf('.')))]));
  if (!taken.has(kind)) return kind;
  let n = 2;
  while (taken.has(`${kind}_${n}`)) n += 1;
  return `${kind}_${n}`;
}

/**
 * Add a stage where it can run: under the selected one if that feeds it, else
 * the first that does, else under a decoder added for it.
 */
export function addStage(stages: Stage[], kind: string, selectedKey: string | null, infos: Infos, settings: Settings = {}): { stages: Stage[]; added: Stage } {
  const make = (k: string, inside: Stage[], cfg: Settings = {}): Stage =>
    ({ key: newKey(), id: freeId(inside, k, infos), kind: k, cfg, rest: {}, children: [] });
  const added = make(kind, stages, settings);
  const fits = (parentKey: string | null) => {
    const p = placeStages(withStage(stages, parentKey, added), infos).find((q) => q.stage.key === added.key)!;
    return !cannotRead(p, infos) && !wrongFormat(p, infos);
  };
  const candidates = [selectedKey, null, ...placeStages(stages, infos).map((p) => p.stage.key)];
  const place = candidates.find((k, i) => (i > 0 || k != null) && fits(k));
  if (place !== undefined) return { stages: withStage(stages, place, added), added };

  const decoder = [...infos.values()].find((i) => i.takes === 'compressed' && i.sends === 'decoded');
  if (!decoder) return { stages: withStage(stages, null, added), added };
  const formats = decoder.schema?.properties?.output_format?.enum ?? [];
  const format = infos.get(kind)?.pixels.find((f) => formats.includes(f));
  const above = make(decoder.kind, stages, format ? { output_format: format } : {});
  return { stages: withStage(stages, null, { ...above, children: [added] }), added };
}

/** Problems by stage key, then by setting. `''` is the stage itself. */
export type StageErrors = Record<string, SettingErrors>;

/** zm-api's paths, such as `plugins[0].children[1].cfg.iou_threshold`, as {@link StageErrors}. */
export function errorsByStage(errors: { path: string; message: string }[], placed: Placed[]): { byStage: StageErrors; other: string[] } {
  const byStage: StageErrors = {};
  const other: string[] = [];
  // The deepest stage whose path starts the error's.
  const deepest = [...placed].sort((a, b) => b.path.length - a.path.length);
  for (const { path, message } of errors) {
    const p = deepest.find((q) => path === q.path || path.startsWith(`${q.path}.`));
    if (!p) {
      other.push(message);
      continue;
    }
    const setting = /^\.(?:cfg|config)(?:\.(.+))?$/.exec(path.slice(p.path.length))?.[1] ?? '';
    (byStage[p.stage.key] ??= {})[setting] = message;
  }
  return { byStage, other };
}
