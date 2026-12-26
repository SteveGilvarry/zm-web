import type { TFunction } from 'i18next';
import type { EventSummary } from '@/api/eventSummaries';
import { isDeleted, isOrientationRotated, type Monitor } from '@/types';
import { monitorSource } from '@/features/monitors/useMonitorFilterRow';
import { formatBandwidthLegacy, type MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import { reportedFps, usesZmNext } from '@/features/zmnext/engine';
import type { ConsoleColumnKey } from './consoleColumns';

/** One table row: the config record, its event rollups and its runtime row. */
export interface ConsoleRow {
  monitor: Monitor;
  summary: EventSummary;
  runtime: MonitorRuntime | undefined;
}

export type ConsoleSortKey = Exclude<ConsoleColumnKey, 'thumbnail'>;
export type SortDir = 'asc' | 'desc';

/**
 * A status row older than this is treated as a dead capture process. Legacy
 * console.js: "FPS report interval: 60 seconds base + 30 seconds buffer".
 */
export const FPS_REPORT_STALE_MS = 90_000;

/** True when the monitor's status row is missing or older than 90 s (console.js `Offline`). */
export function isOffline(runtime: MonitorRuntime | undefined, now: number = Date.now()): boolean {
  if (!runtime?.updatedOn) return true;
  const stamp = Date.parse(runtime.updatedOn);
  return !Number.isFinite(stamp) || stamp < now - FPS_REPORT_STALE_MS;
}

/**
 * Legacy "Function" cell, one entry per line (console.js:265-283). `Offline`
 * when the status row is stale; otherwise the raw Analysing / Recording modes
 * plus the ONVIF alarm text when the event listener is on. Legacy prints the
 * enum values verbatim (`Recording: OnMotion`), so no relabelling here.
 */
export function functionLines(m: Monitor, runtime?: MonitorRuntime, now: number = Date.now()): string[] {
  if (isOffline(runtime, now)) return ['Offline'];
  const lines: string[] = [];
  if (m.analysing && m.analysing !== 'None') lines.push(`Analysing: ${m.analysing}`);
  // ajax/console.php hands the JS `ONVIF_Alarm_Text` when the listener is on,
  // and the JS skips the line when that text is empty.
  if (m.onvif_event_listener && m.onvif_alarm_text) lines.push(`Use ONVIF '${m.onvif_alarm_text}'`);
  if (m.recording && m.recording !== 'None') lines.push(`Recording: ${m.recording}`);
  return lines;
}

/**
 * The small line under the Function cell (console.js:284-298):
 * `CaptureFPS[/AnalysisFPS] fps CaptureBandwidth`. The analysis fps only
 * shows while analysing; the bandwidth only when non-zero. A rate zm-next
 * doesn't report is left out.
 */
export function runtimeLine(m: Monitor, runtime: MonitorRuntime): string {
  const parts: string[] = [];
  if (reportedFps(m, runtime.captureFps) != null) {
    const analysis = m.analysing !== 'None' && reportedFps(m, runtime.analysisFps) != null;
    parts.push(`${runtime.captureFpsRaw}${analysis ? `/${runtime.analysisFpsRaw}` : ''} fps`);
  }
  if (runtime.bandwidth > 0) parts.push(formatBandwidthLegacy(runtime.bandwidth));
  return parts.join(' ');
}

/**
 * console.js:205-207 — whether the Id and Name cells link to the watch view.
 * A deleted monitor has no capture daemon, a WebSite monitor has a page to
 * open whatever its status says, and everything else needs Stream permission,
 * a capture mode and an fps reading. Legacy tests `row.CaptureFPS` for
 * truthiness on the raw string, so `'0.00'` counts as present.
 */
export function streamAvailable(
  m: Monitor,
  runtime: MonitorRuntime | undefined,
  canViewStream: boolean,
): boolean {
  if (isDeleted(m) || !canViewStream) return false;
  if (m.type === 'WebSite') return true;
  return !!runtime?.captureFpsRaw && m.capturing !== 'None';
}

/** Legacy `infoText` / `warnText` / `errorText` on the lens dot and Source cell. */
export type SourceClass = 'info' | 'warn' | 'error';

/**
 * console.js:210-232: which colour the row's lens dot and Source cell take,
 * and the reason the dot's tooltip gives. The status row decides, not the
 * configured mode: a monitor set to capture whose process is down is red.
 */
export function sourceClass(m: Monitor, runtime: MonitorRuntime | undefined): { cls: SourceClass; reason: string } {
  if (isDeleted(m)) return { cls: 'error', reason: 'Deleted' };
  if ((!runtime?.status || runtime.status === 'NotRunning') && m.type !== 'WebSite') {
    return { cls: 'error', reason: 'Not Running' };
  }
  // zm-next reports no rate to judge by, so its status alone says whether
  // pictures arrive.
  if (usesZmNext(m)) {
    return runtime?.status === 'Running' ? { cls: 'error', reason: 'Not Capturing' } : { cls: 'info', reason: '' };
  }
  if (runtime?.captureFpsRaw === '0.00') return { cls: 'error', reason: 'No capture FPS' };
  if (runtime && !runtime.analysisFps && m.analysing !== 'None') return { cls: 'warn', reason: 'No analysis FPS' };
  return { cls: 'info', reason: '' };
}

/** The six count columns; `events` is legacy's `Total`. */
export type CountPeriod = 'events' | 'hour' | 'day' | 'week' | 'month' | 'archived';

/**
 * Lower bound for a period's events-list link, as the ISO stamp the events
 * page accepts. Legacy passes MySQL's `-1 hour` / `-1 day` / `-7 day` /
 * `-1 month`; the month case is calendar arithmetic (same day last month),
 * like MySQL's, not 30 days. `events` and `archived` carry no bound.
 */
export function periodStart(period: CountPeriod, now: Date = new Date()): string | undefined {
  const d = new Date(now.getTime());
  switch (period) {
    case 'hour': d.setHours(d.getHours() - 1); break;
    case 'day': d.setDate(d.getDate() - 1); break;
    case 'week': d.setDate(d.getDate() - 7); break;
    case 'month': d.setMonth(d.getMonth() - 1); break;
    default: return undefined;
  }
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export interface SortContext {
  manufacturerName?: (id: number | null | undefined) => string;
  modelName?: (id: number | null | undefined) => string;
  serverName?: (id: number | null | undefined) => string;
  storageName?: (id: number | null | undefined) => string;
}

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

export function compareRows(a: ConsoleRow, b: ConsoleRow, key: ConsoleSortKey, ctx: SortContext = {}): number {
  const am = a.monitor; const bm = b.monitor;
  switch (key) {
    case 'id': return am.id - bm.id;
    case 'name': return byText(am.name, bm.name);
    case 'manufacturer': return byText(ctx.manufacturerName?.(am.manufacturer_id) ?? '', ctx.manufacturerName?.(bm.manufacturer_id) ?? '');
    case 'model': return byText(ctx.modelName?.(am.model_id) ?? '', ctx.modelName?.(bm.model_id) ?? '');
    case 'function': return byText(functionLines(am, a.runtime).join(' '), functionLines(bm, b.runtime).join(' '));
    case 'server': return byText(ctx.serverName?.(am.server_id) ?? String(am.server_id ?? ''), ctx.serverName?.(bm.server_id) ?? String(bm.server_id ?? ''));
    case 'source': return byText(monitorSource(am), monitorSource(bm));
    case 'storage': return byText(ctx.storageName?.(am.storage_id) ?? String(am.storage_id), ctx.storageName?.(bm.storage_id) ?? String(bm.storage_id));
    case 'events': return a.summary.total_events - b.summary.total_events;
    case 'hour': return a.summary.hour_events - b.summary.hour_events;
    case 'day': return a.summary.day_events - b.summary.day_events;
    case 'week': return a.summary.week_events - b.summary.week_events;
    case 'month': return a.summary.month_events - b.summary.month_events;
    case 'archived': return a.summary.archived_events - b.summary.archived_events;
    case 'zones': return (am.zone_count ?? 0) - (bm.zone_count ?? 0);
    // `monitorSortValue` (ajax/console.php): a NULL Sequence fails `isset`
    // and reads as 0, so unsequenced monitors come first.
    case 'sequence': return (am.sequence ?? 0) - (bm.sequence ?? 0);
  }
}

/** A sorted copy; ties keep their incoming order both ways, as legacy's `usort` with `-$result` does. */
export function sortRows(rows: ConsoleRow[], key: ConsoleSortKey, dir: SortDir, ctx: SortContext = {}): ConsoleRow[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => sign * compareRows(a, b, key, ctx));
}

/**
 * The console search box (ajax/console.php): substring over Name, Function,
 * Path, Device, Host, Id and the runtime Status, plus the text the Function
 * and Source cells show.
 */
export function searchRows(rows: ConsoleRow[], query: string): ConsoleRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter(({ monitor: m, runtime }) =>
    [
      String(m.id), m.name, m.function, m.path, m.device, m.host, runtime?.status,
      monitorSource(m), ...functionLines(m, runtime),
    ].some((v) => (v ?? '').toLowerCase().includes(q)),
  );
}

/**
 * The status console.php counts a row under: `Deleted` for a soft-deleted
 * monitor (its runtime row is stale), the runtime status, or with no runtime
 * row `NotRunning` (`Running` for a WebSite monitor, which has no capture
 * process).
 */
export function consoleStatus(m: Monitor, runtime: MonitorRuntime | undefined): string {
  if (isDeleted(m)) return 'Deleted';
  if (runtime?.status) return runtime.status;
  return m.type === 'WebSite' ? 'Running' : 'NotRunning';
}

/**
 * The toolbar's status breakdown (console.php `$status_counts`): one entry
 * per status in order of first appearance down the sequence order, the
 * share printed as PHP's `round(…, 1)` does (`100`, `33.3`).
 */
export function statusBreakdown(rows: Array<Pick<ConsoleRow, 'monitor' | 'runtime'>>): Array<{ status: string; pct: string }> {
  if (rows.length === 0) return [];
  const bySequence = [...rows].sort((a, b) =>
    (a.monitor.sequence ?? 0) - (b.monitor.sequence ?? 0) || a.monitor.id - b.monitor.id);
  const counts = new Map<string, number>();
  for (const r of bySequence) {
    const st = consoleStatus(r.monitor, r.runtime);
    counts.set(st, (counts.get(st) ?? 0) + 1);
  }
  return [...counts].map(([status, n]) => ({
    status,
    pct: String(Math.round((1000 * n) / rows.length) / 10),
  }));
}

/** translate('Status'.$status) in console.php; any other status prints raw. */
export function consoleStatusLabel(t: TFunction, status: string): string {
  switch (status) {
    case 'Connected': return t('Capturing');
    case 'Running': return t('Not Capturing');
    case 'NotRunning': return t('Not Running');
    case 'Unknown': return t('Unknown');
    case 'Deleted': return t('Deleted');
    default: return status;
  }
}

/**
 * The console thumbnail's size (ajax/console.php): `ZM_WEB_LIST_THUMB_WIDTH`
 * wide, and `ZM_WEB_LIST_THUMB_HEIGHT` high when that is set, else the
 * camera's ratio as displayed. A camera with no size gets a square.
 */
export function thumbSize(
  m: Pick<Monitor, 'width' | 'height' | 'orientation'>,
  width: number,
  height: number,
): { width: number; height: number } {
  if (height > 0) return { width, height };
  const [w, h] = isOrientationRotated(m.orientation) ? [m.height, m.width] : [m.width, m.height];
  return { width, height: w && h ? Math.round((width * h) / w) : width };
}

export function pageSlice<T>(rows: T[], page: number, pageSize: number): T[] {
  if (pageSize <= 0) return rows;
  const start = (page - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

export interface BucketTotals { count: number; disk: number }
export interface ConsoleTotals {
  events: BucketTotals; hour: BucketTotals; day: BucketTotals; week: BucketTotals;
  month: BucketTotals; archived: BucketTotals; zones: number;
}

export function totalsFor(rows: ConsoleRow[]): ConsoleTotals {
  const acc: ConsoleTotals = {
    events: { count: 0, disk: 0 }, hour: { count: 0, disk: 0 }, day: { count: 0, disk: 0 },
    week: { count: 0, disk: 0 }, month: { count: 0, disk: 0 }, archived: { count: 0, disk: 0 }, zones: 0,
  };
  for (const { summary: s, monitor: m } of rows) {
    acc.events.count += s.total_events; acc.events.disk += s.total_event_disk_space;
    acc.hour.count += s.hour_events; acc.hour.disk += s.hour_event_disk_space;
    acc.day.count += s.day_events; acc.day.disk += s.day_event_disk_space;
    acc.week.count += s.week_events; acc.week.disk += s.week_event_disk_space;
    acc.month.count += s.month_events; acc.month.disk += s.month_event_disk_space;
    acc.archived.count += s.archived_events; acc.archived.disk += s.archived_event_disk_space;
    acc.zones += m.zone_count ?? 0;
  }
  return acc;
}

/** Hand the browser a file. Not exercised in jsdom. */
export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
