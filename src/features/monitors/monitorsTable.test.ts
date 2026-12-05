import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeMonitor } from '@/test/fixtures';
import {
  DEFAULT_MONITORS_TABLE_VIEW,
  MONITORS_PAGE_SIZES,
  MONITORS_TABLE_COLUMNS,
  MONITORS_TABLE_STORAGE_KEY,
  clampPage,
  pageCount,
  safeLocalStorage,
  searchMonitors,
  sortMonitors,
  useMonitorsTableStore,
} from './monitorsTable';

const cams = [
  makeMonitor({ id: 1, name: 'Front Door', sequence: 2, path: 'rtsp://10.0.0.5/live', host: '', zone_count: 3, capturing: 'Always' }),
  makeMonitor({ id: 2, name: 'back yard', sequence: 1, path: 'rtsp://192.0.2.1/zz', host: '', zone_count: 0, capturing: 'None' }),
  makeMonitor({ id: 3, name: 'Garage', sequence: null, type: 'Local', device: '/dev/video0', path: '', zone_count: 1, capturing: 'Ondemand' }),
];

describe('columns', () => {
  it('keeps legacy order and hides Manufacturer, Model and Sequence first', () => {
    expect(MONITORS_TABLE_COLUMNS).toEqual([
      'id', 'thumbnail', 'name', 'manufacturer', 'model', 'function', 'source', 'zones', 'sequence',
    ]);
    expect(DEFAULT_MONITORS_TABLE_VIEW.hidden).toEqual(['manufacturer', 'model', 'sequence']);
  });

  it('offers legacy page sizes, 0 meaning All', () => {
    expect(MONITORS_PAGE_SIZES).toEqual([10, 25, 50, 100, 200, 0]);
  });
});

describe('sortMonitors', () => {
  it('sorts by sequence by default with unsequenced monitors last', () => {
    expect(sortMonitors(cams, 'sequence', 'asc').map((m) => m.id)).toEqual([2, 1, 3]);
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
