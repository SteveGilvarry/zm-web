/**
 * Montage Review's button row against legacy (`montagereview.js`): the
 * Events link, All Events from live, presets that keep the playhead, In / Out
 * centred on it, and the legacy URL values the router hands over as numbers.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useEventsStripStore } from '@/stores/eventsStrip';
import { useMontageStore, useReviewRangeStore } from '@/stores/montage';
import { DEFAULT_REVIEW_FILTERS } from './useReviewEvents';

let mockSearch: Record<string, unknown> = {};
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mockSearch,
  useNavigate: () => vi.fn(),
}));

const { useMontageReviewPage, zoomRange, toLocalInputValue } = await import('./useMontageReviewPage');

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  mockSearch = {};
});
beforeEach(() => {
  useReviewRangeStore.setState({ range: null });
  useEventsStripStore.setState({ terms: {} });
  useMontageStore.setState({ reviewFilters: DEFAULT_REVIEW_FILTERS, reviewSpeed: 1, reviewFit: true });
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
  });
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

const monitors = [
  { id: 1, name: 'Front', capturing: 'Always' },
  { id: 4, name: 'Back', capturing: 'Always' },
];

function stubMonitors() {
  server.use(
    http.get('/api/v3/monitors', () =>
      HttpResponse.json({ items: monitors, total: 2, per_page: 100, current_page: 1, last_page: 1 }),
    ),
  );
}

const page = (items: unknown[]) => ({ items, total: items.length, per_page: 1, current_page: 1, last_page: 1 });

describe('Events link (legacy click_events, #8248)', () => {
  it('lists the reviewed window on the monitors on screen', async () => {
    stubMonitors();
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.selectedMonitors).toHaveLength(2));
    const start = new Date(2026, 7, 21, 10, 0, 0);
    const end = new Date(2026, 7, 21, 11, 30, 15);
    act(() => result.current.setCustomRange(start, end));

    expect(result.current.eventsSearch).toEqual({
      monitor_id: [1, 4],
      start: toLocalInputValue(start),
      end: toLocalInputValue(end),
    });
    // The list's date boxes hold the viewer's wall clock: no zone stamp.
    expect(result.current.eventsSearch?.start).toBe('2026-08-21T10:00:00');
    expect(result.current.eventsSearch?.end).toBe('2026-08-21T11:30:15');

    act(() => result.current.toggleMonitor(4));
    expect(result.current.eventsSearch?.monitor_id).toBe(1);
  });

  it('is not offered while live or with nothing on screen, as legacy hides the button', async () => {
    stubMonitors();
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.selectedMonitors).toHaveLength(2));
    act(() => result.current.setPreset('live'));
    expect(result.current.eventsSearch).toBeNull();
    act(() => result.current.setPreset('1h'));
    act(() => { result.current.toggleMonitor(1); result.current.toggleMonitor(4); });
    expect(result.current.eventsSearch).toBeNull();
  });
});

describe('All Events', () => {
  it('leaves live for history and frames every recorded event, not the last 30 days', async () => {
    stubMonitors();
    server.use(
      http.get('/api/v3/events', ({ request }) => {
        const dir = new URL(request.url).searchParams.get('direction');
        return HttpResponse.json(page([
          dir === 'asc'
            ? { id: 1, monitor_id: 1, start_date_time: '2026-05-20T11:17:46Z', end_date_time: '2026-05-20T11:20:00Z' }
            : { id: 2, monitor_id: 1, start_date_time: '2026-08-21T12:00:00Z', end_date_time: '2026-08-21T12:30:00Z' },
        ]));
      }),
    );
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.selectedMonitors).toHaveLength(2));
    act(() => result.current.setPreset('live'));
    expect(result.current.isLive).toBe(true);

    act(() => result.current.setPreset('all'));
    // Which window that is takes a request: until then nothing else shows.
    expect(result.current.isFittingEvents).toBe(true);
    expect(result.current.isLive).toBe(true);
    await waitFor(() => expect(result.current.isFittingEvents).toBe(false));
    expect(result.current.isLive).toBe(false);
    await waitFor(() =>
      expect(result.current.clock.rangeStart.getTime()).toBeLessThanOrEqual(Date.parse('2026-05-20T11:17:46Z')));
    expect(result.current.clock.rangeEnd.getTime()).toBeGreaterThanOrEqual(Date.parse('2026-08-21T12:30:00Z'));
    expect(result.current.preset).toBe('all');
  });

  it('starts moving again when it leaves live on an autoplay page', async () => {
    stubMonitors();
    server.use(http.get('/api/v3/events', () => HttpResponse.json(page([]))));
    const { result } = renderHook(() => useMontageReviewPage({ autoplay: true }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.selectedMonitors).toHaveLength(2));
    act(() => result.current.setPreset('live'));
    expect(result.current.clock.isPlaying).toBe(false);
    act(() => result.current.setPreset('all'));
    await waitFor(() => expect(result.current.isFittingEvents).toBe(false));
    expect(result.current.clock.isPlaying).toBe(true);
    // No event anywhere: the last 30 days.
    expect(result.current.preset).toBe('all');
    const { rangeStart, rangeEnd } = result.current.clock;
    expect(rangeEnd.getTime() - rangeStart.getTime()).toBe(30 * 24 * 3600_000);
  });

  it('a window picked while it waits is not replaced by the late answer', async () => {
    stubMonitors();
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    server.use(http.get('/api/v3/events', async ({ request }) => {
      if (new URL(request.url).searchParams.get('page_size') === '1') await gate;
      return HttpResponse.json(page([
        { id: 1, monitor_id: 1, start_date_time: '2026-05-20T11:17:46Z', end_date_time: '2026-05-20T11:20:00Z' },
      ]));
    }));
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.selectedMonitors).toHaveLength(2));
    act(() => result.current.setPreset('all'));
    act(() => result.current.setPreset('8h'));
    expect(result.current.isFittingEvents).toBe(false);
    const start = result.current.clock.rangeStart.getTime();
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 50)); });
    expect(result.current.preset).toBe('8h');
    expect(result.current.clock.rangeStart.getTime()).toBe(start);
  });
});

describe('range presets and In / Out (legacy clicknav, click_zoomin)', () => {
  it('a preset keeps the playhead when it falls inside the new window', () => {
    stubMonitors();
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    const playhead = new Date(Date.now() - 30 * 60_000);
    act(() => result.current.clock.setCurrentTime(playhead));
    act(() => result.current.setPreset('8h'));
    expect(result.current.clock.currentTime).toEqual(playhead);
  });

  it('a preset that leaves the playhead behind starts it at the window start', () => {
    stubMonitors();
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    act(() => result.current.setPreset('24h'));
    const early = new Date(Date.now() - 20 * 3600_000);
    act(() => result.current.clock.setCurrentTime(early));
    act(() => result.current.setPreset('1h'));
    expect(result.current.clock.currentTime).toEqual(result.current.clock.rangeStart);
  });

  it('In centres the halved window on the playhead, whatever side of the middle it sits', () => {
    const start = new Date('2026-08-21T00:00:00Z');
    const end = new Date('2026-08-21T08:00:00Z');
    const at = new Date('2026-08-21T01:00:00Z');
    expect(zoomRange(start, end, 0.5, at)).toEqual({
      start: new Date('2026-08-20T23:00:00Z'), end: new Date('2026-08-21T03:00:00Z'),
    });
  });

  it('In and Out never reach past now', () => {
    const now = new Date('2026-08-21T02:00:00Z');
    const start = new Date('2026-08-20T18:00:00Z');
    const end = now;
    const at = new Date('2026-08-21T01:00:00Z');
    // 8 h halved to 4 h around 01:00 would end at 03:00; legacy clamps to now.
    expect(zoomRange(start, end, 0.5, at, now)).toEqual({
      start: new Date('2026-08-20T23:00:00Z'), end: now,
    });
  });
});

describe('legacy URL values the router parses as numbers', () => {
  it('restores speed, fit, scale and live from ?speed=2&fit=0&scale=0.5&live=0', async () => {
    mockSearch = { min_time: '2026-08-21 01:30:00', max_time: '2026-08-21 01:45:00', speed: 2, fit: 0, scale: 0.5, live: 0 };
    stubMonitors();
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.clock.speed).toBe(2));
    expect(result.current.fit).toBe(false);
    expect(result.current.scale).toBe(0.5);
    expect(result.current.isLive).toBe(false);
    expect(result.current.preset).toBe('custom');
  });

  it('?fit=0 holds for that visit; the Fit button is what is remembered', () => {
    mockSearch = { fit: 0 };
    stubMonitors();
    const first = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    expect(first.result.current.fit).toBe(false);
    first.unmount();

    mockSearch = {};
    const second = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    expect(second.result.current.fit).toBe(true);
    act(() => second.result.current.setFit(false));
    second.unmount();
    const third = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    expect(third.result.current.fit).toBe(false);
  });

  it('opens live from a numeric ?live=1', () => {
    mockSearch = { live: 1 };
    stubMonitors();
    const { result } = renderHook(() => useMontageReviewPage(), { wrapper: makeWrapper() });
    expect(result.current.isLive).toBe(true);
  });
});
