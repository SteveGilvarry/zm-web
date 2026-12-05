/**
 * The `useReviewEvents` branches the first suite doesn't reach: the page cap,
 * the hook's query gating, and events with a missing (rather than
 * unparsable) `start_date_time`.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import type { ZmEvent } from '@/types';
import {
  eventEndMs,
  fetchReviewEvents,
  findEventAt,
  useReviewEvents,
  REVIEW_MAX_PAGES,
  REVIEW_PAGE_SIZE,
  DEFAULT_REVIEW_FILTERS,
  REVIEW_ANY_TAG,
  REVIEW_NO_TAG,
  reviewTagQueries,
} from './useReviewEvents';

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => server.resetHandlers());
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

const ev = (id: number, start: string | null, end: string | null = null): ZmEvent =>
  ({ id, monitor_id: 1, name: `Event-${id}`, start_date_time: start, end_date_time: end } as unknown as ZmEvent);

const RANGE_START = new Date('2026-08-21T00:00:00Z');
const RANGE_END = new Date('2026-08-21T12:00:00Z');

describe('fetchReviewEvents — bounds', () => {
  it('stops at REVIEW_MAX_PAGES even when the server keeps claiming more', async () => {
    let hits = 0;
    server.use(
      http.get('/api/v3/events', ({ request }) => {
        hits += 1;
        const page = Number(new URL(request.url).searchParams.get('page'));
        return HttpResponse.json({
          items: [ev(page, `2026-08-21T00:00:0${page % 10}Z`)],
          total: 100_000, per_page: REVIEW_PAGE_SIZE, current_page: page, last_page: 9_999,
        });
      }),
    );
    const events = await fetchReviewEvents(1, RANGE_START.toISOString(), RANGE_END.toISOString());
    expect(hits).toBe(REVIEW_MAX_PAGES);
    expect(events).toHaveLength(REVIEW_MAX_PAGES);
  });

  it('stops early on an empty page even if last_page says otherwise', async () => {
    let hits = 0;
    server.use(
      http.get('/api/v3/events', () => {
        hits += 1;
        return HttpResponse.json({
          items: [], total: 0, per_page: REVIEW_PAGE_SIZE, current_page: 1, last_page: 5,
        });
      }),
    );
    expect(await fetchReviewEvents(1, 'a', 'b')).toEqual([]);
    expect(hits).toBe(1);
  });

  it('looks back a day with start_time and sends no end_time (legacy FilterTerm::MAX_EVENT_DAYS)', async () => {
    let seen: URLSearchParams | null = null;
    server.use(
      http.get('/api/v3/events', ({ request }) => {
        seen = new URL(request.url).searchParams;
        return HttpResponse.json({ items: [], total: 0, per_page: 500, current_page: 1, last_page: 1 });
      }),
    );
    await fetchReviewEvents(7, RANGE_START.toISOString(), RANGE_END.toISOString());
    expect(seen!.get('monitor_id')).toBe('7');
    expect(seen!.get('start_time')).toBe('2026-08-20T00:00:00.000Z');
    // zm-api's end_time is `EndDateTime <= end`, which drops the event still
    // recording and any event running past the window (zm-api#306).
    expect(seen!.has('end_time')).toBe(false);
  });

  it('keeps events that overlap the window: running into it, past its end, still recording', async () => {
    server.use(
      http.get('/api/v3/events', () => HttpResponse.json({
        items: [
          ev(1, '2026-08-20T20:00:00Z', '2026-08-20T23:59:00Z'), // ended before the window
          ev(2, '2026-08-20T23:55:00Z', '2026-08-21T00:10:00Z'), // runs into the window
          ev(3, '2026-08-21T06:00:00Z', '2026-08-21T06:05:00Z'), // inside
          ev(4, '2026-08-21T11:58:00Z', '2026-08-21T12:30:00Z'), // runs past the end
          ev(5, '2026-08-21T11:59:00Z', null), // still recording
          ev(6, '2026-08-21T12:01:00Z', '2026-08-21T12:02:00Z'), // after the window
        ],
        total: 6, per_page: 500, current_page: 1, last_page: 1,
      })),
    );
    const events = await fetchReviewEvents(1, RANGE_START.toISOString(), RANGE_END.toISOString());
    expect(events.map((e) => e.id)).toEqual([2, 3, 4, 5]);
  });

  it('stops paging once a page reaches past the window end', async () => {
    let hits = 0;
    server.use(
      http.get('/api/v3/events', () => {
        hits += 1;
        return HttpResponse.json({
          items: [ev(9, '2026-08-21T13:00:00Z', '2026-08-21T13:05:00Z')],
          total: 5000, per_page: 500, current_page: 1, last_page: 10,
        });
      }),
    );
    expect(await fetchReviewEvents(1, RANGE_START.toISOString(), RANGE_END.toISOString())).toEqual([]);
    expect(hits).toBe(1);
  });
});

describe('useReviewEvents — query gating', () => {
  it('returns the monitor\'s events once loaded', async () => {
    server.use(
      http.get('/api/v3/events', () => HttpResponse.json({
        items: [ev(1, '2026-08-21T02:00:00Z', '2026-08-21T02:05:00Z')],
        total: 1, per_page: 500, current_page: 1, last_page: 1,
      })),
    );
    const { result } = renderHook(
      () => useReviewEvents(1, RANGE_START, RANGE_END),
      { wrapper: makeWrapper() },
    );
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    expect(result.current.isLoading).toBe(false);
  });

  it('never queries for NaN monitor ids', () => {
    // No handler registered — a request would blow up `onUnhandledFrame: 'error'`.
    const { result } = renderHook(
      () => useReviewEvents(Number.NaN, RANGE_START, RANGE_END),
      { wrapper: makeWrapper() },
    );
    expect(result.current.events).toEqual([]);
  });

  it('never queries while signed out', () => {
    useAuthStore.setState({ isAuthenticated: false });
    try {
      const { result } = renderHook(
        () => useReviewEvents(1, RANGE_START, RANGE_END),
        { wrapper: makeWrapper() },
      );
      expect(result.current.events).toEqual([]);
    } finally {
      useAuthStore.setState({ isAuthenticated: true });
    }
  });

  it('reports an empty list when the backend 500s', async () => {
    server.use(
      http.get('/api/v3/events', () =>
        HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'boom' }, { status: 500 }),
      ),
    );
    const { result } = renderHook(
      () => useReviewEvents(1, RANGE_START, RANGE_END),
      { wrapper: makeWrapper() },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.events).toEqual([]);
  });

  it('reports an empty list when the network is unreachable', async () => {
    server.use(http.get('/api/v3/events', () => HttpResponse.error()));
    const { result } = renderHook(
      () => useReviewEvents(1, RANGE_START, RANGE_END),
      { wrapper: makeWrapper() },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.events).toEqual([]);
  });
});

describe('eventEndMs / findEventAt — missing timestamps', () => {
  const now = Date.parse('2026-08-21T10:00:00Z');

  it('an event with no start time has no end', () => {
    expect(eventEndMs(ev(1, null), now)).toBeNull();
    expect(eventEndMs(ev(1, ''), now)).toBeNull();
  });

  it('findEventAt skips rows with no start time', () => {
    const events = [ev(1, null), ev(2, ''), ev(3, '2026-08-21T09:00:00Z', '2026-08-21T09:30:00Z')];
    expect(findEventAt(events, new Date('2026-08-21T09:10:00Z'), now)?.id).toBe(3);
    expect(findEventAt([ev(1, null), ev(2, '')], new Date('2026-08-21T09:10:00Z'), now)).toBeNull();
  });

  it('an unparsable end time falls back to the start', () => {
    expect(eventEndMs(ev(1, '2026-08-21T09:00:00Z', 'not-a-date'), now))
      .toBe(Date.parse('2026-08-21T09:00:00Z'));
  });

  it('an end time before the start never rewinds past it', () => {
    expect(eventEndMs(ev(1, '2026-08-21T09:00:00Z', '2026-08-21T08:00:00Z'), now))
      .toBe(Date.parse('2026-08-21T09:00:00Z'));
  });

  it('an open event that began in the future ends at its own start, not before', () => {
    expect(eventEndMs(ev(1, '2026-08-21T11:00:00Z'), now))
      .toBe(Date.parse('2026-08-21T11:00:00Z'));
  });

  it('defaults `nowMs` to the real clock', () => {
    vi.setSystemTime(new Date('2026-08-21T10:00:00Z'));
    try {
      expect(eventEndMs(ev(1, '2026-08-21T09:00:00Z'))).toBe(now);
      expect(findEventAt([ev(1, '2026-08-21T09:00:00Z')], new Date('2026-08-21T09:30:00Z'))?.id).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});


describe('fetchReviewEvents — Archived / Tags / Notes filters', () => {
  /** Query strings of every /events request the call made. */
  function capture(): URLSearchParams[] {
    const seen: URLSearchParams[] = [];
    server.use(http.get('/api/v3/events', ({ request }) => {
      seen.push(new URL(request.url).searchParams);
      return HttpResponse.json({ items: [], total: 0, per_page: REVIEW_PAGE_SIZE, current_page: 1, last_page: 1 });
    }));
    return seen;
  }

  it('sends nothing extra by default', async () => {
    const seen = capture();
    await fetchReviewEvents(1, RANGE_START.toISOString(), RANGE_END.toISOString());
    expect(seen[0].has('archived')).toBe(false);
    expect(seen[0].has('tag_id')).toBe(false);
    expect(seen[0].has('notes')).toBe(false);
  });

  it('maps the three controls onto the backend params', async () => {
    const seen = capture();
    await fetchReviewEvents(1, RANGE_START.toISOString(), RANGE_END.toISOString(), {
      archived: 'archived', tagIds: [4, 9], notes: ['  person  '],
    });
    expect(seen[0].get('archived')).toBe('true');
    expect(seen[0].get('tag_id')).toBe('4,9');
    expect(seen[0].get('tag_op')).toBe('in');
    expect(seen[0].get('notes')).toBe('person');

    await fetchReviewEvents(1, RANGE_START.toISOString(), RANGE_END.toISOString(), {
      ...DEFAULT_REVIEW_FILTERS, archived: 'unarchived',
    });
    expect(seen[1].get('archived')).toBe('false');
  });

  it('caches per filter — changing one refetches', async () => {
    const seen = capture();
    const wrapper = makeWrapper();
    const { rerender } = renderHook(
      ({ notes }: { notes: string[] }) =>
        useReviewEvents(1, RANGE_START, RANGE_END, { ...DEFAULT_REVIEW_FILTERS, notes }),
      { wrapper, initialProps: { notes: [] as string[] } },
    );
    await waitFor(() => expect(seen.length).toBe(1));
    rerender({ notes: ['Motion'] });
    await waitFor(() => expect(seen.length).toBe(2));
    expect(seen[1].get('notes')).toBe('Motion');
  });
});

describe('reviewTagQueries — legacy No Tag / Any Tag onto tag_id', () => {
  it('maps the selection onto what zm-api accepts', () => {
    expect(reviewTagQueries([])).toEqual([null]);
    expect(reviewTagQueries([3, 7])).toEqual(['3,7']);
    expect(reviewTagQueries([REVIEW_NO_TAG])).toEqual(['none']);
    expect(reviewTagQueries([REVIEW_ANY_TAG])).toEqual(['any']);
    // Any Tag already covers every listed tag.
    expect(reviewTagQueries([REVIEW_ANY_TAG, 3])).toEqual(['any']);
    // Tagged or untagged is everything.
    expect(reviewTagQueries([REVIEW_NO_TAG, REVIEW_ANY_TAG])).toEqual([null]);
    // Untagged or tag 3: zm-api takes no mix, so two requests.
    expect(reviewTagQueries([REVIEW_NO_TAG, 3])).toEqual(['none', '3']);
  });
});

describe('fetchReviewEvents — multi-select Notes and Tags as a union', () => {
  it('asks once per Notes pick and per tag query, and merges the answers in start order', async () => {
    const seen: URLSearchParams[] = [];
    server.use(http.get('/api/v3/events', ({ request }) => {
      const q = new URL(request.url).searchParams;
      seen.push(q);
      const items = q.get('notes') === 'Motion'
        ? [
          { id: 2, monitor_id: 1, start_date_time: '2026-08-21T02:00:00Z' },
          { id: 5, monitor_id: 1, start_date_time: '2026-08-21T05:00:00Z' },
        ]
        : [
          { id: 1, monitor_id: 1, start_date_time: '2026-08-21T01:00:00Z' },
          { id: 5, monitor_id: 1, start_date_time: '2026-08-21T05:00:00Z' },
        ];
      return HttpResponse.json({ items, total: items.length, per_page: REVIEW_PAGE_SIZE, current_page: 1, last_page: 1 });
    }));

    const events = await fetchReviewEvents(1, RANGE_START.toISOString(), RANGE_END.toISOString(), {
      archived: 'all', tagIds: [REVIEW_NO_TAG, 4], notes: ['Motion', 'person'],
    });

    expect(seen.map((q) => [q.get('notes'), q.get('tag_id'), q.get('tag_op')])).toEqual([
      ['Motion', 'none', 'in'],
      ['Motion', '4', 'in'],
      ['person', 'none', 'in'],
      ['person', '4', 'in'],
    ]);
    // Event 5 matched both notes: listed once.
    expect(events.map((e) => e.id)).toEqual([1, 2, 5]);
  });
});
