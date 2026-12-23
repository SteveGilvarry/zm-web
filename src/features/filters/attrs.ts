import {
  FILTER_ATTRS,
  type FilterAttr,
  type FilterAstField,
  type FilterOp,
  type FilterSortField,
} from '@/api/filters';
import { addCalendar, toUtcRfc3339, wallClockToEpoch } from '@/lib/timezone';

/**
 * How a term's value cell renders and how its value is compared.
 *
 *  string       free text, SQL-ish string compare
 *  number       numeric
 *  bool         0 / 1, compared with `=` (`Archived`)
 *  flag         0 / 1 action flag shown as False / True, only with IS / IS NOT
 *  datetime     `YYYY-MM-DD HH:MM:SS` or a relative expression (`-1 day`)
 *  date         `YYYY-MM-DD`
 *  time         `HH:MM:SS`
 *  weekday      0 = Monday … 6 = Sunday (MySQL WEEKDAY())
 *  monitor      monitor picker, value = monitor id
 *  monitorName  monitor picker, value = monitor name
 *  storage      storage-area picker, value = storage id
 *  group        monitor-group picker, value = group id
 *  tags         multi-select of tags, value = comma-joined tag ids
 *  zone         zone picker across every monitor, value = zone id
 *  state        run-state picker, value = state id
 *  server       server picker, value = server id / `ZM_SERVER_ID` / `NULL`
 *  exists       on-disk check: `false` / `true`, only with IS / IS NOT
 */
export type FilterAttrKind =
  | 'string' | 'number' | 'bool' | 'flag' | 'datetime' | 'date' | 'time' | 'weekday'
  | 'monitor' | 'monitorName' | 'storage'
  | 'group' | 'tags' | 'zone' | 'state' | 'server' | 'exists';

export interface FilterAttrMeta {
  attr: FilterAttr;
  kind: FilterAttrKind;
  /**
   * The backend AST field this attribute maps to, when `/filters/preview`
   * can evaluate it. Absent = `zmfilter.pl` understands it but only the
   * daemon (or our best-effort client evaluator) can run it.
   */
  astField?: FilterAstField;
}

const META: Record<FilterAttr, Omit<FilterAttrMeta, 'attr'>> = {
  AlarmFrames:        { kind: 'number',      astField: 'alarm_frames' },
  AlarmedZoneId:      { kind: 'zone' },
  Archived:           { kind: 'bool',        astField: 'archived' },
  AvgScore:           { kind: 'number',      astField: 'avg_score' },
  Cause:              { kind: 'string',      astField: 'cause' },
  DiskBlocks:         { kind: 'number' },
  DiskPercent:        { kind: 'number' },
  DiskSpace:          { kind: 'number',      astField: 'disk_space' },
  Emailed:            { kind: 'flag',        astField: 'emailed' },
  Executed:           { kind: 'flag',        astField: 'executed' },
  Messaged:           { kind: 'flag',        astField: 'messaged' },
  Uploaded:           { kind: 'flag',        astField: 'uploaded' },
  Videoed:            { kind: 'flag',        astField: 'videoed' },
  CurrentDateTime:    { kind: 'datetime' },
  CurrentDate:        { kind: 'date' },
  CurrentTime:        { kind: 'time' },
  CurrentWeekday:     { kind: 'weekday' },
  DateTime:           { kind: 'datetime',    astField: 'start_time' },
  EndDateTime:        { kind: 'datetime',    astField: 'end_time' },
  EndDate:            { kind: 'date' },
  EndTime:            { kind: 'time' },
  EndWeekday:         { kind: 'weekday' },
  ExistsInFileSystem: { kind: 'exists' },
  FilterServerId:     { kind: 'server' },
  Frames:             { kind: 'number',      astField: 'frames' },
  Group:              { kind: 'group' },
  Id:                 { kind: 'number',      astField: 'id' },
  Length:             { kind: 'number',      astField: 'length' },
  MaxScore:           { kind: 'number',      astField: 'max_score' },
  // Legacy `Monitor` is a monitor *picker* whose value is the id: ZM's
  // `FilterTerm::sql_attr()` maps both `Monitor` and `Group` to `E.MonitorId`,
  // and `filter.js` writes the id into the row. Only `MonitorName` compares
  // the name.
  Monitor:            { kind: 'monitor',     astField: 'monitor_id' },
  MonitorId:          { kind: 'monitor',     astField: 'monitor_id' },
  // The AST has `monitor_name`, but the live backend rejects it in preview
  // ("not supported in preview yet"), so it stays client-evaluated.
  MonitorName:        { kind: 'monitorName' },
  MonitorServerId:    { kind: 'server' },
  Name:               { kind: 'string',      astField: 'name' },
  Notes:              { kind: 'string',      astField: 'notes' },
  SecondaryStorageId: { kind: 'storage' },
  ServerId:           { kind: 'server' },
  StartDateTime:      { kind: 'datetime',    astField: 'start_time' },
  StartDate:          { kind: 'date' },
  StartTime:          { kind: 'time' },
  StartWeekday:       { kind: 'weekday' },
  StateId:            { kind: 'state',       astField: 'state_id' },
  StorageId:          { kind: 'storage',     astField: 'storage_id' },
  StorageServerId:    { kind: 'server' },
  SystemLoad:         { kind: 'number' },
  Tags:               { kind: 'tags' },
  TotScore:           { kind: 'number',      astField: 'tot_score' },
};

export const FILTER_ATTR_META: FilterAttrMeta[] = FILTER_ATTRS.map((attr) => ({ attr, ...META[attr] }));

export function attrMeta(attr: string): FilterAttrMeta | undefined {
  return (FILTER_ATTRS as readonly string[]).includes(attr)
    ? { attr: attr as FilterAttr, ...META[attr as FilterAttr] }
    : undefined;
}

/** Attributes the backend preview can evaluate. */
export const PREVIEWABLE_ATTRS: FilterAttr[] = FILTER_ATTR_META
  .filter((m) => m.astField != null)
  .map((m) => m.attr);

/** Attributes only `zmfilter.pl` (server side) can evaluate. */
export const SERVER_ONLY_ATTRS: FilterAttr[] = FILTER_ATTR_META
  .filter((m) => m.astField == null)
  .map((m) => m.attr);

/**
 * Operator menu per value kind — the full legacy set for strings, pruned
 * where an operator has no meaning for the column type.
 *
 * Some kinds are narrower than the legacy menu on purpose, because
 * `FilterTerm` only ever emits one shape for them: `Group` compiles to
 * ` IN (…)` (equality only), `AlarmedZoneId` to an `EXISTS` sub-select, and
 * `ExistsInFileSystem` is a post-query file check ZM only tests with
 * `IS` / `IS NOT`.
 */
export const OPS_BY_KIND: Record<FilterAttrKind, FilterOp[]> = {
  string:      ['=', '!=', '=~', '!~', '=[]', '![]', 'LIKE', 'NOT LIKE', 'IS', 'IS NOT'],
  number:      ['=', '!=', '>=', '>', '<', '<=', '=[]', '![]', 'IS', 'IS NOT'],
  bool:        ['=', '!=', 'IS', 'IS NOT'],
  flag:        ['IS', 'IS NOT'],
  datetime:    ['=', '!=', '>=', '>', '<', '<=', 'IS', 'IS NOT'],
  date:        ['=', '!=', '>=', '>', '<', '<=', 'IS', 'IS NOT'],
  time:        ['=', '!=', '>=', '>', '<', '<='],
  weekday:     ['=', '!=', '>=', '>', '<', '<=', '=[]', '![]'],
  monitor:     ['=', '!=', '=[]', '![]'],
  monitorName: ['=', '!=', '=~', '!~', '=[]', '![]', 'LIKE', 'NOT LIKE'],
  storage:     ['=', '!=', '=[]', '![]', 'IS', 'IS NOT'],
  group:       ['='],
  tags:        ['=', '!='],
  zone:        ['='],
  state:       ['=', '!=', '>=', '>', '<', '<=', '=[]', '![]', 'IS', 'IS NOT'],
  server:      ['=', '!='],
  exists:      ['IS', 'IS NOT'],
};

/* ------------------------------------------------------------------------ */
/*  Sentinel values the legacy pickers write                                */
/* ------------------------------------------------------------------------ */

/** `Tags` pseudo-options: no tag at all, or any tag at all. */
export const TAG_NONE = '0';
export const TAG_ANY = '-1';
/** `*ServerId` pseudo-options: whichever server runs the filter, or none. */
export const SERVER_CURRENT = 'ZM_SERVER_ID';
export const SERVER_NONE = 'NULL';

/**
 * Read a `Tags` term value. ZoneMinder stores multi-selects inconsistently
 * (`Filter::decode_multi()` accepts an array, a JSON-array string, a bare
 * number and a comma list), so tolerate all of them; we always write the
 * comma list back.
 */
export function splitTagIds(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((v) => String(v).trim()).filter((v) => v !== '');
  const s = raw == null ? '' : String(raw).trim();
  if (s === '') return [];
  if (s.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(s);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter((v) => v !== '');
    } catch { /* fall through to the comma list */ }
  }
  return s.split(',').map((v) => v.trim()).filter((v) => v !== '');
}

/** Legacy sort field → AST field (absent = preview runs unsorted). */
export const SORT_FIELD_TO_AST: Partial<Record<FilterSortField, FilterAstField>> = {
  Id: 'id',
  Name: 'name',
  Cause: 'cause',
  DiskSpace: 'disk_space',
  Notes: 'notes',
  MonitorName: 'monitor_name',
  StartDateTime: 'start_time',
  EndDateTime: 'end_time',
  Length: 'length',
  Frames: 'frames',
  AlarmFrames: 'alarm_frames',
  TotScore: 'tot_score',
  AvgScore: 'avg_score',
  MaxScore: 'max_score',
};

/* ------------------------------------------------------------------------ */
/*  Date/time value helpers                                                 */
/* ------------------------------------------------------------------------ */

/*
 * The filter zone. Legacy evaluates every filter date in the server's zone
 * (PHP's strtotime and MySQL both run in `ZM_TIMEZONE`), and zm-api takes
 * and returns real UTC instants (zm-api#16). So a value the operator types
 * or reads is a wall clock in the filter zone, which is `ZM_TIMEZONE` when
 * the server names one and the viewer's zone otherwise (the same zone
 * `useDateTimeFormat` renders in), and what goes to zm-api is the real
 * instant in UTC. `timeZone` is that zone; undefined means the viewer's.
 */

const ABSOLUTE_DATETIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?(Z|[+-]\d{2}:?\d{2})?$/;

/** An absolute value as epoch ms, or null if it is not one (or not a real date). */
function parseAbsolute(val: string, timeZone?: string): number | null {
  const m = ABSOLUTE_DATETIME.exec(val.trim());
  if (!m) return null;
  const [year, month, day, hour = 0, minute = 0, second = 0] = m.slice(1, 7).map((x) => (x == null ? undefined : Number(x)));
  const zone = m[7];
  if (month! < 1 || month! > 12 || day! < 1 || day! > 31 || hour > 23 || minute > 59 || second > 59) return null;
  if (zone) {
    const z = zone === 'Z' ? 'Z' : `${zone.slice(0, 3)}:${zone.slice(-2)}`;
    const pad = (n: number) => String(n).padStart(2, '0');
    const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${pad(hour)}:${pad(minute)}:${pad(second)}${z}`);
    return Number.isNaN(t) ? null : t;
  }
  const wall = { year: year!, month: month!, day: day!, hour, minute, second };
  // 2026-02-30 would roll into March; refuse it like MySQL does.
  if (new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDate() !== wall.day) return null;
  return wallClockToEpoch(wall, timeZone);
}

/**
 * Normalise an absolute ZoneMinder datetime value to the RFC 3339 UTC
 * instant zm-api compares against. Accepts `YYYY-MM-DD`,
 * `YYYY-MM-DD HH:MM[:SS]`, the datetime-local form with `T`, and an
 * optional zone. A zoneless value is that wall clock in the filter zone; a
 * value with its own zone keeps its meaning. Returns null for anything else
 * (relative expressions such as `-1 day`).
 */
export function toRfc3339(val: string, timeZone?: string): string | null {
  const ms = parseAbsolute(val, timeZone);
  return ms == null ? null : toUtcRfc3339(ms);
}

const RELATIVE =
  /^([+-]?\s*\d+)\s*(second|sec|minute|min|hour|day|week|month|year)s?(\s+ago)?$/i;

/** strtotime's calendar words, as days from today's midnight. */
const CALENDAR_DAYS: Record<string, number> = { today: 0, midnight: 0, yesterday: -1, tomorrow: 1 };

/**
 * Resolve a datetime value to epoch ms. Absolute values go through
 * `toRfc3339`'s rules. `now` and seconds, minutes and hours (`-2 hours`,
 * `30 minutes ago`) are offsets from the real current instant. Calendar
 * words (`today`, `midnight`, `yesterday`, `tomorrow`) and days, weeks,
 * months and years follow the filter zone's calendar, so `-1 day` across a
 * daylight-saving change keeps the wall clock, as strtotime does.
 */
export function resolveDateValue(val: string, now: Date = new Date(), timeZone?: string): number | null {
  const v = val.trim();
  if (v === '') return null;
  const nowMs = now.getTime();
  if (/^now$/i.test(v)) return nowMs;
  const days = CALENDAR_DAYS[v.toLowerCase()];
  if (days !== undefined) return addCalendar(nowMs, { days, midnight: true }, timeZone);
  const abs = parseAbsolute(v, timeZone);
  if (abs != null) return abs;
  const m = RELATIVE.exec(v);
  if (!m) return null;
  let n = parseInt(m[1].replace(/\s+/g, ''), 10);
  if (m[3]) n = -n;
  switch (m[2].toLowerCase()) {
    case 'second': case 'sec': return nowMs + n * 1000;
    case 'minute': case 'min': return nowMs + n * 60_000;
    case 'hour':   return nowMs + n * 3_600_000;
    case 'day':    return addCalendar(nowMs, { days: n }, timeZone);
    case 'week':   return addCalendar(nowMs, { days: 7 * n }, timeZone);
    case 'month':  return addCalendar(nowMs, { months: n }, timeZone);
    default:       return addCalendar(nowMs, { years: n }, timeZone);
  }
}

/**
 * A datetime term value as the preview endpoint wants it: the real instant
 * in RFC 3339 UTC. Relative values (`-7 days`, `yesterday`) resolve against
 * `now` at query time, as legacy does with strtotime, so a saved filter
 * keeps the relative text.
 */
export function toQueryDateTime(val: string, now: Date = new Date(), timeZone?: string): string | null {
  const ms = resolveDateValue(val, now, timeZone);
  return ms == null ? null : toUtcRfc3339(ms);
}
