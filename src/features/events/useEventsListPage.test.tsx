import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { configListHandler } from '@/test/msw/handlers';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useEventPlaybackStore } from '@/stores/eventPlayback';
import { useEventsStripStore } from '@/stores/eventsStrip';
import {
  dateInputToStartTime,
  defaultStartTimeLowerBound,
  searchRule,
  startTimeToDateInput,
  useEventsListPage,
} from './useEventsListPage';

// The hook keeps every filter in the URL: `useSearch` reads it and
// `useNavigate` writes it. A tiny in-memory router stands in for both so
// a setter call re-renders the hook with the new search, like the real one.
let mockSearch: Record<string, unknown> = {};
/** The URL search as the mock router last rendered it. */
let urlSearch: Record<string, unknown> = {};
/** Every navigate call that left the list (it names a `to`). */
let navigatedTo: Array<{ to: string; params?: unknown; search?: unknown }> = [];
type SearchUpdater = Record<string, unknown> | ((prev: Record<string, unknown>) => Record<string, unknown>);
const SearchCtx = createContext<{
  search: Record<string, unknown>;
  set: (u: SearchUpdater) => void;
}>({ search: {}, set: () => {} });
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => useContext(SearchCtx).search,
  useNavigate: () => {
    const { set } = useContext(SearchCtx);
    return (opts: { to?: string; params?: unknown; search: SearchUpdater }) => {
      if (opts.to) navigatedTo.push(opts as { to: string });
      else set(opts.search);
    };
  },
}));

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
  navigatedTo = [];
  // The strip remembers its terms in localStorage; no test may inherit them.
  useEventsStripStore.getState().clear();
  localStorage.clear();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

function wrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
  });
  return ({ children }: { children: ReactNode }) => {
    const [search, setSearch] = useState(mockSearch);
    const set = (u: SearchUpdater) => setSearch((prev) => (typeof u === 'function' ? u(prev) : u));
    urlSearch = search;
    return (
      <SearchCtx.Provider value={{ search, set }}>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </SearchCtx.Provider>
    );
  };
}

function event(id: number, over: Record<string, unknown> = {}) {
  return {
    id, monitor_id: 1, name: `Event ${id}`, cause: 'Motion',
    start_date_time: '2026-06-03T12:00:00Z', end_date_time: '2026-06-03T12:00:30Z',
    width: 1920, height: 1080, length: 30, frames: 100, alarm_frames: 5,
    tot_score: 0, avg_score: 0, max_score: 0, archived: 0, videoed: 1,
    uploaded: 0, emailed: 0, messaged: 0, executed: 0, notes: null, state_id: 1,
    orientation: 'ROTATE_0', disk_space: 1_048_576, scheme: 'Medium', locked: 0,
    tags: [], storage_id: 1, ...over,
  };
}

// Values the dev box reports; individual tests override via `configs`.
const DEFAULT_CONFIGS: Record<string, string> = {
  ZM_WEB_EVENTS_PER_PAGE: '25',
  ZM_WEB_EVENT_SORT_FIELD: 'StartDateTime',
  ZM_WEB_EVENT_SORT_ORDER: 'asc',
  ZM_WEB_LIST_THUMBS: '1',
  ZM_WEB_LIST_THUMB_WIDTH: '48',
};

/** Query strings of every /events request, for asserting what hit the server. */
let eventRequests: URLSearchParams[] = [];

function stub(
  events = [event(1), event(2, { cause: 'Continuous', notes: 'parcel' })],
  configs: Record<string, string> = {},
) {
  eventRequests = [];
  const cfg = { ...DEFAULT_CONFIGS, ...configs };
  server.use(
    http.get('/api/v3/events', ({ request }) => {
      eventRequests.push(new URL(request.url).searchParams);
      return HttpResponse.json({
        items: events, total: events.length, per_page: 20, current_page: 1, last_page: 3,
      });
    }),
    configListHandler(cfg),
    http.get('/api/v3/monitors', () =>
      HttpResponse.json({
        items: [{ id: 1, name: 'Front Door' }], total: 1, per_page: 100, current_page: 1, last_page: 1,
      }),
    ),
    http.get('/api/v3/tags', () =>
      HttpResponse.json({ items: [], total: 0, per_page: 200, current_page: 1, last_page: 1 }),
    ),
    http.get('/api/v3/groups', () =>
      HttpResponse.json({
        items: [{ id: 3, name: 'Front Yard' }], total: 1, per_page: 200, current_page: 1, last_page: 1,
      }),
    ),
    http.get('/api/v3/groups-monitors', () =>
      HttpResponse.json({
        items: [{ id: 1, group_id: 3, monitor_id: 1 }, { id: 2, group_id: 3, monitor_id: 2 }],
        total: 2, per_page: 1000, current_page: 1, last_page: 1,
      }),
    ),
    http.get('/api/v3/storage', () =>
      HttpResponse.json({
        items: [{ id: 1, name: 'Default', path: '/var/cache/zoneminder/events', type: 'local', enabled: 1 }],
        total: 1, per_page: 100, current_page: 1, last_page: 1,
      }),
    ),
  );
}

describe('defaultStartTimeLowerBound / dateInputToStartTime', () => {
  it('returns now-1h as a seconds-precision ISO string', () => {
    const now = new Date('2026-06-03T12:34:56.789Z');
    expect(defaultStartTimeLowerBound(now)).toBe('2026-06-03T11:34:56Z');
  });

  it('reads date and datetime-local inputs as local wall-clock time', () => {
    expect(dateInputToStartTime('')).toBe('');
    const localMidnight = new Date('2026-06-03T00:00').toISOString().replace(/\.\d{3}Z$/, 'Z');
    expect(dateInputToStartTime('2026-06-03')).toBe(localMidnight);
    const localAfternoon = new Date('2026-06-03T14:30').toISOString().replace(/\.\d{3}Z$/, 'Z');
    expect(dateInputToStartTime('2026-06-03T14:30')).toBe(localAfternoon);
    expect(dateInputToStartTime('not a date')).toBe('');
  });

  it('passes timestamps that already carry a zone through unchanged', () => {
    expect(dateInputToStartTime('2026-06-03T05:00:00Z')).toBe('2026-06-03T05:00:00Z');
    expect(dateInputToStartTime('2026-06-03T05:00:00+10:00')).toBe('2026-06-03T05:00:00+10:00');
  });

  it('round-trips through the datetime-local input value', () => {
    const iso = dateInputToStartTime('2026-06-03T14:30');
    expect(startTimeToDateInput(iso)).toBe('2026-06-03T14:30');
    expect(startTimeToDateInput('')).toBe('');
  });
});

describe('useEventsListPage', () => {
  it('loads events, builds the monitor lookup and causes, and shows the last-hour hint', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(result.current.total).toBe(2);
    expect(result.current.totalPages).toBe(3);
    expect(result.current.monitorLookup).toEqual({ 1: 'Front Door' });
    expect(result.current.causes).toEqual(['Continuous', 'Motion']);
    expect(result.current.totals.duration).toBe(60);
    expect(result.current.showDefaultHourHint).toBe(true);
  });

  it('sends the search and notes boxes to the server as query params', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(eventRequests[0].has('q')).toBe(false);

    act(() => result.current.setSearchQuery('continuous'));
    // Free text is committed to the URL after a short pause, then refetched
    // as zm-api's `q` (every column, legacy's table search), not a Name match.
    await waitFor(() => expect(eventRequests.at(-1)!.get('q')).toBe('continuous'));
    expect(eventRequests.at(-1)!.has('name')).toBe(false);
    // Narrowing further keeps the seeded hour (legacy keeps its prefilled term too).
    expect(result.current.showDefaultHourHint).toBe(true);
    // Nothing is dropped locally: the page is whatever the server answered.
    expect(result.current.events).toHaveLength(2);

    act(() => result.current.setSearchQuery(''));
    await waitFor(() => expect(eventRequests.at(-1)!.has('q')).toBe(false));
    // One event type is a plain `notes` substring on /events.
    act(() => result.current.setNotesFilter(['Motion']));
    await waitFor(() => expect(eventRequests.at(-1)!.get('notes')).toBe('Motion'));
    expect(eventRequests.at(-1)!.has('q')).toBe(false);
  });

  it('ORs several event types through /filters/preview, as legacy does', async () => {
    stub();
    let body: unknown = null;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({
        items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1,
      });
    }));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));

    act(() => result.current.setNotesFilter(['detected', 'aplr']));
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    expect(result.current.notesFilter).toEqual(['detected', 'aplr']);
    const rules = (body as { where: { match: string; rules: unknown[] } }).where.rules;
    expect((body as { where: { match: string } }).where.match).toBe('all');
    expect(rules).toContainEqual({
      match: 'any',
      rules: [
        { field: 'notes', op: 'like', value: '%detected%' },
        { field: 'notes', op: 'like', value: '%aplr%' },
      ],
    });
    // No monitor is picked, so the preview carries no monitor rule — only
    // the seeded last hour and the notes group.
    expect(rules.some((r) => (r as { field?: string }).field === 'monitor_id')).toBe(false);
  });

  it('sends the tag filter as tag_id', async () => {
    mockSearch = { tag: 4 };
    stub();
    renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(eventRequests).toHaveLength(1));
    expect(eventRequests[0].get('tag_id')).toBe('4');
  });

  it('sends the storage filter as storage_id', async () => {
    mockSearch = { storage: 2 };
    stub();
    renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(eventRequests).toHaveLength(1));
    expect(eventRequests[0].get('storage_id')).toBe('2');
    // A named filter means no seeded last hour.
    expect(eventRequests[0].get('start_time')).toBeNull();
  });

  it('pushes the storage filter into the group preview AST', async () => {
    mockSearch = { group: 3, storage: 2 };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1,
        });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    expect((previewBody as unknown as { where: { rules: unknown[] } }).where.rules).toContainEqual(
      { field: 'storage_id', op: 'eq', value: 2 },
    );
  });

  it('runs a group filter through /filters/preview with the group\'s monitor ids', async () => {
    mockSearch = { group: 3 };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1,
        });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    expect(previewBody).toEqual({
      where: { match: 'all', rules: [{ field: 'monitor_id', op: 'in', value: [1, 2] }] },
      sort: { field: 'start_time', dir: 'asc' },
    });
    expect(eventRequests).toHaveLength(0);
  });

  it('pushes the substring filters into the group preview AST as LIKE rules', async () => {
    mockSearch = { group: 3, q: 'door', cause: 'Motion', notes: 'parcel' };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1,
        });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    expect((previewBody as unknown as { where: { rules: unknown[] } }).where.rules).toEqual([
      { field: 'monitor_id', op: 'in', value: [1, 2] },
      // The search box: any text column contains it (preview has no `q`).
      {
        match: 'any',
        rules: [
          { field: 'name', op: 'like', value: '%door%' },
          { field: 'cause', op: 'like', value: '%door%' },
          { field: 'notes', op: 'like', value: '%door%' },
          { field: 'monitor_name', op: 'like', value: '%door%' },
        ],
      },
      { field: 'cause', op: 'like', value: '%Motion%' },
      { field: 'notes', op: 'like', value: '%parcel%' },
    ]);
  });

  it('searches the id too when the search box holds a number', () => {
    expect(searchRule('42')).toEqual({
      match: 'any',
      rules: [
        { field: 'id', op: 'eq', value: 42 },
        { field: 'name', op: 'like', value: '%42%' },
        { field: 'cause', op: 'like', value: '%42%' },
        { field: 'notes', op: 'like', value: '%42%' },
        { field: 'monitor_name', op: 'like', value: '%42%' },
      ],
    });
  });

  it('resolves a tag to event ids on the group path, where the AST has no tag field', async () => {
    mockSearch = { group: 3, tag: 4 };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    const tagLookups: string[] = [];
    server.use(
      // The tagged side comes from /events itself (zm-api#136's tag_id).
      http.get('/api/v3/events', ({ request }) => {
        tagLookups.push(new URL(request.url).searchParams.get('tag_id') ?? '');
        return HttpResponse.json({ items: [event(9)], total: 1, per_page: 1000, current_page: 1, last_page: 1 });
      }),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1,
        });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    expect(tagLookups).toEqual(['4']);
    expect((previewBody as unknown as { where: { rules: unknown[] } }).where.rules).toContainEqual(
      { field: 'id', op: 'in', value: [9] },
    );
  });

  it('turns No Tag into "not among the tagged events" on the preview path', async () => {
    mockSearch = { monitor_id: [1, 2], tag: 'none' };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    const tagLookups: string[] = [];
    server.use(
      http.get('/api/v3/events', ({ request }) => {
        tagLookups.push(new URL(request.url).searchParams.get('tag_id') ?? '');
        return HttpResponse.json({ items: [event(4), event(5)], total: 2, per_page: 1000, current_page: 1, last_page: 1 });
      }),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    // It asks for the tagged events (`any`), the short side of the split.
    expect(tagLookups).toEqual(['any']);
    expect((previewBody as unknown as { where: { rules: unknown[] } }).where.rules).toContainEqual(
      { field: 'id', op: 'not_in', value: [4, 5] },
    );
  });

  it('sends several tags, No Tag and Any Tag straight to /events', async () => {
    mockSearch = { tag: [3, 5] };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(eventRequests.length).toBeGreaterThan(0));
    expect(eventRequests.at(-1)!.get('tag_id')).toBe('3,5');
    expect(result.current.tagFilter).toEqual([3, 5]);

    act(() => result.current.setTagFilter([3, 5, 'any']));
    // Any Tag on its own: legacy only honours a sentinel as the whole value.
    await waitFor(() => expect(eventRequests.at(-1)!.get('tag_id')).toBe('any'));
    expect(result.current.tagFilter).toEqual(['any']);

    act(() => result.current.setTagFilter(['any', 7]));
    await waitFor(() => expect(eventRequests.at(-1)!.get('tag_id')).toBe('7'));

    act(() => result.current.setTagFilter([7, 'none']));
    await waitFor(() => expect(eventRequests.at(-1)!.get('tag_id')).toBe('none'));
    expect(result.current.filterTerms).toContainEqual(
      expect.objectContaining({ attr: 'Tags', op: '=', val: '0' }),
    );
  });

  it('sums the footer over the whole result with totals=true', async () => {
    stub();
    server.use(
      http.get('/api/v3/events', ({ request }) => {
        eventRequests.push(new URL(request.url).searchParams);
        return HttpResponse.json({
          items: [event(1)], total: 900, per_page: 25, current_page: 1, last_page: 36,
          total_length_seconds: 7200.5, total_disk_space: 5_000_000_000,
        });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.totals.scope).toBe('all'));
    expect(eventRequests.at(-1)!.get('totals')).toBe('true');
    expect(result.current.totals).toEqual({ duration: 7200.5, disk: 5_000_000_000, scope: 'all' });
  });

  it('falls back to the page sums where the API has no totals', async () => {
    mockSearch = { monitor_id: [1, 2] };
    stub();
    server.use(
      http.post('/api/v3/filters/preview', () => HttpResponse.json({
        items: [event(1), event(2)], total: 2, per_page: 25, current_page: 1, last_page: 1,
      })),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(result.current.totals).toEqual({ duration: 60, disk: 2 * 1_048_576, scope: 'page' });
  });

  it('picks several groups and lists the union of their monitors', async () => {
    mockSearch = { group: [3, 4] };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(
      http.get('/api/v3/groups-monitors', () => HttpResponse.json({
        items: [
          { id: 1, group_id: 3, monitor_id: 1 }, { id: 2, group_id: 4, monitor_id: 2 },
          { id: 3, group_id: 4, monitor_id: 1 }, { id: 4, group_id: 5, monitor_id: 8 },
        ],
        total: 4, per_page: 1000, current_page: 1, last_page: 1,
      })),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    expect(result.current.groupFilter).toEqual([3, 4]);
    expect((previewBody as unknown as { where: { rules: unknown[] } }).where.rules).toContainEqual(
      { field: 'monitor_id', op: 'in', value: [1, 2] },
    );
    expect(result.current.filterTerms).toContainEqual(
      expect.objectContaining({ attr: 'Group', op: '=', val: '3,4' }),
    );
  });

  it('lists a term list from the filter editor through preview, Group and Tags rewritten', async () => {
    mockSearch = {
      terms: JSON.stringify([
        { obr: '0', attr: 'Group', op: '=', val: '3', cbr: '0' },
        { cnj: 'and', obr: '0', attr: 'Tags', op: '!=', val: '4', cbr: '0' },
        { cnj: 'and', obr: '0', attr: 'Cause', op: 'LIKE', val: 'Motion', cbr: '0' },
      ]),
    };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(
      http.get('/api/v3/events', ({ request }) => {
        eventRequests.push(new URL(request.url).searchParams);
        return HttpResponse.json({ items: [event(6)], total: 1, per_page: 1000, current_page: 1, last_page: 1 });
      }),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    expect(result.current.termsMode?.terms).toHaveLength(3);
    expect(result.current.showDefaultHourHint).toBe(false);
    // The only /events call is the tag lookup, not a list fetch.
    expect(eventRequests.map((p) => p.get('tag_id'))).toEqual(['4']);
    expect(previewBody).toMatchObject({
      where: {
        match: 'all',
        rules: [
          { field: 'monitor_id', op: 'in', value: [1, 2] },
          { field: 'id', op: 'not_in', value: [6] },
          { field: 'cause', op: 'like', value: '%Motion%' },
        ],
      },
      sort: { field: 'start_time', dir: 'asc' },
    });
    // Prev / Next cannot replay a term list, so event links carry nothing.
    expect(result.current.detailSearch).toEqual({});
    expect(JSON.parse(result.current.filterLinkSearch.terms ?? '[]')).toHaveLength(3);

    act(() => result.current.clearTerms());
    await waitFor(() => expect(result.current.termsMode).toBeNull());
  });

  it('opens a saved filter by id in the strip and links back to it', async () => {
    mockSearch = { filter_id: 12 };
    stub();
    server.use(
      http.get('/api/v3/filters/12', () => HttpResponse.json({
        id: 12, name: 'Night motion',
        query_json: JSON.stringify({ terms: [
          { attr: 'MonitorId', op: '=', val: '1' }, { cnj: 'and', attr: 'Archived', op: '=', val: '0' },
        ] }),
      })),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(result.current.termsMode).toMatchObject({ filterId: 12, filterName: 'Night motion', reasons: [], inStrip: true });
    expect(result.current.monitorFilter).toEqual([1]);
    expect(result.current.archivedFilter).toBe('unarchived');
    expect(result.current.filterLinkSearch).toEqual({ id: 12 });
    // One request, on the filter's terms and nothing else: no last hour.
    expect(eventRequests).toHaveLength(1);
    expect(eventRequests[0].get('monitor_id')).toBe('1');
    expect(eventRequests[0].get('archived')).toBe('false');
    expect(eventRequests[0].get('start_time')).toBeNull();
    // Prev / Next can walk this list.
    expect(result.current.detailSearch).toMatchObject({ monitor_id: 1, archived: false });

    // Paging stays on the filter; an edit makes the terms the strip's own.
    act(() => result.current.setPage(2));
    await waitFor(() => expect(urlSearch).toEqual({ filter_id: 12, page: 2 }));
    act(() => result.current.setArchivedFilter('archived'));
    await waitFor(() => expect(urlSearch).toEqual({ monitor_id: 1, archived: true }));
    expect(result.current.termsMode).toBeNull();
  });

  it('fills the strip from terms with the date read in ZM_TIMEZONE', async () => {
    mockSearch = { terms: JSON.stringify([
      { attr: 'StartDateTime', op: '>=', val: '2026-06-01 10:00:00' }, { cnj: 'and', attr: 'Cause', op: 'LIKE', val: 'Motion' },
    ]) };
    stub();
    server.use(http.get('/api/v3/system/locale', () => HttpResponse.json({
      timezone: 'Pacific/Kiritimati', utc_offset: '+14:00', utc_offset_seconds: 50400, date_format: '', datetime_format: '', time_format: '',
    })));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    // 10:00 on 1 June at UTC+14 is 20:00 UTC the day before; the box holds
    // that instant on the viewer's clock.
    expect(eventRequests.map((q) => q.get('start_time'))).toEqual(['2026-05-31T20:00:00Z']);
    expect(new Date(result.current.dateInputValue).toISOString()).toBe('2026-05-31T20:00:00.000Z');
    expect(result.current.causeFilter).toBe('Motion');
  });

  it('empties the strip and leaves the terms behind on Reset filters', async () => {
    mockSearch = { terms: JSON.stringify([{ attr: 'MonitorId', op: '=', val: '1' }]) };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.monitorFilter).toEqual([1]));
    act(() => result.current.resetFilters());
    await waitFor(() => expect(urlSearch.terms).toBeUndefined());
    expect(urlSearch.monitor_id).toBeUndefined();
    expect(result.current.monitorFilter).toEqual([]);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('reads every page for "All" and goes back to the last page size', async () => {
    mockSearch = { monitor_id: 1, page_size: 50 };
    stub();
    server.use(http.get('/api/v3/events', ({ request }) => {
      const q = new URL(request.url).searchParams;
      eventRequests.push(q);
      const page = Number(q.get('page'));
      return HttpResponse.json({ items: [event(page)], total: 3, per_page: 1000, current_page: page, last_page: 3 });
    }));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.paginated).toBe(true);
    eventRequests = [];

    act(() => result.current.togglePagination());
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([1, 2, 3]));
    expect(eventRequests.map((q) => [q.get('page'), q.get('page_size')])).toEqual([['1', '1000'], ['2', '1000'], ['3', '1000']]);
    expect(urlSearch.page_size).toBe(0);
    expect(result.current.paginated).toBe(false);
    expect(result.current.totalPages).toBe(1);
    expect(result.current.allTruncated).toBe(false);
    // The detail page walks one API page, so it gets the largest.
    expect(result.current.detailSearch.page_size).toBe(1000);

    act(() => result.current.togglePagination());
    await waitFor(() => expect(result.current.pageSize).toBe(50));
    expect(result.current.paginated).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('stops reading pages for "All" once paging is switched back on', async () => {
    mockSearch = { monitor_id: 1, page_size: 50 };
    stub();
    let release: () => void = () => {};
    server.use(http.get('/api/v3/events', async ({ request }) => {
      const q = new URL(request.url).searchParams;
      eventRequests.push(q);
      if (q.get('page_size') === '1000') await new Promise<void>((resolve) => { release = resolve; });
      return HttpResponse.json({ items: [event(1)], total: 9000, per_page: 1000, current_page: 1, last_page: 9 });
    }));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.togglePagination());
    await waitFor(() => expect(eventRequests.at(-1)?.get('page_size')).toBe('1000'));
    act(() => result.current.togglePagination());
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(eventRequests.filter((q) => q.get('page_size') === '1000')).toHaveLength(1);
  });

  it('stops "All" at ten pages and says so', async () => {
    mockSearch = { monitor_id: 1, page_size: 0 };
    stub();
    server.use(http.get('/api/v3/events', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'));
      return HttpResponse.json({ items: [event(page)], total: 40_000, per_page: 1000, current_page: page, last_page: 40 });
    }));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(10));
    expect(result.current.allTruncated).toBe(true);
  });

  it('lists a saved filter with a relative date, resolved when the list is fetched', async () => {
    mockSearch = { filter_id: 35 };
    stub();
    let previewBody: { where: { rules: Array<{ field: string; value: unknown }> } } | null = null;
    server.use(
      http.get('/api/v3/filters/35', () => HttpResponse.json({
        id: 35, name: 'Last week',
        query_json: JSON.stringify({ terms: [{ attr: 'StartDateTime', op: '>=', val: '-7 days' }] }),
      })),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as typeof previewBody;
        return HttpResponse.json({ items: [event(4)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
      }),
    );
    const before = Date.now();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([4]));
    expect(result.current.termsMode).toMatchObject({ filterId: 35, reasons: [] });
    // The saved text stays relative; only the request carries a time.
    expect(result.current.termsMode?.terms[0].val).toBe('-7 days');
    const rule = previewBody!.where.rules[0];
    expect(rule.field).toBe('start_time');
    expect(String(rule.value)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    // The real instant: seven calendar days back on the filter zone's
    // calendar (no ZM_TIMEZONE here, so the viewer's), not a wall clock.
    const weekAgo = new Date(before);
    weekAgo.setDate(weekAgo.getDate() - 7);
    expect(Math.abs(Date.parse(String(rule.value)) - weekAgo.getTime())).toBeLessThan(60_000);
  });

  it('says why a term list cannot be listed instead of guessing', async () => {
    mockSearch = { terms: JSON.stringify([{ attr: 'Name', op: '=~', val: '^a' }]) };
    stub();
    let previewCalls = 0;
    server.use(http.post('/api/v3/filters/preview', () => {
      previewCalls += 1;
      return HttpResponse.json({ items: [], total: 0, per_page: 25, current_page: 1, last_page: 1 });
    }));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.termsMode?.reasons.length).toBeGreaterThan(0));
    expect(previewCalls).toBe(0);
  });

  it('carries the filters, with the seeded hour made explicit, to the timeline', async () => {
    mockSearch = { monitor_id: 1, page: 3, page_size: 50 };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.timelineSearch).toEqual({ monitor_id: 1 });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('puts the seeded last hour on the timeline link of a plain landing', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.timelineSearch.start).toBe(result.current.dateInputValue);
    expect(result.current.timelineSearch.start).not.toBe('');
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('exposes the active filters as ZoneMinder terms for the Filter button', async () => {
    mockSearch = { monitor_id: 7, archived: true };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.filterTerms).toEqual([
      { obr: '0', attr: 'MonitorId', op: '=', val: '7', cbr: '0' },
      { cnj: 'and', obr: '0', attr: 'Archived', op: '=', val: '1', cbr: '0' },
    ]);
    expect(JSON.parse(result.current.filterLinkSearch.terms ?? '')).toHaveLength(2);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('seeds monitor and cause filters from the route search params', async () => {
    mockSearch = { monitor_id: 7, cause: 'Alarm' };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.monitorFilter).toEqual([7]);
    expect(result.current.causeFilter).toBe('Alarm');
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('sends the cause box to the server and suggests the page\'s causes', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));

    act(() => result.current.setCauseFilter('Continuous'));
    await waitFor(() => expect(eventRequests.at(-1)!.get('cause')).toBe('Continuous'));
    // The datalist stays a suggestion list of what came back, nothing more.
    expect(result.current.causes).toEqual(['Continuous', 'Motion']);
  });

  it('widens the sort enum to the columns zm-api#20 added', async () => {
    mockSearch = { sort: 'cause', dir: 'desc' };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(eventRequests).toHaveLength(1));
    expect(eventRequests[0].get('sort')).toBe('cause');
    expect(eventRequests[0].get('direction')).toBe('desc');

    act(() => result.current.toggleSort('frames'));
    await waitFor(() => expect(eventRequests.at(-1)!.get('sort')).toBe('frames'));
  });

  it('honours ?archived=true from the URL as a server-side filter, without the last-hour bound', async () => {
    mockSearch = { archived: true };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.archivedFilter).toBe('archived');
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(eventRequests[0].get('archived')).toBe('true');
    // Audit's "Browse archived events" means every archived event, not the
    // ones from the last hour (on the dev box that is zero of three).
    expect(eventRequests[0].has('start_time')).toBe(false);
    expect(result.current.dateFilter).toBe('');
    expect(result.current.showDefaultHourHint).toBe(false);
  });

  it('takes page size and default sort from the ZM_WEB_* config rows', async () => {
    stub(undefined, {
      ZM_WEB_EVENTS_PER_PAGE: '50',
      ZM_WEB_EVENT_SORT_FIELD: 'MaxScore',
      ZM_WEB_EVENT_SORT_ORDER: 'desc',
      ZM_WEB_LIST_THUMBS: '0',
    });
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.pageSize).toBe(50));
    await waitFor(() => expect(result.current.sortField).toBe('max_score'));
    expect(result.current.sortDir).toBe('desc');
    expect(result.current.showThumbs).toBe(false);
    await waitFor(() => {
      const last = eventRequests[eventRequests.length - 1];
      expect(last.get('page_size')).toBe('50');
      expect(last.get('sort')).toBe('max_score');
      expect(last.get('direction')).toBe('desc');
    });
  });

  it('toggles sort direction on the same header and resets on a new one', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.sortField).toBe('start_time'));

    act(() => result.current.toggleSort('start_time'));
    expect(result.current.sortDir).toBe('desc');
    act(() => result.current.toggleSort('id'));
    expect(result.current.sortField).toBe('id');
    expect(result.current.sortDir).toBe('asc');

    act(() => result.current.setPage(2));
    act(() => result.current.setPageSize(100));
    expect(result.current.pageSize).toBe(100);
    expect(result.current.page).toBe(1);
    expect(result.current.pageSizeOptions).toEqual([5, 10, 25, 50, 100, 200, 500, 1000, 0]);
  });

  it('clamps the page size to zm-api\'s 1000 ceiling', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.sortField).toBe('start_time'));

    act(() => result.current.setPageSize(5000));
    expect(result.current.pageSize).toBe(1000);
    expect(result.current.pageSizeOptions).toEqual([5, 10, 25, 50, 100, 200, 500, 1000, 0]);
  });

  it('publishes the monitor filter as the detail page\'s prev/next scope', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(useEventPlaybackStore.getState().navScope).toEqual({ monitorId: null }));
    act(() => result.current.setMonitorFilter([4]));
    expect(useEventPlaybackStore.getState().navScope).toEqual({ monitorId: 4 });
  });

  it('publishes this list\'s position, order and filters for the event links', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));

    // The seeded last hour counts: `detailSearch` carries the *resolved*
    // filters, so the detail page can re-fetch this exact page.
    expect(result.current.detailSearch).toMatchObject({
      page: 1, page_size: 25, sort: 'start_time', dir: 'asc',
    });
    expect(result.current.detailSearch.start).toBe(result.current.dateFilter);
    expect(result.current.detailSearch.monitor_id).toBeUndefined();

    act(() => result.current.setMonitorFilter([4]));
    act(() => result.current.setCauseFilter('Motion'));
    act(() => result.current.setArchivedFilter('archived'));
    await waitFor(() => expect(result.current.detailSearch).toMatchObject({
      monitor_id: 4, cause: 'Motion', archived: true,
    }));

    // Several monitors can only be listed through /filters/preview, which the
    // detail page cannot page — the monitor filter stays behind.
    act(() => result.current.setMonitorFilter([4, 7]));
    await waitFor(() => expect(result.current.detailSearch.monitor_id).toBeUndefined());
  });

  it('resets to page 1 when a filter changes and toggles selection', async () => {
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));

    act(() => result.current.setPage(3));
    expect(result.current.page).toBe(3);
    act(() => result.current.setArchivedFilter('archived'));
    expect(result.current.page).toBe(1);

    act(() => result.current.toggleSelected(1));
    expect(result.current.selectedIds.has(1)).toBe(true);
    act(() => result.current.toggleSelected(1));
    expect(result.current.selectedIds.size).toBe(0);

    act(() => result.current.clearDefaultDateFilter());
    expect(result.current.dateFilter).toBe('');
    expect(result.current.showDefaultHourHint).toBe(false);
  });
});

describe('useEventsListPage: one preview per load (waits for the server zone)', () => {
  const localeBody = (timezone: string) => ({
    timezone, utc_offset: '+14:00', utc_offset_seconds: 50400,
    date_format: '', datetime_format: '', time_format: '',
  });
  // An end date has no box on the strip, so these terms run as they are.
  const terms = JSON.stringify([{ attr: 'EndDateTime', op: '>=', val: '2026-06-01 10:00:00' }]);

  it('sends a term list once, with the date read in ZM_TIMEZONE, after the zone arrives', async () => {
    mockSearch = { terms };
    stub();
    const sent: unknown[] = [];
    let releaseLocale: () => void = () => {};
    const localeGate = new Promise<void>((resolve) => { releaseLocale = resolve; });
    server.use(
      http.get('/api/v3/system/locale', async () => {
        await localeGate;
        return HttpResponse.json(localeBody('Pacific/Kiritimati'));
      }),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        const body = (await request.json()) as { where: { rules: Array<{ value: unknown }> } };
        sent.push(body.where.rules[0].value);
        return HttpResponse.json({ items: [event(7)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    // The terms are read, but nothing goes out until the zone is known.
    await waitFor(() => expect(result.current.termsMode?.terms).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(sent).toEqual([]);
    expect(result.current.isLoading).toBe(true);
    releaseLocale();
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([7]));
    // 10:00 on 1 June at UTC+14 is 20:00 UTC the day before.
    expect(sent).toEqual(['2026-05-31T20:00:00Z']);
  });

  it('falls back to the viewer\'s zone, still once, when the zone cannot be read', async () => {
    mockSearch = { terms };
    stub();
    const sent: unknown[] = [];
    server.use(
      http.get('/api/v3/system/locale', () => HttpResponse.json({ error: 'not found' }, { status: 404 })),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        const body = (await request.json()) as { where: { rules: Array<{ value: unknown }> } };
        sent.push(body.where.rules[0].value);
        return HttpResponse.json({ items: [event(8)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([8]));
    const viewer = new Date(2026, 5, 1, 10, 0, 0).toISOString().replace('.000', '');
    expect(sent).toEqual([viewer]);
  });

  it('lists several monitors through one preview request', async () => {
    mockSearch = { monitor_id: [1, 2] };
    stub();
    let previews = 0;
    server.use(
      http.get('/api/v3/system/locale', () => HttpResponse.json(localeBody('Pacific/Kiritimati'))),
      http.post('/api/v3/filters/preview', () => {
        previews += 1;
        return HttpResponse.json({ items: [event(9)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
      }),
    );
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([9]));
    await new Promise((r) => setTimeout(r, 30));
    expect(previews).toBe(1);
  });
});


describe('useEventsListPage: the strip remembers its terms (legacy zmFilter_* cookies)', () => {
  it('restores the picked monitor on the next visit, with one list request', async () => {
    stub();
    const first = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(first.result.current.events).toHaveLength(2));
    act(() => first.result.current.setMonitorFilter([1]));
    await waitFor(() => expect(eventRequests.at(-1)?.get('monitor_id')).toBe('1'));
    first.unmount();

    // Back to a bare /events.
    mockSearch = {};
    eventRequests = [];
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.monitorFilter).toEqual([1]);
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    // The restored terms land in the URL, so links and back/forward carry them.
    await waitFor(() => expect(urlSearch.monitor_id).toBe(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(eventRequests).toHaveLength(1);
    expect(eventRequests[0].get('monitor_id')).toBe('1');
    // Legacy keeps its last-hour default when no start was remembered.
    expect(eventRequests[0].get('start_time')).not.toBeNull();
    expect(result.current.showDefaultHourHint).toBe(true);
  });

  it('restores every strip term but not Cause or the search box', async () => {
    useEventsStripStore.getState().save({
      group: 3, start: '2026-12-01T08:00', notes: 'Motion', tag: 4, archived: true,
    });
    mockSearch = {};
    stub();
    let previews = 0;
    server.use(http.post('/api/v3/filters/preview', () => {
      previews += 1;
      return HttpResponse.json({ items: [event(5)], total: 1, per_page: 25, current_page: 1, last_page: 1 });
    }));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.groupFilter).toEqual([3]);
    expect(result.current.notesFilter).toEqual(['Motion']);
    expect(result.current.tagFilter).toEqual([4]);
    expect(result.current.archivedFilter).toBe('archived');
    expect(result.current.dateInputValue).toBe('2026-12-01T08:00');
    expect(result.current.showDefaultHourHint).toBe(false);
    await waitFor(() => expect(result.current.events.map((e) => e.id)).toEqual([5]));
    await new Promise((r) => setTimeout(r, 30));
    expect(previews).toBe(1);
    act(() => result.current.setCauseFilter('Alarm'));
    await waitFor(() => expect(urlSearch.cause).toBe('Alarm'));
    expect(useEventsStripStore.getState().terms).not.toHaveProperty('cause');
  });

  it('lets a URL with any term win, without overwriting what is remembered', async () => {
    useEventsStripStore.getState().save({ monitor_id: 2, archived: true });
    mockSearch = { monitor_id: 4 };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(result.current.monitorFilter).toEqual([4]);
    expect(result.current.archivedFilter).toBe('all');
    expect(urlSearch).toEqual({ monitor_id: 4 });
    expect(eventRequests.map((q) => q.get('monitor_id'))).toEqual(['4']);
    expect(useEventsStripStore.getState().terms).toEqual({ monitor_id: 2, archived: true });
  });

  it('does not restore under a term list or a saved filter', async () => {
    useEventsStripStore.getState().save({ monitor_id: 2 });
    mockSearch = { filter_id: 12 };
    stub();
    server.use(http.get('/api/v3/filters/12', () => HttpResponse.json({ error: 'gone' }, { status: 404 })));
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    expect(result.current.monitorFilter).toEqual([]);
    expect(urlSearch).toEqual({ filter_id: 12 });
  });

  it('remembers the whole strip after an edit on a deep-linked page, as legacy does', async () => {
    mockSearch = { monitor_id: 4 };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => result.current.setArchivedFilter('unarchived'));
    expect(useEventsStripStore.getState().terms).toEqual({ monitor_id: 4, archived: false });
  });

  it('keeps a term the operator cleared after a restore cleared', async () => {
    useEventsStripStore.getState().save({ monitor_id: 1 });
    mockSearch = {};
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(urlSearch.monitor_id).toBe(1));
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => result.current.setMonitorFilter([]));
    await waitFor(() => expect(urlSearch.monitor_id).toBeUndefined());
    expect(result.current.monitorFilter).toEqual([]);
    expect(useEventsStripStore.getState().terms).toEqual({});
  });

  it('Reset filters forgets the remembered terms too', async () => {
    useEventsStripStore.getState().save({ monitor_id: 1, notes: 'Motion' });
    mockSearch = {};
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => result.current.resetFilters());
    expect(useEventsStripStore.getState().terms).toEqual({});
    await waitFor(() => expect(urlSearch).toEqual({}));
    expect(result.current.monitorFilter).toEqual([]);
  });
});

describe('useEventsListPage: openEvent', () => {
  it('opens the event with the list context, for a row double-click', async () => {
    mockSearch = { monitor_id: 1, sort: 'id', dir: 'desc' };
    stub();
    const { result } = renderHook(() => useEventsListPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => result.current.openEvent(2));
    expect(navigatedTo).toEqual([{
      to: '/events/$eventId', params: { eventId: '2' }, search: result.current.detailSearch,
    }]);
    expect(navigatedTo[0].search).toMatchObject({ monitor_id: 1, sort: 'id', dir: 'desc' });
  });
});
