import type { DetectionModel } from '@/api/zmnext';
import { modelName, isRecord, type Settings } from '../schema/pluginSchema';
import type { PluginInfo } from './plugins';
import { betterFormat, missingSource, wrongFormat, type Placed } from './stages';

type Infos = ReadonlyMap<string, PluginInfo>;

/** What this server has for its stages to work with. */
export interface ServerParts {
  /** Null while it isn't known. */
  models: DetectionModel[] | null;
  /** The model a detector that names none runs. It finds objects, so it is no use to a stage after faces or plates. */
  serverModel: string | null;
}

/** Why a kind of stage does nothing on this server. */
export type Obstacle = 'size' | 'model';

export function obstacles(info: PluginInfo, { models, serverModel }: ServerParts): Obstacle[] {
  const others = models?.filter((m) => m.name !== serverModel).length;
  return [
    ...(info.needsSize ? ['size' as const] : []),
    ...(others != null && others < info.ownModels.length ? ['model' as const] : []),
  ];
}

/** Something about a stage that runs and may still do nothing. */
export type Note =
  | { kind: Obstacle | 'unsent' | 'noRules' | 'clientName' }
  /** `add`: the stages that would give it something to work on. */
  | { kind: 'missing'; add: string[] }
  | { kind: 'format'; has: string; better: string | null }
  | { kind: 'rule'; name: string; needs: 'area' | 'line' | 'pose' };

/** What zm-api does something with by itself. Whatever else is found has to be sent somewhere. */
const KEPT = new Set(['detection', 'tracked_detection', 'motion', 'audio_event', 'description', 'segmentation', 'background_plate', 'review_assets']);
const MQTT_NAME = 'zm-next';

const has = (list: unknown, n: number) => Array.isArray(list) && list.length >= n;

/** Whether any of `events` reach another stage that uses them, or an output that sends them. */
function received(p: Placed, events: string[], placed: Placed[], infos: Infos): boolean {
  return placed.some((q) => {
    const info = q.stage === p.stage ? undefined : infos.get(q.stage.kind);
    if (!info) return false;
    if (info.group !== 'output' || info.needs.length > 0) return info.needs.some((e) => events.includes(e));
    const only = q.stage.cfg.event_types;
    return !has(only, 1) || events.some((e) => (only as unknown[]).includes(e));
  });
}

function ruleNotes(p: Placed, placed: Placed[], infos: Infos): Note[] {
  const { rules } = p.stage.cfg;
  if (!has(rules, 1)) return [{ kind: 'noRules' }];
  const pose = placed.some((q) => infos.get(q.stage.kind)?.publishes.includes('pose'));
  return (rules as unknown[]).flatMap((rule, i): Note[] => {
    if (!isRecord(rule)) return [];
    const needs = (rule.type === 'intrusion' || rule.type === 'loiter') && !has(rule.polygon, 3) ? 'area'
      : rule.type === 'linecross' && !has(rule.line, 2) ? 'line'
        : rule.type === 'fall' && !pose ? 'pose' : null;
    return needs ? [{ kind: 'rule', name: typeof rule.name === 'string' && rule.name ? rule.name : String(i + 1), needs }] : [];
  });
}

export function notesOn(p: Placed, placed: Placed[], infos: Infos, server: ServerParts): Note[] {
  const { stage } = p;
  const info = infos.get(stage.kind);
  if (!info) return [];
  const sized = Number(stage.cfg.frame_width) > 0;
  const missing = missingSource(stage, placed, infos);
  const results = info.publishes.some((e) => KEPT.has(e)) ? [] : info.publishes;
  return [
    ...obstacles(info, server)
      // Written by hand, the size is there. A model it names was found, or zm-api would refuse it.
      .filter((o) => (o === 'size' ? !sized : !info.ownModels.every((key) => modelName(stage.cfg[key]))))
      .map((kind) => ({ kind })),
    ...(missing ? [{ kind: 'missing' as const, add: missing.filter((i) => obstacles(i, server).length === 0).map((i) => i.label) }] : []),
    ...(wrongFormat(p, infos) ? [{ kind: 'format' as const, has: p.format!, better: betterFormat(p, placed, infos) }] : []),
    ...(stage.kind === 'analytics_rules' ? ruleNotes(p, placed, infos) : []),
    ...(results.length > 0 && !received(p, results, placed, infos) ? [{ kind: 'unsent' as const }] : []),
    ...(stage.kind === 'output_mqtt' && (stage.cfg.client_id ?? MQTT_NAME) === MQTT_NAME ? [{ kind: 'clientName' as const }] : []),
  ];
}

/**
 * What a new stage starts with. Two connections with one client name keep
 * throwing each other off the broker, and the messages don't say which
 * monitor they are about, so MQTT gets a name and a topic of the monitor's own.
 */
export function firstSettings(kind: string, monitorId: number, others: number): Settings {
  if (kind !== 'output_mqtt') return {};
  const own = `${monitorId}${others > 0 ? `-${others + 1}` : ''}`;
  return { client_id: `${MQTT_NAME}-${own}`, base_topic: `${MQTT_NAME}/${monitorId}` };
}
