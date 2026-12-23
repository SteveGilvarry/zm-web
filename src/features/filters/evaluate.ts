import type { FilterQuery, FilterSortField, FilterTerm } from '@/api/filters';
import type { Monitor, ZmEvent } from '@/types';
import {
  attrMeta, resolveDateValue, splitTagIds, TAG_ANY, TAG_NONE, type FilterAttrKind,
} from './attrs';
import { buildTermTree, type TermTree } from './tree';
import { zonedParts } from '@/lib/timezone';

/**
 * Best-effort client-side evaluation of a ZoneMinder term list against a
 * slice of events. `zmfilter.pl` is the source of truth; `POST
 * /filters/preview` is the faithful preview for everything the backend AST
 * models. This evaluator exists for the rest — regex operators, relative
 * dates, date/time/weekday decompositions, Monitor/MonitorName, Tags — and
 * for the Reports chart.
 *
 * Time: zm-api returns real UTC instants, so datetimes compare as instants
 * and the term's value resolves in the filter zone (see `resolveDateValue`).
 * `StartDate`, `StartTime` and `StartWeekday` (and the End and Current
 * ones) decompose in the filter zone too, so `StartTime >= 08:00` means
 * 08:00 on the server's clock, as MySQL computes it for the daemon.
 *
 * Attributes the client cannot know (disk usage, server ids, group
 * membership, file-system checks, alarmed zone) are treated as matching and
 * reported by `unevaluableAttrs()` so the UI can say so.
 */
export interface EvaluateContext {
  monitors?: Monitor[];
  now?: Date;
  /** The filter zone: `ZM_TIMEZONE`, or undefined for the viewer's zone. */
  timeZone?: string;
}

const CLIENT_UNEVALUABLE = new Set([
  'AlarmedZoneId', 'DiskBlocks', 'DiskPercent', 'ExistsInFileSystem', 'FilterServerId',
  'Group', 'MonitorServerId', 'ServerId', 'StorageServerId', 'SystemLoad',
]);

/** Kinds whose value may be a comma list under `=` / `!=`. */
const LIST_KINDS = new Set<FilterAttrKind>(['number', 'monitor', 'monitorName', 'storage', 'state', 'weekday']);

export function unevaluableAttrs(query: FilterQuery): string[] {
  const out = new Set<string>();
  for (const t of query.terms) {
    if (CLIENT_UNEVALUABLE.has(t.attr) || !attrMeta(t.attr)) out.add(t.attr);
  }
  return [...out];
}

export function evaluateFilter(
  query: FilterQuery,
  events: ZmEvent[],
  ctx: EvaluateContext = {},
): ZmEvent[] {
  const { tree } = buildTermTree(query.terms);
  const monitorNames = new Map<number, string>();
  for (const m of ctx.monitors ?? []) monitorNames.set(m.id, m.name);
  const env: Env = { now: ctx.now ?? new Date(), monitorNames, timeZone: ctx.timeZone };

  const matched = tree == null ? events.slice() : events.filter((e) => walk(tree, e, env));

  const sortField = (query.sort_field ?? '') as FilterSortField;
  if (sortField !== '') {
    const dir = query.sort_asc === '1' ? 1 : -1;
    const key = sortAccessor(sortField, env);
    matched.sort((a, b) => dir * compareSortKeys(key(a), key(b)));
  }
  const limit = Number(query.limit ?? 0);
  if (Number.isFinite(limit) && limit > 0) return matched.slice(0, Math.floor(limit));
  return matched;
}

/* ------------------------------------------------------------------------ */

interface Env {
  now: Date;
  monitorNames: Map<number, string>;
  timeZone?: string;
}

function walk(node: TermTree, e: ZmEvent, env: Env): boolean {
  if (node.kind === 'leaf') return matchTerm(node.term, e, env) ?? true;
  if (node.match === 'all') return node.rules.every((r) => walk(r, e, env));
  return node.rules.some((r) => walk(r, e, env));
}

/** Event-side value for an attribute, already in the kind's comparison domain. */
function fieldValue(attr: string, kind: FilterAttrKind, e: ZmEvent, env: Env): unknown {
  const start = e.start_date_time ? Date.parse(e.start_date_time) : null;
  const end = e.end_date_time ? Date.parse(e.end_date_time) : null;
  const nowMs = env.now.getTime();
  const tz = env.timeZone;
  switch (attr) {
    case 'Id': return e.id;
    // Legacy `Monitor` is a monitor id too (`FilterTerm::sql_attr()` maps it
    // to `E.MonitorId`); only `MonitorName` compares the name.
    case 'MonitorId':
    case 'Monitor': return e.monitor_id;
    case 'MonitorName': return env.monitorNames.get(e.monitor_id) ?? null;
    case 'Name': return e.name;
    case 'Cause': return e.cause ?? null;
    case 'Notes': return e.notes ?? null;
    case 'StartDateTime':
    case 'DateTime': return start;
    case 'EndDateTime': return end;
    case 'StartDate': return start == null ? null : datePart(start, tz);
    case 'EndDate': return end == null ? null : datePart(end, tz);
    case 'StartTime': return start == null ? null : timePart(start, tz);
    case 'EndTime': return end == null ? null : timePart(end, tz);
    case 'StartWeekday': return start == null ? null : weekday(start, tz);
    case 'EndWeekday': return end == null ? null : weekday(end, tz);
    case 'CurrentDateTime': return nowMs;
    case 'CurrentDate': return datePart(nowMs, tz);
    case 'CurrentTime': return timePart(nowMs, tz);
    case 'CurrentWeekday': return weekday(nowMs, tz);
    case 'Length': return e.length == null ? null : Number(e.length);
    case 'Frames': return e.frames;
    case 'AlarmFrames': return e.alarm_frames;
    case 'TotScore': return e.tot_score;
    case 'AvgScore': return e.avg_score ?? null;
    case 'MaxScore': return e.max_score ?? null;
    case 'Archived': return e.archived;
    case 'Emailed': return e.emailed;
    case 'Executed': return e.executed;
    case 'Messaged': return e.messaged;
    case 'Uploaded': return e.uploaded;
    case 'Videoed': return e.videoed;
    case 'StateId': return e.state_id;
    case 'StorageId': return e.storage_id;
    case 'SecondaryStorageId': return e.secondary_storage_id ?? null;
    case 'DiskSpace': return e.disk_space ?? null;
    case 'Tags': return (e.tags ?? []).map((t) => `${t.id}|${t.name}`);
    default:
      void kind;
      return undefined;
  }
}

/** null = cannot evaluate (treated as a match). */
function matchTerm(term: FilterTerm, e: ZmEvent, env: Env): boolean | null {
  const meta = attrMeta(term.attr);
  if (!meta || CLIENT_UNEVALUABLE.has(term.attr)) return null;
  const lhs = fieldValue(term.attr, meta.kind, e, env);
  if (lhs === undefined) return null;
  const val = term.val == null ? '' : String(term.val);

  // Tags: the value is a multi-select, so one term can carry several ids
  // (`splitTagIds` tolerates every shape ZM writes) plus two sentinels —
  // `0` = No Tag, `-1` = Any Tag. A tag matches on id or on name.
  if (term.attr === 'Tags') {
    const tags = lhs as string[];
    const hasOne = (v: string) => {
      if (v === TAG_NONE) return tags.length === 0;
      if (v === TAG_ANY) return tags.length > 0;
      return tags.some((tag) => {
        const [id, name] = tag.split('|');
        return id === v || name.toLowerCase() === v.toLowerCase();
      });
    };
    const wanted = splitTagIds(term.val);
    const has = wanted.length > 0 && wanted.some(hasOne);
    switch (term.op) {
      case '=':
      case 'LIKE':
      case '=[]': return has;
      case '!=':
      case 'NOT LIKE':
      case '![]': return !has;
      case 'IS': return tags.length === 0;
      case 'IS NOT': return tags.length > 0;
      default: return null;
    }
  }

  switch (term.op) {
    case 'IS': return isMatch(meta.kind, lhs, val, env);
    case 'IS NOT': return isNull(val) ? !isMatch(meta.kind, lhs, val, env) : (compare(meta.kind, lhs, val, env) ?? 0) !== 0;
    case '=~': return safeRegex(val).test(str(lhs));
    case '!~': return !safeRegex(val).test(str(lhs));
    case 'LIKE': return likeMatch(str(lhs), `%${val}%`);
    case 'NOT LIKE': return !likeMatch(str(lhs), `%${val}%`);
    case '=[]': return splitSet(val).some((v) => compare(meta.kind, lhs, v, env) === 0);
    case '![]': return !splitSet(val).some((v) => compare(meta.kind, lhs, v, env) === 0);
    default: {
      // "Equal to" several picks is any of them, "not equal to" none of them.
      if (val.includes(',') && LIST_KINDS.has(meta.kind) && (term.op === '=' || term.op === '!=')) {
        const hit = splitSet(val).some((v) => compare(meta.kind, lhs, v, env) === 0);
        return lhs != null && hit === (term.op === '=');
      }
      const c = compare(meta.kind, lhs, val, env);
      if (c == null) return false;
      switch (term.op) {
        case '=': return c === 0;
        case '!=': return c !== 0;
        case '>': return c > 0;
        case '>=': return c >= 0;
        case '<': return c < 0;
        case '<=': return c <= 0;
      }
    }
  }
}

/**
 * Three-way compare of an event value against the term's string value in
 * the attribute's domain. null = not comparable (NULL on either side, bad
 * number, unparsable date).
 */
function compare(kind: FilterAttrKind, lhs: unknown, raw: string, env: Env): number | null {
  if (lhs == null) return null;
  switch (kind) {
    case 'number':
    case 'monitor':
    case 'storage':
    case 'state':
    case 'bool':
    case 'flag':
    case 'weekday': {
      const l = Number(lhs);
      const r = Number(raw.trim());
      if (!Number.isFinite(l) || !Number.isFinite(r) || raw.trim() === '') return null;
      return Math.sign(l - r);
    }
    case 'datetime': {
      const r = resolveDateValue(raw, env.now, env.timeZone);
      if (r == null || typeof lhs !== 'number' || Number.isNaN(lhs)) return null;
      return Math.sign(lhs - r);
    }
    case 'date': {
      const r = resolveDateValue(raw, env.now, env.timeZone);
      const rs = r == null ? raw.trim() : datePart(r, env.timeZone);
      return cmpStr(String(lhs), rs);
    }
    case 'time': {
      const rs = normaliseTime(raw);
      if (!rs) return null;
      return cmpStr(String(lhs), rs);
    }
    case 'string':
    case 'monitorName':
      return cmpStr(String(lhs).toLowerCase(), raw.toLowerCase());
    // Server-side only (`CLIENT_UNEVALUABLE`) or handled before `compare()`.
    case 'group':
    case 'tags':
    case 'zone':
    case 'server':
    case 'exists':
      return null;
  }
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareSortKeys(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return Math.sign(a - b);
  return cmpStr(String(a), String(b));
}

function sortAccessor(field: FilterSortField, env: Env): (e: ZmEvent) => unknown {
  switch (field) {
    case 'Id': return (e) => e.id;
    case 'Name': return (e) => e.name;
    case 'Cause': return (e) => e.cause ?? null;
    case 'Tags': return (e) => (e.tags ?? []).map((t) => t.name).join(',');
    case 'DiskSpace': return (e) => e.disk_space ?? null;
    case 'Notes': return (e) => e.notes ?? null;
    case 'MonitorName': return (e) => env.monitorNames.get(e.monitor_id) ?? null;
    case 'StartDateTime': return (e) => (e.start_date_time ? Date.parse(e.start_date_time) : null);
    case 'EndDateTime': return (e) => (e.end_date_time ? Date.parse(e.end_date_time) : null);
    case 'Length': return (e) => (e.length == null ? null : Number(e.length));
    case 'Frames': return (e) => e.frames;
    case 'AlarmFrames': return (e) => e.alarm_frames;
    case 'TotScore': return (e) => e.tot_score;
    case 'AvgScore': return (e) => e.avg_score ?? null;
    case 'MaxScore': return (e) => e.max_score ?? null;
    default: return () => null;
  }
}

function isNull(raw: string): boolean {
  const v = raw.trim().toUpperCase();
  return v === 'NULL' || v === '';
}

/** `IS`: a NULL check for NULL, plain equality for anything else, as `FilterTerm::sql_operator`. */
function isMatch(kind: FilterAttrKind, lhs: unknown, raw: string, env: Env): boolean {
  if (isNull(raw)) return lhs == null || lhs === '';
  return compare(kind, lhs, raw, env) === 0;
}

function str(v: unknown): string {
  return v == null ? '' : String(v);
}

function splitSet(raw: string): string[] {
  return raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
}

function safeRegex(src: string): RegExp {
  try {
    return new RegExp(src, 'i');
  } catch {
    return /(?!)/; // malformed pattern matches nothing, like a SQL error would
  }
}

/** SQL LIKE: `%` → `.*`, `_` → `.`; case-insensitive, anchored. */
function likeMatch(haystack: string, pattern: string): boolean {
  const esc = pattern
    .replace(/[.+^${}()|[\]\\*?]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  try {
    return new RegExp(`^${esc}$`, 'i').test(haystack);
  } catch {
    return false;
  }
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` on the filter zone's calendar. */
function datePart(ms: number, timeZone?: string): string {
  const p = zonedParts(ms, timeZone);
  return `${String(p.year).padStart(4, '0')}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** `HH:MM:SS` on the filter zone's clock. */
function timePart(ms: number, timeZone?: string): string {
  const p = zonedParts(ms, timeZone);
  return `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`;
}

/** MySQL WEEKDAY() in the filter zone: 0 = Monday … 6 = Sunday. */
function weekday(ms: number, timeZone?: string): number {
  return (zonedParts(ms, timeZone).weekday + 6) % 7;
}

function normaliseTime(raw: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim());
  if (!m) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}:${m[3] ?? '00'}`;
}
