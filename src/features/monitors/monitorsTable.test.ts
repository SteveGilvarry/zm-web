import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeMonitor } from '@/test/fixtures';
import {
  DEFAULT_MONITORS_TABLE_VIEW,
  MONITORS_PAGE_SIZES,
  MONITORS_TABLE_COLUMNS,
  MONITORS_TABLE_STORAGE_KEY,
  MONITORS_COUNT_PERIODS,
  clampPage,
  pageCount,
  periodCell,
  periodTotals,
  safeLocalStorage,
  searchMonitors,
  sortMonitors,
  useMonitorsTableStore,
} from './monitorsTable';
import type { EventSummary } from '@/api/eventSummaries';

function summary(monitorId: number, over: Partial<EventSummary> = {}): EventSummary {
  return {
    monitor_id: monitorId,
    total_events: 0, total_event_disk_space: 0, hour_events: 0, hour_event_disk_space: 0,
    day_events: 0, day_event_disk_space: 0, week_events: 0, week_event_disk_space: 0,
    month_events: 0, month_event_disk_space: 0, archived_events: 0, archived_event_disk_space: 0,
    ...over,
  };
}

const cams = [
  makeMonitor({ id: 1, name: 'Front Door', sequence: 2, path: 'rtsp://10.0.0.5/live', host: '', zone_count: 3, capturing: 'Always' }),
  makeMonitor({ id: 2, name: 'back yard', sequence: 1, path: 'rtsp://192.0.2.1/zz', host: '', zone_count: 0, capturing: 'None' }),
  makeMonitor({ id: 3, name: 'Garage', sequence: null, type: 'Local', device: '/dev/video0', path: '', zone_count: 1, capturing: 'Ondemand' }),
];

describe('columns', () => {
  it('keeps legacy order and hides Manufacturer, Model and Sequence first', () => {
    expect(MONITORS_TABLE_COLUMNS).toEqual([
      'id', 'thumbnail', 'name', 'manufacturer', 'model', 'function', 'source',
      'events', 'hour', 'day', 'week', 'month', 'archived', 'zones', 'sequence',
    ]);
    expect(MONITORS_COUNT_PERIODS).toEqual(['events', 'hour', 'day', 'week', 'month', 'archived']);
    expect(DEFAULT_MONITORS_TABLE_VIEW.hidden).toEqual(['manufacturer', 'model', 'sequence']);
  });

  it('offers legacy page sizes, 0 meaning All', () => {
    expect(MONITORS_PAGE_SIZES).toEqual([10, 25, 50, 100, 200, 0]);
  });
});

describe('sortMonitors', () => {
  it('sorts by sequence, reading an unset one as 0 like the legacy console', () => {
    expect(sortMonitors(cams, 'sequence', 'asc').map((m) => m.id)).toEqual([3, 2, 1]);
    expect(sortMonitors(cams, 'sequence', 'desc').map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('sorts names case-insensitively, both ways', () => {
    expect(sortMonitors(cams, 'name', 'asc').map((m) => m.id)).toEqual([2, 1, 3]);
    expect(sortMonitors(cams, 'name', 'desc').map((m) => m.id)).toEqual([3, 1, 2]);
  });

  it('sorts by id, zones, source and function', () => {
    expect(sortMonitors(cams, 'id', 'desc').map((m) => m.id)).toEqual([3, 2, 1]);
    expect(sortMonitors(cams, 'zones', 'asc').map((m) => m.id)).toEqual([2, 3, 1]);
    // Source: 10.0.0.5, 192.0.2.1, /dev/video0.
    expect(sortMonitors(cams, 'source', 'asc').map((m) => m.id)).toEqual([3, 1, 2]);
    // Function sorts on the capture mode: Always, None, Ondemand.
    expect(sortMonitors(cams, 'function', 'asc').map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('sorts manufacturer and model by their names from the lookup', () => {
    const rows = [
      makeMonitor({ id: 1, manufacturer_id: 7, model_id: 9 }),
      makeMonitor({ id: 2, manufacturer_id: 8, model_id: null }),
    ];
    const ctx = {
      manufacturerName: (id: number | null | undefined) => (id === 7 ? 'Zeta' : id === 8 ? 'Axis' : ''),
      modelName: (id: number | null | undefined) => (id === 9 ? 'M1' : ''),
    };
    expect(sortMonitors(rows, 'manufacturer', 'asc', ctx).map((m) => m.id)).toEqual([2, 1]);
    expect(sortMonitors(rows, 'model', 'asc', ctx).map((m) => m.id)).toEqual([2, 1]);
    // Without a lookup every name is blank and the order holds.
    expect(sortMonitors(rows, 'model', 'asc').map((m) => m.id)).toEqual([1, 2]);
  });

  it('does not reorder the input', () => {
    const input = [...cams];
    sortMonitors(input, 'name', 'desc');
    expect(input.map((m) => m.id)).toEqual([1, 2, 3]);
  });
});

describe('period counts', () => {
  const summaries = [
    summary(1, { total_events: 30, total_event_disk_space: 2_097_152, hour_events: 7, hour_event_disk_space: 1024, archived_events: 3 }),
    summary(2, { total_events: 4, total_event_disk_space: 1_048_576, day_events: 1, day_event_disk_space: 512 }),
  ];
  const summaryOf = (id: number) => summaries.find((s) => s.monitor_id === id) ?? summary(id);

  it('reads one period of a summary as its count and bytes', () => {
    expect(periodCell(summaries[0], 'events')).toEqual({ count: 30, disk: 2_097_152 });
    expect(periodCell(summaries[0], 'hour')).toEqual({ count: 7, disk: 1024 });
    expect(periodCell(summaries[1], 'day')).toEqual({ count: 1, disk: 512 });
    expect(periodCell(summaries[1], 'week')).toEqual({ count: 0, disk: 0 });
    expect(periodCell(summaries[1], 'month')).toEqual({ count: 0, disk: 0 });
    expect(periodCell(summaries[0], 'archived')).toEqual({ count: 3, disk: 0 });
  });

  it('totals every period over the monitors it is given', () => {
    const totals = periodTotals([1, 2, 3], summaryOf);
    expect(totals.events).toEqual({ count: 34, disk: 3_145_728 });
    expect(totals.hour).toEqual({ count: 7, disk: 1024 });
    expect(totals.day).toEqual({ count: 1, disk: 512 });
    expect(totals.archived).toEqual({ count: 3, disk: 0 });
    expect(periodTotals([2], summaryOf).events).toEqual({ count: 4, disk: 1_048_576 });
    expect(periodTotals([], summaryOf).events).toEqual({ count: 0, disk: 0 });
  });

  it('sorts by a period count from the summaries', () => {
    const ms = [makeMonitor({ id: 1 }), makeMonitor({ id: 2 }), makeMonitor({ id: 3 })];
    expect(sortMonitors(ms, 'events', 'asc', { summary: summaryOf }).map((m) => m.id)).toEqual([3, 2, 1]);
    expect(sortMonitors(ms, 'day', 'desc', { summary: summaryOf }).map((m) => m.id)).toEqual([2, 1, 3]);
    for (const key of ['hour', 'week', 'month', 'archived'] as const) {
      expect(sortMonitors(ms, key, 'asc', { summary: summaryOf })).toHaveLength(3);
    }
    // No summaries yet: every count is 0 and the order holds.
    expect(sortMonitors(ms, 'events', 'asc').map((m) => m.id)).toEqual([1, 2, 3]);
  });
});

describe('searchMonitors', () => {
  it('returns everything for a blank query', () => {
    expect(searchMonitors(cams, '  ')).toBe(cams);
  });

  it('matches name, source, path and id, ignoring case', () => {
    expect(searchMonitors(cams, 'GARAGE').map((m) => m.id)).toEqual([3]);
    expect(searchMonitors(cams, '192.0.2').map((m) => m.id)).toEqual([2]);
    expect(searchMonitors(cams, '/live').map((m) => m.id)).toEqual([1]);
    expect(searchMonitors(cams, 'video0').map((m) => m.id)).toEqual([3]);
    expect(searchMonitors(cams, '2').map((m) => m.id)).toContain(2);
  });

  it('does not match runtime words legacy leaves out', () => {
    expect(searchMonitors(cams, 'Offline')).toEqual([]);
  });
});

describe('paging helpers', () => {
  it('counts pages, All being one page', () => {
    expect(pageCount(0, 10)).toBe(1);
    expect(pageCount(25, 10)).toBe(3);
    expect(pageCount(25, 0)).toBe(1);
  });

  it('clamps a page that no longer exists', () => {
    expect(clampPage(5, 3)).toBe(3);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(2, 3)).toBe(2);
  });
});

describe('useMonitorsTableStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useMonitorsTableStore.getState().resetAll();
  });

  it('toggles columns and resets them to the legacy defaults', () => {
    const s = useMonitorsTableStore.getState();
    s.toggleColumn('model');
    expect(useMonitorsTableStore.getState().hidden).toEqual(['manufacturer', 'sequence']);
    useMonitorsTableStore.getState().toggleColumn('zones');
    expect(useMonitorsTableStore.getState().hidden).toContain('zones');
    useMonitorsTableStore.getState().resetColumns();
    expect(useMonitorsTableStore.getState().hidden).toEqual(['manufacturer', 'model', 'sequence']);
  });

  it('flips direction on the same column and starts a new column ascending', () => {
    const s = useMonitorsTableStore.getState();
    s.toggleSort('name');
    expect(useMonitorsTableStore.getState()).toMatchObject({ sortKey: 'name', sortDir: 'asc' });
    useMonitorsTableStore.getState().toggleSort('name');
    expect(useMonitorsTableStore.getState()).toMatchObject({ sortKey: 'name', sortDir: 'desc' });
    useMonitorsTableStore.getState().resetSort();
    expect(useMonitorsTableStore.getState()).toMatchObject({ sortKey: 'sequence', sortDir: 'asc' });
  });

  it('returns to page 1 when the search or page size changes', () => {
    useMonitorsTableStore.getState().setPage(3);
    useMonitorsTableStore.getState().setSearch('gate');
    expect(useMonitorsTableStore.getState()).toMatchObject({ page: 1, search: 'gate' });
    useMonitorsTableStore.getState().setPage(2);
    useMonitorsTableStore.getState().setPageSize(50);
    expect(useMonitorsTableStore.getState()).toMatchObject({ page: 1, pageSize: 50 });
  });

  it('writes sort, size, page, search, columns and view to localStorage', () => {
    const s = useMonitorsTableStore.getState();
    s.toggleSort('name');
    s.toggleSort('name');
    s.setPageSize(10);
    s.setSearch('door');
    s.setPage(2);
    s.toggleColumn('sequence');
    s.setViewMode('grid');
    const saved = JSON.parse(window.localStorage.getItem(MONITORS_TABLE_STORAGE_KEY) ?? '{}');
    expect(saved.state).toEqual({
      hidden: ['manufacturer', 'model'],
      sortKey: 'name',
      sortDir: 'desc',
      pageSize: 10,
      page: 2,
      search: 'door',
      viewMode: 'grid',
    });
  });

  it('reads the saved state back on rehydrate', async () => {
    window.localStorage.setItem(MONITORS_TABLE_STORAGE_KEY, JSON.stringify({
      state: { ...DEFAULT_MONITORS_TABLE_VIEW, sortKey: 'id', sortDir: 'desc', search: 'yard' },
      version: 0,
    }));
    await useMonitorsTableStore.persist.rehydrate();
    expect(useMonitorsTableStore.getState()).toMatchObject({ sortKey: 'id', sortDir: 'desc', search: 'yard' });
  });
});

describe('safeLocalStorage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('passes reads and writes through', () => {
    safeLocalStorage.setItem('zz-k', 'v');
    expect(safeLocalStorage.getItem('zz-k')).toBe('v');
    safeLocalStorage.removeItem('zz-k');
    expect(safeLocalStorage.getItem('zz-k')).toBeNull();
  });

  it('swallows a storage that throws', () => {
    const boom = () => { throw new Error('denied'); };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);
    expect(safeLocalStorage.getItem('k')).toBeNull();
    expect(() => safeLocalStorage.setItem('k', 'v')).not.toThrow();
    expect(() => safeLocalStorage.removeItem('k')).not.toThrow();
  });
});
