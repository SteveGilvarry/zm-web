import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { Monitor } from '@/types';
import type { ConsoleColumnKey } from '@/features/console/consoleColumns';
import { monitorSource } from './filterMonitors';

/**
 * The modern Monitors table: its columns, sort, search and the state legacy's
 * `zmConsoleTable` cookie keeps (console.php:233-246). The classic console
 * has its own store; the column keys are shared so labels come from
 * `consoleColumnLabel`.
 */
export const MONITORS_TABLE_COLUMNS = [
  'id', 'thumbnail', 'name', 'manufacturer', 'model', 'function', 'source', 'zones', 'sequence',
] as const satisfies readonly ConsoleColumnKey[];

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
}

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
