import type { TFunction } from 'i18next';

/**
 * The settings of a zm-next stage, described by the JSON Schema its plugin
 * ships (zm-next `docs/Worker_Control_Protocol.md`, "Plugin schemas"). Every
 * `x-` keyword is optional: an older zm-next has none, and the form still works.
 */
export interface SettingSchema {
  type?: string;
  title?: string;
  description?: string;
  default?: unknown;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: SettingSchema;
  properties?: Record<string, SettingSchema>;
  required?: string[];
  deprecated?: boolean;
  /** Most people should leave it alone. */
  'x-advanced'?: boolean;
  'x-unit'?: string;
  /** zm-api sets it, so it is never offered. */
  'x-server'?: boolean;
  /** The value that lets zm-next choose. */
  'x-auto'?: unknown;
  /** The values come from zm-api's model list. */
  'x-choices'?: 'models' | 'classes' | string;
}

export type Settings = Record<string, unknown>;

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The file name of a model. zm-api may send a path, or a reference to a stored model. */
export function modelName(value: unknown): string | null {
  if (isRecord(value)) return typeof value.$model === 'string' ? value.$model : null;
  if (typeof value !== 'string' || value === '') return null;
  return value.split(/[\\/]/).pop() || null;
}

/** The classes a stage can report, by id: its own list, else the chosen model's. `setting` gives what is in effect. */
export function classNames(
  setting: (key: string) => unknown,
  models: { name: string; class_names?: string[] | null }[],
): string[] | undefined {
  const own = setting('class_names');
  if (Array.isArray(own) && own.length > 0) return own.map(String);
  return models.find((m) => m.name === modelName(setting('model_path')))?.class_names ?? undefined;
}

/** What to call a setting: its title, or its key in words. */
export function settingLabel(key: string, schema: SettingSchema): string {
  if (schema.title) return schema.title;
  const words = key.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const isGroup = (s: SettingSchema) => s.type === 'object' && s.properties != null;

/** The settings a form offers, groups last, in the order of `only`: not zm-api's own, and a deprecated one only while it is set. */
export function offeredSettings(schema: SettingSchema, value: Settings, only?: ReadonlySet<string>): [string, SettingSchema][] {
  const place = new Map([...(only ?? [])].map((key, i) => [key, i]));
  return Object.entries(schema.properties ?? {}).filter(([key, s]) =>
    !s['x-server'] && (!s.deprecated || key in value) && (!only || only.has(key)))
    .sort(([a, x], [b, y]) => Number(isGroup(x)) - Number(isGroup(y)) || (place.get(a) ?? 0) - (place.get(b) ?? 0));
}

/** `value` with one setting changed. `undefined`, and an object left empty, take the setting out. */
export function withSetting(value: Settings, key: string, next: unknown): Settings {
  const out = { ...value };
  if (next === undefined || (isRecord(next) && Object.keys(next).length === 0)) delete out[key];
  else out[key] = next;
  return out;
}

/** What a list or number box commits: the parsed value, or the text itself for {@link checkSettings} to refuse. */
export function parseList(text: string, item: SettingSchema | undefined): unknown {
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  if (item?.type !== 'integer' && item?.type !== 'number') return parts;
  return parts.map((p) => (Number.isFinite(Number(p)) ? Number(p) : p));
}

type Translate = TFunction;
/** Setting path, such as `motion.min_cells`, to what is wrong with it. */
export type SettingErrors = Record<string, string>;

function checkValue(s: SettingSchema, v: unknown, path: string, t: Translate, out: SettingErrors) {
  switch (s.type) {
    case 'integer':
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) out[path] = t('Enter a number.');
      else if (s.type === 'integer' && !Number.isInteger(v)) out[path] = t('Enter a whole number.');
      else if (s.minimum != null && v < s.minimum) out[path] = t('Must be {{min}} or more.', { min: s.minimum });
      else if (s.maximum != null && v > s.maximum) out[path] = t('Must be {{max}} or less.', { max: s.maximum });
      else if (s.exclusiveMinimum != null && v <= s.exclusiveMinimum) out[path] = t('Must be more than {{min}}.', { min: s.exclusiveMinimum });
      else if (s.exclusiveMaximum != null && v >= s.exclusiveMaximum) out[path] = t('Must be less than {{max}}.', { max: s.exclusiveMaximum });
      return;
    case 'array':
      if (!Array.isArray(v)) return;
      if (s.minItems != null && v.length < s.minItems) out[path] = t('Needs at least {{n}}.', { n: s.minItems });
      else if (s.maxItems != null && v.length > s.maxItems) out[path] = t('Takes at most {{n}}.', { n: s.maxItems });
      else if (s.items) v.forEach((item, i) => checkValue(s.items!, item, `${path}[${i}]`, t, out));
      return;
    case 'object':
      if (isRecord(v)) Object.assign(out, checkSettings(s, v, t, path));
  }
}

/**
 * What the form can tell is wrong before asking zm-api, which checks
 * everything again. Unset settings are fine: they have a default.
 */
export function checkSettings(schema: SettingSchema, value: Settings, t: Translate, path = ''): SettingErrors {
  const out: SettingErrors = {};
  for (const [key, v] of Object.entries(value)) {
    const s = schema.properties?.[key];
    if (s) checkValue(s, v, path ? `${path}.${key}` : key, t, out);
  }
  return out;
}

/** The message for a setting, or for anything inside it. */
export function errorAt(errors: SettingErrors, path: string): string | undefined {
  if (errors[path]) return errors[path];
  return Object.entries(errors).find(([p]) => p.startsWith(`${path}.`) || p.startsWith(`${path}[`))?.[1];
}

/** zm-api's `details` as {@link SettingErrors}. Whatever names no setting is left to the error's own message. */
export function errorsFromDetails(details: unknown): SettingErrors {
  const out: SettingErrors = {};
  if (!Array.isArray(details)) return out;
  for (const d of details) {
    // A refused save sends pairs, a check sends objects.
    const [path, message] = Array.isArray(d) ? d : isRecord(d) ? [d.path, d.message] : [];
    if (typeof path === 'string' && path) out[path] = String(message ?? '');
  }
  return out;
}
