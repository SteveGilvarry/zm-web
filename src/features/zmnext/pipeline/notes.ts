import type { DetectionModel } from '@/api/zmnext';
import { modelName, isRecord, type Settings } from '../schema/pluginSchema';
import type { PluginInfo } from './plugins';
import { SECOND_STREAM } from './startingPoint';
import { betterFormat, missingSource, publishedBy, wrongFormat, type Placed } from './stages';

type Infos = ReadonlyMap<string, PluginInfo>;

/** What this server has for its stages to work with. */
export interface ServerParts {
  /** Null while it isn't known. */
  models: DetectionModel[] | null;
  /** The model a detector that names none runs. It finds objects, so it is no use to a stage after faces or plates. */
  serverModel: string | null;
  /** The monitor has a second stream. */
  secondStream: boolean;
}

/** Why a kind of stage does nothing on this server. */
export type Obstacle = 'size' | 'model';

export function obstacles(info: PluginInfo, { models, serverModel }: Pick<ServerParts, 'models' | 'serverModel'>): Obstacle[] {
  const others = models?.filter((m) => m.name !== serverModel).length;
  return [
    ...(info.needsSize ? ['size' as const] : []),
    ...(others != null && others < info.ownModels.length ? ['model' as const] : []),
  ];
}

/** Something about a stage that runs and may still do nothing. */
export type Note =
  | { kind: Obstacle | 'unsent' | 'noRules' | 'clientName' | 'noStream' }
  /** `add`: the stages that would give it something to work on. */
  | { kind: 'missing'; add: string[] }
  | { kind: 'format'; has: string; better: string | null }
  | { kind: 'rule'; name: string; needs: 'area' | 'line' | 'pose' | 'track' };

/** What zm-api does something with by itself. Whatever else is found has to be sent somewhere. */
const KEPT = new Set(['detection', 'tracked_detection', 'motion', 'audio_event', 'description', 'review_assets']);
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
  const found = new Set(placed.flatMap((q) => infos.get(q.stage.kind)?.publishes ?? []));
  const isPoint = (v: unknown) => has(v, 2) && (v as unknown[]).slice(0, 2).every((n) => typeof n === 'number');
  // zm-next drops the whole rule for one bad corner.
  const isArea = (v: unknown) => has(v, 3) && (v as unknown[]).every(isPoint);
  const isLine = (v: unknown) => has(v, 2) && (v as unknown[]).slice(0, 2).every(isPoint);
  return (rules as unknown[]).flatMap((rule, i): Note[] => {
    if (!isRecord(rule)) return [];
    const inArea = rule.type === 'intrusion' || rule.type === 'loiter';
    const needs = (inArea || (rule.type === 'fall' && rule.polygon !== undefined)) && !isArea(rule.polygon) ? 'area'
      : rule.type === 'linecross' && !isLine(rule.line) ? 'line'
        : rule.type === 'fall' && !found.has('pose') ? 'pose'
          // With neither, the stage as a whole has nothing to work on, and says so.
          : (inArea || rule.type === 'linecross') && !found.has('tracked_detection') && found.has('pose') ? 'track' : null;
    return needs ? [{ kind: 'rule', name: typeof rule.name === 'string' && rule.name ? rule.name : String(i + 1), needs }] : [];
  });
}

export function notesOn(p: Placed, placed: Placed[], infos: Infos, server: ServerParts): Note[] {
  const { stage } = p;
  const info = infos.get(stage.kind);
  if (!info) return [];
  const sized = Number(stage.cfg.frame_width) > 0;
  const missing = missingSource(stage, placed, infos);
  const published = publishedBy(info, stage.cfg);
  const results = published.some((e) => KEPT.has(e)) ? [] : published;
  const streams = stage.cfg.stream_filter;
  const clientName = (s: Placed['stage']) => s.cfg.client_id ?? MQTT_NAME;
  const sharesName = () => clientName(stage) === MQTT_NAME
    || placed.some((q) => q.stage !== stage && q.stage.kind === stage.kind && clientName(q.stage) === clientName(stage));
  return [
    ...obstacles(info, server)
      // Written by hand, the size is there. A model it names was found, or zm-api would refuse it.
      .filter((o) => (o === 'size' ? !sized : !info.ownModels.every((key) => modelName(stage.cfg[key]))))
      .map((kind) => ({ kind })),
    ...(missing ? [{ kind: 'missing' as const, add: missing.filter((i) => obstacles(i, server).length === 0).map((i) => i.label) }] : []),
    ...(wrongFormat(p, infos) ? [{ kind: 'format' as const, has: p.format!, better: betterFormat(p, placed, infos) }] : []),
    ...(!server.secondStream && Array.isArray(streams) && streams.length === 1 && streams[0] === SECOND_STREAM ? [{ kind: 'noStream' as const }] : []),
    ...(stage.kind === 'analytics_rules' ? ruleNotes(p, placed, infos) : []),
    ...(results.length > 0 && !received(p, results, placed, infos) ? [{ kind: 'unsent' as const }] : []),
    ...(stage.kind === 'output_mqtt' && sharesName() ? [{ kind: 'clientName' as const }] : []),
  ];
}

/**
 * What a new stage starts with. Two connections with one client name keep
 * throwing each other off the broker, and the messages don't say which
 * monitor they are about, so MQTT gets a name and a topic of the monitor's own.
 */
export function firstSettings(kind: string, monitorId: number, placed: Placed[]): Settings {
  if (kind !== 'output_mqtt') return {};
  const taken = new Set(placed.map((p) => p.stage.cfg.client_id));
  const own = `${MQTT_NAME}-${monitorId}`;
  let name = own;
  for (let n = 2; taken.has(name); n += 1) name = `${own}-${n}`;
  return { client_id: name, base_topic: `${MQTT_NAME}/${monitorId}` };
}
