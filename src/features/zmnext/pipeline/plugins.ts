import type { ZmNextPlugin } from '@/api/zmnext';
import { HAS_DEFAULT_MODEL } from '../detectors';
import { isRecord, type SettingSchema } from '../schema/pluginSchema';

/** Compressed video as the camera sends it, or the pictures a decoder makes of it. */
export type Frames = 'compressed' | 'decoded';

/** What a kind of stage says about itself, ready for the editor. */
export interface PluginInfo {
  kind: string;
  label: string;
  summary?: string;
  group: string;
  /** Null when it describes no settings: they are edited as JSON. */
  schema: SettingSchema | null;
  /** The video it reads. Absent: any, or none at all. */
  takes?: Frames;
  /** The video it passes to the stages below. Absent: what it was given. */
  sends?: Frames;
  /** The pixel formats it reads. Empty: any. */
  pixels: string[];
  /** It does nothing unless another stage publishes one of these. */
  needs: string[];
  publishes: string[];
  /** Whether to offer it. The others still show where a pipeline has one. */
  offered: boolean;
  /** It does nothing until it is told the size of its pictures, and zm-api doesn't tell it. */
  needsSize: boolean;
  /** The settings that name a model it can't do without, and that the server has no default for. */
  ownModels: string[];
}

/** In the order a pipeline is usually built. An unknown group goes last. */
export const GROUPS = ['detect', 'track', 'understand', 'output', 'motion', 'video'] as const;

/** zm-api adds these itself. */
const COMPOSED = new Set(['source', 'record']);
/** `zones` is read by no other stage yet, and masks and the synopsis are set up elsewhere. */
const NOT_OFFERED = new Set(['capture_rtsp_multi', 'capture_file', 'store', 'zones', 'privacy_mask', 'review_export', 'hello']);

/** These work the size of their pictures out, or have it from zm-api. */
const KNOWS_SIZE = new Set(['lpr', 'zones', 'privacy_mask', 'motion_pixel_diff', 'review_export']);

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const frames = (v: unknown): Frames | undefined => (v === 'compressed' || v === 'decoded' ? v : undefined);

/** The plugin's settings as zm-api takes them: it fills in the server's own model where a detector names none. */
function settingsOf(kind: string, s: Record<string, unknown>): SettingSchema | null {
  if (!isRecord(s.properties)) return null;
  const schema = s as SettingSchema;
  return HAS_DEFAULT_MODEL.has(kind) ? { ...schema, required: schema.required?.filter((k) => k !== 'model_path') } : schema;
}

export function describePlugins(plugins: ZmNextPlugin[]): Map<string, PluginInfo> {
  const schemas = plugins.map((p) => ({ kind: p.kind, s: isRecord(p.schema) ? p.schema : {} }));
  // A zm-next that labels its plugins leaves the label off those that are not for users.
  const labelled = schemas.some(({ s }) => isRecord(s['x-ui']));
  return new Map(schemas.map(({ kind, s }) => {
    const ui = isRecord(s['x-ui']) ? s['x-ui'] : {};
    const fr = isRecord(s['x-frames']) ? s['x-frames'] : {};
    const ev = isRecord(s['x-events']) ? s['x-events'] : {};
    const group = typeof ui.group === 'string' ? ui.group : 'other';
    const schema = settingsOf(kind, s);
    return [kind, {
      kind,
      label: typeof ui.label === 'string' ? ui.label : kind,
      summary: typeof ui.summary === 'string' ? ui.summary : undefined,
      group,
      schema,
      takes: frames(fr.in),
      sends: frames(fr.out),
      pixels: strings(fr.pixels),
      needs: strings(ev.in),
      publishes: strings(ev.out),
      offered: !NOT_OFFERED.has(kind) && !COMPOSED.has(group) && (!labelled || isRecord(s['x-ui'])),
      needsSize: schema?.properties?.frame_width?.['x-server'] === true && !KNOWS_SIZE.has(kind),
      ownModels: (schema?.required ?? []).filter((key) => schema?.properties?.[key]?.['x-choices'] === 'models'),
    }];
  }));
}
