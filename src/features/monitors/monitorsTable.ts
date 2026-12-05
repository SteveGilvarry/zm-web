import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { Monitor } from '@/types';
import type { EventSummary } from '@/api/eventSummaries';
import type { CountPeriod } from '@/features/console/consoleTable';
import type { ConsoleColumnKey } from '@/features/console/consoleColumns';
import { monitorSource } from './filterMonitors';

/**
 * The modern Monitors table: its columns, sort, search and the state legacy's
 * `zmConsoleTable` cookie keeps (console.php:233-246). The classic console
 * has its own store; the column keys are shared so labels come from
 * `consoleColumnLabel`.
 */
export const MONITORS_TABLE_COLUMNS = [
  'id', 'thumbnail', 'name', 'manufacturer', 'model', 'function', 'source',
  'events', 'hour', 'day', 'week', 'month', 'archived', 'zones', 'sequence',
] as const satisfies readonly ConsoleColumnKey[];

/** The six count columns in legacy order; `events` is legacy's Total. */
export const MONITORS_COUNT_PERIODS = [
  'events', 'hour', 'day', 'week', 'month', 'archived',
] as const satisfies readonly CountPeriod[];

export type MonitorsColumnKey = (typeof MONITORS_TABLE_COLUMNS)[number];
export type MonitorsSortKey = Exclude<MonitorsColumnKey, 'thumbnail'>;
export type MonitorsSortDir = 'asc' | 'desc';
export type MonitorsViewMode = 'table' | 'grid';

/** Legacy page-size list (console.php:233); 0 is All. */
export const MONITORS_PAGE_SIZES = [10, 25, 50, 100, 200, 0] as const;

export const MONITORS_TABLE_STORAGE_KEY = 'zm-monitors-table';

export interface MonitorsTableView {
  /** Hidden columns; legacy hides Manufacturer, Model and Sequence first. */
  hidden: MonitorsColumnKey[];
  sortKey: MonitorsSortKey;
  sortDir: MonitorsSortDir;
  /** `null` until the operator picks one: `ZM_WEB_EVENTS_PER_PAGE` applies. */
  pageSize: number | null;
  page: number;
  search: string;
  viewMode: MonitorsViewMode;
}

export const DEFAULT_MONITORS_TABLE_VIEW: MonitorsTableView = {
  hidden: ['manufacturer', 'model', 'sequence'],
  sortKey: 'sequence',
  sortDir: 'asc',
  pageSize: null,
  page: 1,
  search: '',
  viewMode: 'table',
};

interface MonitorsTableState extends MonitorsTableView {
  toggleColumn: (key: MonitorsColumnKey) => void;
  resetColumns: () => void;
  /** Same column flips direction; a new column starts ascending. */
  toggleSort: (key: MonitorsSortKey) => void;
  /** Legacy "Reset to default sort order" (console.js:506). */
  resetSort: () => void;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  setSearch: (q: string) => void;
  setViewMode: (mode: MonitorsViewMode) => void;
  resetAll: () => void;
}

/**
 * localStorage that never throws: a private window or blocked site data
 * leaves the table working with its defaults instead of crashing the page.
 */
export const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    try { return window.localStorage.getItem(name); } catch { return null; }
  },
  setItem: (name, value) => {
    try { window.localStorage.setItem(name, value); } catch { /* not persisted */ }
  },
  removeItem: (name) => {
    try { window.localStorage.removeItem(name); } catch { /* nothing to remove */ }
  },
};

export const useMonitorsTableStore = create<MonitorsTableState>()(
  persist(
    (set) => ({
      ...DEFAULT_MONITORS_TABLE_VIEW,
      toggleColumn: (key) =>
        set((s) => ({
          hidden: s.hidden.includes(key) ? s.hidden.filter((k) => k !== key) : [...s.hidden, key],
        })),
      resetColumns: () => set({ hidden: [...DEFAULT_MONITORS_TABLE_VIEW.hidden] }),
      toggleSort: (key) =>
        set((s) => (s.sortKey === key
          ? { sortDir: s.sortDir === 'asc' ? 'desc' : 'asc' }
          : { sortKey: key, sortDir: 'asc' })),
      resetSort: () => set({ sortKey: DEFAULT_MONITORS_TABLE_VIEW.sortKey, sortDir: DEFAULT_MONITORS_TABLE_VIEW.sortDir }),
      setPage: (page) => set({ page: Math.max(1, page) }),
      setPageSize: (pageSize) => set({ pageSize, page: 1 }),
      setSearch: (search) => set({ search, page: 1 }),
      setViewMode: (viewMode) => set({ viewMode }),
      resetAll: () => set({ ...DEFAULT_MONITORS_TABLE_VIEW, hidden: [...DEFAULT_MONITORS_TABLE_VIEW.hidden] }),
    }),
    {
      name: MONITORS_TABLE_STORAGE_KEY,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (s): MonitorsTableView => ({
        hidden: s.hidden, sortKey: s.sortKey, sortDir: s.sortDir, pageSize: s.pageSize,
        page: s.page, search: s.search, viewMode: s.viewMode,
      }),
    },
  ),
);

export interface MonitorsSortContext {
  manufacturerName?: (id: number | null | undefined) => string;
  modelName?: (id: number | null | undefined) => string;
  /** The monitor's event rollups; without it every count reads 0. */
  summary?: (id: number) => EventSummary;
}

export interface PeriodCell { count: number; disk: number }

/** One period of a monitor's rollup: the event count and the bytes on disk. */
export function periodCell(s: EventSummary, period: CountPeriod): PeriodCell {
  switch (period) {
    case 'events': return { count: s.total_events, disk: s.total_event_disk_space };
    case 'hour': return { count: s.hour_events, disk: s.hour_event_disk_space };
    case 'day': return { count: s.day_events, disk: s.day_event_disk_space };
    case 'week': return { count: s.week_events, disk: s.week_event_disk_space };
    case 'month': return { count: s.month_events, disk: s.month_event_disk_space };
    case 'archived': return { count: s.archived_events, disk: s.archived_event_disk_space };
  }
}

export type PeriodTotals = Record<CountPeriod, PeriodCell>;

/** The footer's period totals over the given monitors (ajax/console.php `event_totals`). */
export function periodTotals(ids: number[], summaryOf: (id: number) => EventSummary): PeriodTotals {
  const totals = Object.fromEntries(
    MONITORS_COUNT_PERIODS.map((p) => [p, { count: 0, disk: 0 }]),
  ) as PeriodTotals;
  for (const id of ids) {
    const s = summaryOf(id);
    for (const p of MONITORS_COUNT_PERIODS) {
      const c = periodCell(s, p);
      totals[p].count += c.count;
      totals[p].disk += c.disk;
    }
  }
  return totals;
}

const countOf = (m: Monitor, period: CountPeriod, ctx: MonitorsSortContext) =>
  (ctx.summary ? periodCell(ctx.summary(m.id), period).count : 0);

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

function compareMonitors(a: Monitor, b: Monitor, key: MonitorsSortKey, ctx: MonitorsSortContext): number {
  switch (key) {
    case 'id': return a.id - b.id;
    case 'name': return byText(a.name, b.name);
    case 'manufacturer':
      return byText(ctx.manufacturerName?.(a.manufacturer_id) ?? '', ctx.manufacturerName?.(b.manufacturer_id) ?? '');
    case 'model': return byText(ctx.modelName?.(a.model_id) ?? '', ctx.modelName?.(b.model_id) ?? '');
    case 'function': return byText(a.capturing ?? '', b.capturing ?? '');
    case 'source': return byText(monitorSource(a), monitorSource(b));
    case 'events':
    case 'hour':
    case 'day':
    case 'week':
    case 'month':
    case 'archived':
      return countOf(a, key, ctx) - countOf(b, key, ctx);
    case 'zones': return (a.zone_count ?? 0) - (b.zone_count ?? 0);
    // Monitors without a sequence sort last, as on the classic console.
    case 'sequence':
      return (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER);
  }
}

/** A sorted copy; ties keep their incoming order. */
export function sortMonitors(
  monitors: Monitor[],
  key: MonitorsSortKey,
  dir: MonitorsSortDir,
  ctx: MonitorsSortContext = {},
): Monitor[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...monitors].sort((a, b) => sign * compareMonitors(a, b, key, ctx));
}

/**
 * The table search: a substring, any case, over the name, the id, the Source
 * cell (host or device) and the full path.
 */
export function searchMonitors(monitors: Monitor[], query: string): Monitor[] {
  const q = query.trim().toLowerCase();
  if (!q) return monitors;
  return monitors.filter((m) =>
    [String(m.id), m.name, monitorSource(m), m.path, m.device, m.host]
      .some((v) => (v ?? '').toLowerCase().includes(q)),
  );
}

/** Pages for `total` rows; All (0) is one page, and an empty table has one. */
export function pageCount(total: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

/** A stored page that the current rows no longer reach falls back into range. */
export function clampPage(page: number, pages: number): number {
  return Math.min(Math.max(1, page), pages);
}
