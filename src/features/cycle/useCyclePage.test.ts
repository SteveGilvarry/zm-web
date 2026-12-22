import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type { Monitor } from '@/types';
import { useAuthStore } from '@/stores/auth';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { CYCLE_DEFAULT_INTERVAL_S, useCyclePage, useCycleRotation } from './useCyclePage';

let mockSearch: Record<string, unknown> = {};
vi.mock('@tanstack/react-router', () => ({ useSearch: () => mockSearch, useNavigate: () => vi.fn() }));

const m = (id: number, over: Partial<Monitor> = {}): Monitor =>
  ({ id, name: `Cam ${id}`, capturing: 'Always', width: 1920, height: 1080, orientation: 'ROTATE_0', ...over }) as unknown as Monitor;

describe('useCycleRotation', () => {
  it('wraps in both directions and resets the countdown on a move', () => {
    const list = [m(1), m(2), m(3)];
    const { result } = renderHook(() => useCycleRotation(list));
    expect(result.current.current?.id).toBe(1);
    act(() => result.current.prev());
    expect(result.current.current?.id).toBe(3);
    act(() => result.current.next());
    act(() => result.current.next());
    expect(result.current.current?.id).toBe(2);
    act(() => result.current.setInterval(5));
    expect(result.current.countdown).toBe(5);
  });

  it('starts on the requested monitor once it appears, then yields to the operator', () => {
    const { result, rerender } = renderHook(
      ({ list }: { list: Monitor[] }) => useCycleRotation(list, { startMonitorId: 3 }),
      { initialProps: { list: [] as Monitor[] } },
    );
    expect(result.current.current).toBeUndefined();
    rerender({ list: [m(1), m(2), m(3)] });
    expect(result.current.current?.id).toBe(3);
    expect(result.current.index).toBe(2);
    act(() => result.current.next());
    expect(result.current.current?.id).toBe(1);
  });

  it('auto-advances from the resolved start position, not from zero', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useCycleRotation([m(1), m(2), m(3)], { startMonitorId: 2 }));
      act(() => result.current.setInterval(5));
      act(() => { vi.advanceTimersByTime(5_000); });
      expect(result.current.current?.id).toBe(3);
      act(() => result.current.togglePause());
      act(() => { vi.advanceTimersByTime(10_000); });
      expect(result.current.current?.id).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clamps when the list shrinks under it', () => {
    const { result, rerender } = renderHook(({ list }: { list: Monitor[] }) => useCycleRotation(list), {
      initialProps: { list: [m(1), m(2), m(3)] },
    });
    act(() => result.current.jumpTo(2));
    rerender({ list: [m(1), m(2)] });
    expect(result.current.index).toBe(0);
  });

  it('follows the monitor on stage when the list changes around it', () => {
    const { result, rerender } = renderHook(({ list }: { list: Monitor[] }) => useCycleRotation(list), {
      initialProps: { list: [m(1), m(2), m(3)] },
    });
    act(() => result.current.jumpTo(1)); // Cam 2
    act(() => result.current.togglePause());
    rerender({ list: [m(2), m(3)] });
    expect(result.current.current?.id).toBe(2);
    // Without reloadOnMove a pause survives.
    expect(result.current.isPaused).toBe(true);
    act(() => result.current.next());
    expect(result.current.isPaused).toBe(true);
  });

  it('keeps its place across an emptied list (the Watch sidebar closing)', () => {
    const { result, rerender } = renderHook(({ list }: { list: Monitor[] }) => useCycleRotation(list), {
      initialProps: { list: [m(1), m(2), m(3)] },
    });
    act(() => result.current.jumpTo(2));
    rerender({ list: [] });
    rerender({ list: [m(1), m(2), m(3)] });
    expect(result.current.current?.id).toBe(3);
  });

  it('reloadOnMove: a pause survives a step, a list change restarts from the first monitor', () => {
    const { result, rerender } = renderHook(
      ({ list }: { list: Monitor[] }) => useCycleRotation(list, { reloadOnMove: true }),
      { initialProps: { list: [m(1), m(2), m(3)] } },
    );
    act(() => result.current.togglePause());
    act(() => result.current.next());
    expect(result.current.current?.id).toBe(2);
    // Legacy keeps the pause in sessionStorage across the page load (d179e5ab7).
    expect(result.current.isPaused).toBe(true);
    act(() => result.current.prev());
    expect(result.current.isPaused).toBe(true);
    act(() => result.current.jumpTo(2));
    expect(result.current.isPaused).toBe(true);

    act(() => result.current.next());
    rerender({ list: [m(2), m(3)] });
    expect(result.current.current?.id).toBe(2);
    expect(result.current.index).toBe(0);
    expect(result.current.isPaused).toBe(true);
  });

  it('a paused cycle does not advance after the dwell, even after a step', () => {
    vi.useFakeTimers();
    try {
      const list = [m(1), m(2), m(3)];
      const { result } = renderHook(() => useCycleRotation(list, { reloadOnMove: true, defaultIntervalS: 5 }));
      act(() => result.current.pause());
      act(() => result.current.next());
      act(() => { vi.advanceTimersByTime(12_000); });
      expect(result.current.current?.id).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pauseStorageKey keeps the pause in sessionStorage across a remount', () => {
    sessionStorage.clear();
    const list = [m(1), m(2)];
    const first = renderHook(() => useCycleRotation(list, { pauseStorageKey: 'zmCyclePaused' }));
    expect(first.result.current.isPaused).toBe(false);
    act(() => first.result.current.togglePause());
    expect(sessionStorage.getItem('zmCyclePaused')).toBe('1');
    first.unmount();

    const second = renderHook(() => useCycleRotation(list, { pauseStorageKey: 'zmCyclePaused' }));
    expect(second.result.current.isPaused).toBe(true);
    act(() => second.result.current.togglePause());
    expect(sessionStorage.getItem('zmCyclePaused')).toBeNull();
    second.unmount();
  });

  it('pauseStorageKey survives a sessionStorage that throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    try {
      const { result } = renderHook(() => useCycleRotation([m(1), m(2)], { pauseStorageKey: 'zmCyclePaused' }));
      expect(result.current.isPaused).toBe(false);
      act(() => result.current.togglePause());
      expect(result.current.isPaused).toBe(true);
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });

  it('a start monitor that survives a list change is kept', () => {
    const { result, rerender } = renderHook(
      ({ list }: { list: Monitor[] }) => useCycleRotation(list, { startMonitorId: 3, reloadOnMove: true }),
      { initialProps: { list: [m(1), m(2), m(3)] } },
    );
    expect(result.current.current?.id).toBe(3);
    rerender({ list: [m(1), m(3)] });
    expect(result.current.current?.id).toBe(3);
  });
});

const configs = (rows: Array<{ name: string; value: string }>) =>
  HttpResponse.json({ items: rows.map((r, i) => ({ id: i + 1, ...r })), total: rows.length, per_page: 1000, current_page: 1, last_page: 1 });

const server = setupServer(
  http.get('/api/v3/monitors', () =>
    HttpResponse.json({ items: [m(1), m(2, { capturing: 'None' }), m(3)], total: 3, per_page: 100, current_page: 1, last_page: 1 })),
  http.get('/api/v3/configs', () => configs([{ name: 'ZM_WEB_REFRESH_CYCLE', value: '30' }])),
);
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); mockSearch = {}; });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
}

describe('useCyclePage', () => {
  it('opens on the full column width, a portrait camera included', async () => {
    server.use(http.get('/api/v3/monitors', () => HttpResponse.json({
      items: [m(1, { orientation: 'ROTATE_90' })], total: 1, per_page: 100, current_page: 1, last_page: 1,
    })));
    const { result } = renderHook(() => useCyclePage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.current?.id).toBe(1));
    expect(result.current.stage.style).toMatchObject({ width: '100%', maxWidth: '100%' });
    expect(result.current.stage.style.height).toBeUndefined();
  });

  it('applies the groups of a legacy GroupId[] link to the filter', async () => {
    mockSearch = { group: '2,5' };
    renderHook(() => useCyclePage(), { wrapper: wrapper() });
    await waitFor(() => expect(useMonitorFilterStore.getState().groupIds).toEqual([2, 5]));
    useMonitorFilterStore.getState().setGroupIds([]);
  });

  it('rotates over capturing monitors, honours ?monitor_id, and a caller-supplied source', async () => {
    mockSearch = { monitor_id: 3 };
    const { result } = renderHook(() => useCyclePage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.monitors).toHaveLength(2));
    expect(result.current.monitors.map((x) => x.id)).toEqual([1, 3]);
    expect(result.current.current?.id).toBe(3);
    expect(result.current.allMonitors).toHaveLength(3);
  });

  it('narrows the rotation to the filter-bar survivors and exposes the stage controls', async () => {
    const { result } = renderHook(() => useCyclePage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.monitors).toHaveLength(2));
    act(() => result.current.setFilteredMonitors([m(3)]));
    expect(result.current.monitors.map((x) => x.id)).toEqual([3]);
    act(() => result.current.setViewMode('stills'));
    expect(result.current.viewMode).toBe('stills');
    act(() => result.current.stage.setScale('640px'));
    expect(result.current.stage.style).toMatchObject({ maxWidth: '640px' });
  });

  it('takes the dwell time from ZM_WEB_REFRESH_CYCLE, and lets the operator override it', async () => {
    const { result } = renderHook(() => useCyclePage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.intervalS).toBe(30));
    expect(result.current.countdown).toBe(30);

    act(() => result.current.setInterval(5));
    expect(result.current.intervalS).toBe(5);
    expect(result.current.countdown).toBe(5);
  });

  it('falls back to the built-in dwell time when the config is missing', async () => {
    server.use(http.get('/api/v3/configs', () => configs([])));
    const { result } = renderHook(() => useCyclePage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.monitors).toHaveLength(2));
    expect(result.current.intervalS).toBe(CYCLE_DEFAULT_INTERVAL_S);
  });

  it('accepts an explicit rotation source (classic filter row)', async () => {
    const { result } = renderHook(() => useCyclePage({ monitors: [m(1)] }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.allMonitors).toHaveLength(3));
    expect(result.current.monitors.map((x) => x.id)).toEqual([1]);
  });
});

describe('useCyclePage — deleted monitors', () => {
  it('does not cycle a soft-deleted Capturing None monitor picked by Status Deleted', async () => {
    const gone = m(71, { capturing: 'None', deleted: true });
    const { result } = renderHook(() => useCyclePage({ monitors: [gone] }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.allMonitors).toHaveLength(3));
    expect(result.current.monitors).toEqual([]);
  });
});
