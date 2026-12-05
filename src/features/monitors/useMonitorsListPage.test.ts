import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { db, server, setupMockServer } from '@/test/msw/server';
import { makeMonitor } from '@/test/fixtures';
import { useMonitorsListPage } from './useMonitorsListPage';
import { useMonitorsTableStore } from './monitorsTable';

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));

setupMockServer();

beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true,
  });
});
afterAll(() => useAuthStore.getState().clearAuth());

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useMonitorsTableStore.getState().resetAll();
  useMonitorFilterStore.getState().reset();
  db.monitors = [
    makeMonitor({ id: 1, name: 'Front Door', capturing: 'Always', sequence: 3, path: 'rtsp://10.0.0.5/a' }),
    makeMonitor({ id: 2, name: 'Back Yard', capturing: 'Always', sequence: 1, path: 'rtsp://192.0.2.1/zz' }),
    makeMonitor({ id: 3, name: 'Garage', capturing: 'None', sequence: 2, path: 'rtsp://10.0.0.7/b' }),
  ];
  server.use(http.get('/api/v3/live/sessions', () => HttpResponse.json([2])));
});

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

async function renderPage() {
  const hook = renderHook(() => useMonitorsListPage(), { wrapper: makeWrapper() });
  await waitFor(() => expect(hook.result.current.monitors).toHaveLength(3));
  return hook;
}

const ids = (ms: Array<{ id: number }>) => ms.map((m) => m.id);

describe('useMonitorsListPage', () => {
  it('loads every monitor in sequence order and the live session ids', async () => {
    const { result } = await renderPage();
    expect(ids(result.current.matching)).toEqual([2, 3, 1]);
    expect(ids(result.current.rows)).toEqual([2, 3, 1]);
    expect(result.current.totalPages).toBe(1);
    await waitFor(() => expect(result.current.liveSessionIds.has(2)).toBe(true));
  });

  it('searches name, source and path, and filters by status', async () => {
    const { result } = await renderPage();
    await waitFor(() => expect(result.current.liveSessions).toEqual([2]));

    act(() => result.current.setSearchQuery('front'));
    expect(ids(result.current.matching)).toEqual([1]);
    act(() => result.current.setSearchQuery('192.0.2'));
    expect(ids(result.current.matching)).toEqual([2]);
    act(() => result.current.setSearchQuery('/b'));
    expect(ids(result.current.matching)).toEqual([3]);

    act(() => result.current.setSearchQuery(''));
    act(() => result.current.setStatusFilter('inactive'));
    expect(ids(result.current.matching)).toEqual([3]);
    act(() => result.current.setStatusFilter('streaming'));
    expect(ids(result.current.matching)).toEqual([2]);
    act(() => result.current.setStatusFilter('active'));
    expect(ids(result.current.matching)).toEqual([2, 1]);
  });

  it('sorts by a column, flips it, and resets to the sequence order', async () => {
    const { result } = await renderPage();
    expect(result.current.isDefaultSort).toBe(true);
    act(() => result.current.toggleSort('name'));
    expect(ids(result.current.matching)).toEqual([2, 1, 3]);
    act(() => result.current.toggleSort('name'));
    expect(ids(result.current.matching)).toEqual([3, 1, 2]);
    expect(result.current.isDefaultSort).toBe(false);
    act(() => result.current.resetSort());
    expect(ids(result.current.matching)).toEqual([2, 3, 1]);
  });

  it('pages with the chosen size and keeps the page in range', async () => {
    db.monitors = Array.from({ length: 30 }, (_, i) => makeMonitor({ id: i + 1, name: `Cam ${i + 1}`, sequence: i + 1 }));
    const { result } = renderHook(() => useMonitorsListPage(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitors).toHaveLength(30));
    // ZM_WEB_EVENTS_PER_PAGE falls back to 25.
    expect(result.current.pageSize).toBe(25);
    expect(result.current.totalPages).toBe(2);
    act(() => result.current.setPage(2));
    expect(ids(result.current.rows)).toEqual([26, 27, 28, 29, 30]);
    act(() => result.current.setPageSize(10));
    expect(result.current.page).toBe(1);
    expect(result.current.totalPages).toBe(3);
    act(() => result.current.setPage(9));
    expect(result.current.page).toBe(3);
    act(() => result.current.setPageSize(0));
    expect(result.current.rows).toHaveLength(30);
    expect(result.current.pageSizeOptions).toEqual([10, 25, 50, 100, 200, 0]);
  });

  it('adds a configured page size the legacy list lacks', async () => {
    server.use(http.get('/api/v3/configs', () => HttpResponse.json({
      items: [{ name: 'ZM_WEB_EVENTS_PER_PAGE', value: '30' }], total: 1, per_page: 1000, current_page: 1, last_page: 1,
    })));
    const { result } = await renderPage();
    await waitFor(() => expect(result.current.pageSize).toBe(30));
    expect(result.current.pageSizeOptions).toEqual([10, 25, 30, 50, 100, 200, 0]);
  });

  it('selects rows, toggles the page, and Select narrows to the checked rows', async () => {
    const { result } = await renderPage();
    expect(result.current.canSelect).toBe(true);
    act(() => result.current.toggleSelected(1));
    act(() => result.current.toggleSelected(3));
    expect([...result.current.selectedIds].sort()).toEqual([1, 3]);
    act(() => result.current.toggleSelected(3));
    expect([...result.current.selectedIds]).toEqual([1]);

    act(() => result.current.toggleAllOnPage());
    expect(result.current.selectedIds.size).toBe(3);
    act(() => result.current.toggleAllOnPage());
    expect(result.current.selectedIds.size).toBe(0);

    act(() => result.current.toggleSelected(1));
    act(() => result.current.toggleSelected(2));
    act(() => result.current.selectChecked());
    expect(useMonitorFilterStore.getState().monitorIds).toEqual([2, 1]);
    expect(result.current.selectedIds.size).toBe(0);
    await waitFor(() => expect(ids(result.current.matching)).toEqual([2, 1]));
    expect(result.current.filterCount).toBe(2);

    // Nothing checked: Select leaves the filter alone.
    act(() => result.current.selectChecked());
    expect(useMonitorFilterStore.getState().monitorIds).toEqual([2, 1]);
    act(() => result.current.clearSelection());
  });

  it('keeps sort and search across a remount', async () => {
    const first = await renderPage();
    act(() => first.result.current.toggleSort('name'));
    act(() => first.result.current.setSearchQuery('a'));
    first.unmount();

    const { result } = await renderPage();
    expect(result.current.sortKey).toBe('name');
    expect(result.current.searchQuery).toBe('a');
  });

  it('looks up manufacturer and model names only while the column shows', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v3/manufacturers', () => {
        calls += 1;
        return HttpResponse.json({ items: [{ id: 4, name: 'Axis' }], total: 1, per_page: 500, current_page: 1, last_page: 1 });
      }),
      http.get('/api/v3/models', () =>
        HttpResponse.json({ items: [{ id: 6, name: 'P1375', manufacturer_id: 4 }], total: 1, per_page: 500, current_page: 1, last_page: 1 })),
    );
    const { result } = await renderPage();
    expect(result.current.isVisible('manufacturer')).toBe(false);
    expect(calls).toBe(0);
    act(() => result.current.toggleColumn('manufacturer'));
    act(() => result.current.toggleColumn('model'));
    await waitFor(() => expect(result.current.manufacturerName(4)).toBe('Axis'));
    await waitFor(() => expect(result.current.modelName(6)).toBe('P1375'));
    expect(result.current.modelName(null)).toBe('');
    expect(result.current.modelName(99)).toBe('');
    act(() => result.current.resetColumns());
    expect(result.current.isVisible('model')).toBe(false);
  });

  it('requestDelete asks first and only deletes on confirm', async () => {
    let deleted: string[] = [];
    server.use(
      http.delete('/api/v3/monitors/:id', ({ params }) => {
        deleted = [...deleted, params.id as string];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { result } = await renderPage();

    confirmSpy.mockReturnValue(false);
    act(() => result.current.requestDelete(3, 'Garage'));
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('"Garage"'));
    await new Promise((r) => setTimeout(r, 30));
    expect(deleted).toEqual([]);

    confirmSpy.mockReturnValue(true);
    act(() => result.current.requestDelete(3, 'Garage'));
    await waitFor(() => expect(deleted).toEqual(['3']));
  });

  it('starts in the table, toggles view mode and seeds the Add editor', async () => {
    const { result } = await renderPage();
    expect(result.current.viewMode).toBe('table');
    act(() => result.current.setViewMode('grid'));
    expect(result.current.viewMode).toBe('grid');
    expect(result.current.addSeed).toBeNull();
    act(() => result.current.openAdd());
    // The seed names the monitor after the next id across every monitor.
    await waitFor(() => expect(result.current.addSeed).not.toBeNull());
    expect(result.current.addSeed!.values.name).toBe('Monitor-4');
    act(() => result.current.closeAdd());
    expect(result.current.addSeed).toBeNull();
  });

  it('totals the periods and runtime over every matching monitor and scopes the footer links', async () => {
    const fresh = new Date().toISOString();
    db.monitorStatuses = [
      { monitor_id: 1, status: 'Connected', capture_fps: '10.00', analysis_fps: '5.00', capture_bandwidth: 2048, updated_on: fresh },
      { monitor_id: 2, status: 'Connected', capture_fps: '2.50', analysis_fps: '0.00', capture_bandwidth: 1024, updated_on: fresh },
    ];
    const summariesHit = vi.fn();
    server.use(http.get('/api/v3/event-summaries', () => {
      summariesHit();
      return HttpResponse.json({
        items: [
          { ...ZERO, monitor_id: 1, total_events: 30, total_event_disk_space: 100, day_events: 2 },
          { ...ZERO, monitor_id: 2, total_events: 4, total_event_disk_space: 50 },
        ],
        total: 2, per_page: 200, current_page: 1, last_page: 1,
      });
    }));
    const { result } = await renderPage();
    await waitFor(() => expect(result.current.totals.events.count).toBe(34));
    expect(result.current.totals.events.disk).toBe(150);
    expect(result.current.totals.day.count).toBe(2);
    expect(result.current.summaryFor(1).total_events).toBe(30);
    // A monitor with no rollup row reads zeros, not undefined.
    expect(result.current.summaryFor(3).total_events).toBe(0);
    await waitFor(() => expect(result.current.hasRuntime).toBe(true));
    expect(result.current.runtimeTotals.bandwidth).toBe(3072);
    expect(result.current.runtimeTotals.captureFps).toBe(12.5);
    // Unnarrowed: no monitor term, the events list's default is every monitor.
    expect(result.current.eventsScope).toEqual({});

    act(() => result.current.setSearchQuery('10.0.0'));
    await waitFor(() => expect(ids(result.current.matching)).toEqual([3, 1]));
    expect(result.current.totals.events.count).toBe(30);
    expect(result.current.eventsScope).toEqual({ monitor_id: [3, 1] });

    act(() => result.current.setSearchQuery(''));
    act(() => result.current.setStatusFilter('inactive'));
    await waitFor(() => expect(ids(result.current.matching)).toEqual([3]));
    expect(result.current.eventsScope).toEqual({ monitor_id: 3 });
  });

  it('skips the event rollups while no count column is on screen', async () => {
    const summariesHit = vi.fn();
    server.use(http.get('/api/v3/event-summaries', () => {
      summariesHit();
      return HttpResponse.json({ items: [], total: 0, per_page: 200, current_page: 1, last_page: 1 });
    }));
    for (const key of ['events', 'hour', 'day', 'week', 'month', 'archived'] as const) {
      useMonitorsTableStore.getState().toggleColumn(key);
    }
    await renderPage();
    await new Promise((r) => setTimeout(r, 30));
    expect(summariesHit).not.toHaveBeenCalled();
  });

  it('opens a group in Montage Review through the shared filter', async () => {
    const { result } = await renderPage();
    act(() => result.current.reviewGroup(14));
    expect(useMonitorFilterStore.getState().groupIds).toEqual([14]);
  });
});

const ZERO = {
  monitor_id: 0,
  total_events: 0, total_event_disk_space: 0, hour_events: 0, hour_event_disk_space: 0,
  day_events: 0, day_event_disk_space: 0, week_events: 0, week_event_disk_space: 0,
  month_events: 0, month_event_disk_space: 0, archived_events: 0, archived_event_disk_space: 0,
};
