/**
 * Tests for the Events list (classic skin) — legacy `?view=events`: the
 * filter form row, the bootstrap-table toolbar, the legacy table and the
 * footer pager. Everything the page owns is state in the URL, so the
 * assertions are about what reaches the backend and what comes back.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { useAuthStore } from '@/stores/auth';
import { useEventsColumnsStore } from '@/stores/eventsColumns';
import { useEventPlaybackStore } from '@/stores/eventPlayback';
import { useUiStore } from '@/stores/ui';
import { useEventsStripStore } from '@/stores/eventsStrip';
import { chosenChips, pickChosen, pickChosenSingle } from '@/test/chosen';

/* ---------------------------------------------------------------- router */

/**
 * The page keeps every filter in the URL. A tiny in-memory router stands in
 * for `useSearch` / `useNavigate` so a setter re-renders the page with the
 * new search, exactly like the real router does.
 */
type SearchUpdater = Record<string, unknown> | ((prev: Record<string, unknown>) => Record<string, unknown>);
const SearchCtx = createContext<{ search: Record<string, unknown>; set: (u: SearchUpdater) => void }>({
  search: {}, set: () => {},
});
let initialSearch: Record<string, unknown> = {};

vi.mock('@tanstack/react-router', () => ({
  // Legacy greys Back when nothing links here; the router has no entry behind us.
  useCanGoBack: () => false,
  useSearch: () => useContext(SearchCtx).search,
  useNavigate: () => {
    const { set } = useContext(SearchCtx);
    return ({ search }: { search?: SearchUpdater }) => { if (search) set(search); };
  },
  Link: ({
    children, to, params, search, ...rest
  }: {
    children?: ReactNode;
    to?: string;
    params?: Record<string, string>;
    search?: Record<string, unknown>;
    [k: string]: unknown;
  }) => {
    const path = to && params
      ? Object.entries(params).reduce((acc, [k, v]) => acc.replace(`$${k}`, String(v)), to)
      : (to ?? '#');
    const qs = search
      ? `?${new URLSearchParams(
        Object.entries(search).reduce((acc, [k, v]) => {
          if (v != null) acc[k] = String(v);
          return acc;
        }, {} as Record<string, string>),
      ).toString()}`
      : '';
    return <a href={`${path}${qs}`} {...rest}>{children}</a>;
  },
}));

vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

/* -------------------------------------------------------------- fixtures */

const paged = <T,>(items: T[], over: Record<string, unknown> = {}) => ({
  items, total: items.length, per_page: 25, current_page: 1, last_page: 1, ...over,
});

function event(id: number, over: Record<string, unknown> = {}) {
  return {
    id, monitor_id: 1, name: `Event-${id}`, cause: 'Motion',
    start_date_time: '2026-08-21T12:00:00Z', end_date_time: '2026-08-21T12:00:30Z',
    width: 1920, height: 1080, length: '30.00', frames: 100, alarm_frames: 5,
    tot_score: 120, avg_score: 12, max_score: 44, archived: 0, videoed: 1,
    uploaded: 0, emailed: 0, messaged: 0, executed: 0, notes: null, state_id: 1,
    orientation: 'ROTATE_0', disk_space: 1_048_576, scheme: 'Medium', locked: 0,
    tags: [], storage_id: 1, ...over,
  };
}

const DEFAULT_CONFIGS: Record<string, string> = {
  ZM_WEB_EVENTS_PER_PAGE: '25',
  ZM_WEB_EVENT_SORT_FIELD: 'StartDateTime',
  ZM_WEB_EVENT_SORT_ORDER: 'asc',
  ZM_WEB_LIST_THUMBS: '0',
  ZM_WEB_LIST_THUMB_WIDTH: '48',
};

const server = setupServer();
/** Query strings of every `/events` request, for asserting the filters. */
let eventRequests: URLSearchParams[] = [];

interface StubOptions {
  events?: unknown[];
  configs?: Record<string, string>;
  total?: number;
  lastPage?: number;
  groups?: unknown[];
  tags?: unknown[];
}

function stub(options: StubOptions = {}) {
  const {
    events = [event(1), event(2, { cause: 'Continuous', notes: 'parcel at door' })],
    configs = {}, total, lastPage = 1,
    groups = [{ id: 3, name: 'Front Yard' }],
    tags = [{ id: 5, name: 'person' }],
  } = options;
  const cfg = { ...DEFAULT_CONFIGS, ...configs };
  eventRequests = [];
  server.use(
    http.get('/api/v3/events', ({ request }) => {
      eventRequests.push(new URL(request.url).searchParams);
      return HttpResponse.json(paged(events, { total: total ?? events.length, last_page: lastPage }));
    }),
    http.get('/api/v3/configs/:name', ({ params }) => {
      const name = String(params.name);
      return name in cfg
        ? HttpResponse.json({ name, value: cfg[name], type: 'string' })
        : HttpResponse.json({ kind: 'NOT_FOUND', error_message: 'no such config' }, { status: 404 });
    }),
    http.get('/api/v3/monitors', () => HttpResponse.json(paged(
      [{ id: 1, name: 'Front Door' }, { id: 2, name: 'Driveway' }], { per_page: 100 }))),
    http.get('/api/v3/tags', () => HttpResponse.json(paged(tags, { per_page: 200 }))),
    http.get('/api/v3/groups', () => HttpResponse.json(paged(groups, { per_page: 200 }))),
    http.get('/api/v3/groups-monitors', () => HttpResponse.json(paged(
      [{ id: 1, group_id: 3, monitor_id: 1 }], { per_page: 1000 }))),
    http.get('/api/v3/storage', () => HttpResponse.json(paged(
      [{ id: 1, name: 'Default', path: '/var/cache/zoneminder/events', type: 'local', enabled: 1 }],
      { per_page: 100 }))),
  );
}

const ALL_EDIT = {
  iat: 0, exp: 0, user: 'admin',
  perms: {
    stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
    groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
  },
};

function signIn(perms: unknown = ALL_EDIT) {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', isAuthenticated: true, user: perms as never,
  });
}

beforeAll(() => { server.listen({ onUnhandledFrame: 'error' }); });
beforeEach(() => { signIn(); });
afterEach(() => {
  server.resetHandlers();
  initialSearch = {};
  useEventsColumnsStore.getState().resetDefaults();
  useEventPlaybackStore.setState({});
  useUiStore.setState({ classicEventsFilterBarOpen: true });
  // The strip remembers its terms in localStorage; no test may inherit them.
  useEventsStripStore.getState().clear();
});
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

async function mount() {
  const { default: Page } = await import('./events.list');
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 }, mutations: { retry: false } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    const [search, setSearch] = useState(initialSearch);
    const set = (u: SearchUpdater) => setSearch((prev) => (typeof u === 'function' ? u(prev) : u));
    return (
      <SearchCtx.Provider value={{ search, set }}>
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      </SearchCtx.Provider>
    );
  }
  return render(<Page />, { wrapper: Wrapper });
}

/** Wait until the seeded events are on screen. */
async function mountAndSettle() {
  const view = await mount();
  await screen.findByRole('link', { name: 'Event-1' });
  return view;
}

/* ----------------------------------------------------------------- tests */

/** Open a chosen box and read its option labels, then close it again. */
async function chosenOptions(user: ReturnType<typeof userEvent.setup>, name: string): Promise<string[]> {
  await user.click(screen.getByRole('combobox', { name }));
  const labels = within(screen.getByRole('listbox', { name })).getAllByRole('option').map((o) => o.textContent ?? '');
  await user.keyboard('{Escape}');
  return labels;
}

describe('ClassicEventsListPage — rendering', () => {
  it('renders the legacy table with the events and the monitor name', async () => {
    stub();
    await mountAndSettle();

    // The link carries this list's position + order, so Prev / Next on the
    // detail page walk the same set (legacy `filterQuery` + `sortQuery`).
    const eventLink = screen.getByRole('link', { name: 'Event-2' });
    expect(eventLink.getAttribute('href')).toMatch(/^\/events\/2\?/);
    expect(eventLink.getAttribute('href')).toContain('sort=start_time');
    expect(eventLink.getAttribute('href')).toContain('page=1');
    // Legacy links the Monitor cell to the event, not to the watch page.
    expect(screen.getAllByRole('link', { name: 'Front Door' })[0].getAttribute('href'))
      .toMatch(/^\/events\/1\?/);
    expect(screen.getByText('Continuous')).toBeInTheDocument();
    expect(screen.getByText('Showing 1 to 2 of 2 rows')).toBeInTheDocument();
  });

  it('offers the legacy filter fields with the fetched options', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    // Legacy's chosen boxes, each with its data-placeholder.
    expect(screen.getByRole('combobox', { name: 'Group' })).toHaveAttribute('placeholder', 'All Groups');
    expect(screen.getByRole('combobox', { name: 'Monitor' })).toHaveAttribute('placeholder', 'All Monitors');
    expect(screen.getByRole('combobox', { name: 'Notes' })).toHaveAttribute('placeholder', 'Event Type');
    expect(screen.getByRole('combobox', { name: 'Tags' })).toHaveAttribute('placeholder', 'All Tags');
    // The sibling labels still bind by id.
    expect(screen.getByLabelText(/^Monitor =/)).toBe(screen.getByRole('combobox', { name: 'Monitor' }));
    expect(await chosenOptions(user, 'Group')).toContain('Front Yard');
    expect(await chosenOptions(user, 'Monitor')).toContain('2 Driveway');
    expect(await chosenOptions(user, 'Tags')).toContain('person');
    // Archive Status is a Chosen single select (`chosen chosen-auto-width`).
    const archived = screen.getByLabelText(/Archive Status/);
    expect(archived).toBe(screen.getByRole('combobox', { name: 'Archive Status' }));
    expect(archived).toHaveTextContent('All');
    expect(await chosenOptions(user, 'Archive Status')).toEqual(['All', 'Unarchived Only', 'Archived Only']);
  });

  it('hides the Group field when the install has no groups', async () => {
    stub({ groups: [] });
    await mountAndSettle();
    expect(screen.queryByLabelText(/^Group/)).toBeNull();
  });

  it('shows the last-hour hint and clears it on demand', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const hint = screen.getByTestId('default-hour-hint');
    expect(hint).toHaveTextContent('Showing events from the last hour only');
    await user.click(within(hint).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(screen.queryByTestId('default-hour-hint')).toBeNull());
  });
});

describe('ClassicEventsListPage — filters', () => {
  it('sends the monitor filter to the backend', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await pickChosen(user, 'Monitor', '2 Driveway');
    await waitFor(() =>
      expect(eventRequests.at(-1)?.get('monitor_id')).toBe('2'));
  });

  it('sends the archive-status filter to the backend', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await pickChosenSingle(user, 'Archive Status', 'Archived Only');
    await waitFor(() => expect(eventRequests.at(-1)?.get('archived')).toBe('true'));
  });

  it('sends the table search box to the backend as free text', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    // bootstrap-table's search box (events.php:157), run server-side as `q`.
    const box = screen.getByRole('searchbox', { name: 'Search events' });
    expect(box).toHaveAttribute('placeholder', 'Search');
    await user.type(box, 'continuous');
    await waitFor(() => expect(eventRequests.at(-1)?.get('q')).toBe('continuous'));
    expect(eventRequests.at(-1)?.has('name')).toBe(false);
    // The old "applies within this page" caveat is gone with the workaround.
    expect(screen.queryByText(/within this page/)).toBeNull();
  });

  it('sends one picked event type as the notes substring', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    // Legacy's Notes box is a fixed multi-select, not a free-text field.
    expect(await chosenOptions(user, 'Notes')).toContain('Any Object');
    await pickChosen(user, 'Notes', 'Any Object');
    await waitFor(() => expect(eventRequests.at(-1)?.get('notes')).toBe('detected'));
  });

  it('ORs several picked event types through /filters/preview', async () => {
    const user = userEvent.setup();
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      previewBody = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(paged([event(9)], { total: 1 }));
    }));
    await mountAndSettle();

    await pickChosen(user, 'Notes', 'Motion', 'Linked');
    await waitFor(() => expect(previewBody).not.toBeNull());
    expect(JSON.stringify(previewBody)).toContain('%Motion%');
    expect(JSON.stringify(previewBody)).toContain('%Linked%');
    expect(await screen.findByRole('link', { name: 'Event-9' })).toBeInTheDocument();
  });

  it('clears one term from its own clear button', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await pickChosen(user, 'Notes', 'Motion');
    await waitFor(() => expect(eventRequests.at(-1)?.get('notes')).toBe('Motion'));
    await user.click(screen.getByRole('button', { name: 'Clear notes' }));
    await waitFor(() => expect(eventRequests.at(-1)?.has('notes')).toBe(false));
  });

  it('sends the cause substring to the backend', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.type(screen.getByLabelText(/Cause/), 'Contin');
    await waitFor(() => expect(eventRequests.at(-1)?.get('cause')).toBe('Contin'));
  });

  it('resets every filter from the toolbar', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await pickChosen(user, 'Monitor', '2 Driveway');
    await waitFor(() => expect(chosenChips('Monitor')).toEqual(['2 Driveway']));

    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    await waitFor(() => expect(chosenChips('Monitor')).toEqual([]));
  });

  it('keeps two picked monitors in the search and lists them through /filters/preview', async () => {
    const user = userEvent.setup();
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      previewBody = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(paged([event(9)], { total: 1 }));
    }));
    await mountAndSettle();

    await pickChosen(user, 'Monitor', '2 Driveway', '1 Front Door');
    await waitFor(() => expect(chosenChips('Monitor')).toEqual(['2 Driveway', '1 Front Door']));

    await waitFor(() => expect(previewBody).not.toBeNull());
    expect(previewBody).toMatchObject({
      where: { rules: expect.arrayContaining([
        { field: 'monitor_id', op: 'in', value: [2, 1] }, // in pick order
      ]) },
    });
    expect(await screen.findByRole('link', { name: 'Event-9' })).toBeInTheDocument();
  });

  it('sends a group filter through /filters/preview with the group\'s monitors', async () => {
    const user = userEvent.setup();
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      previewBody = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(paged([event(9)], { total: 1 }));
    }));
    await mountAndSettle();

    await pickChosen(user, 'Group', 'Front Yard');
    await waitFor(() => expect(previewBody).not.toBeNull());
    expect(JSON.stringify(previewBody)).toContain('monitor_id');
    expect(await screen.findByRole('link', { name: 'Event-9' })).toBeInTheDocument();
  });

  it('sends the tag filter as tag_id', async () => {
    const user = userEvent.setup();
    stub({ events: [event(1, { tags: [] }), event(2, { tags: [{ id: 5, name: 'person' }] })] });
    await mountAndSettle();

    await pickChosen(user, 'Tags', 'person');
    await waitFor(() => expect(eventRequests.at(-1)?.get('tag_id')).toBe('5'));
  });

  it('lists No Tag and Any Tag first in the chosen Tags box, as legacy does', async () => {
    const user = userEvent.setup();
    stub({ tags: [{ id: 5, name: 'person' }, { id: 6, name: 'car' }] });
    await mountAndSettle();

    expect(await chosenOptions(user, 'Tags')).toEqual(['No Tag', 'Any Tag', 'person', 'car']);

    await pickChosen(user, 'Tags', 'person', 'car');
    await waitFor(() => expect(eventRequests.at(-1)?.get('tag_id')).toBe('5,6'));
    // A sentinel only means something on its own (FilterTerm.php:468).
    await pickChosen(user, 'Tags', 'No Tag');
    await waitFor(() => expect(eventRequests.at(-1)?.get('tag_id')).toBe('none'));
    await waitFor(() => expect(chosenChips('Tags')).toEqual(['No Tag']));
  });

  it('takes several groups in the chosen Group box', async () => {
    const user = userEvent.setup();
    stub({ groups: [{ id: 3, name: 'Front Yard' }, { id: 4, name: 'Back Yard' }] });
    let previewBody: Record<string, unknown> | null = null;
    server.use(
      http.get('/api/v3/groups-monitors', () => HttpResponse.json(paged(
        [{ id: 1, group_id: 3, monitor_id: 1 }, { id: 2, group_id: 4, monitor_id: 2 }], { per_page: 1000 }))),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(paged([event(9)], { total: 1 }));
      }),
    );
    await mountAndSettle();

    await pickChosen(user, 'Group', 'Front Yard', 'Back Yard');
    await waitFor(() => expect(JSON.stringify(previewBody)).toContain('"value":[1,2]'));
  });

  it('totals Duration and DiskSpace over the rows on the page, as 1.39.59 does', async () => {
    stub();
    server.use(http.get('/api/v3/events', ({ request }) => {
      eventRequests.push(new URL(request.url).searchParams);
      return HttpResponse.json(paged([event(1)], {
        total: 400, last_page: 16, total_length_seconds: 3725, total_disk_space: 3 * 1024 ** 3,
      }));
    }));
    await mountAndSettle();
    // The one row listed, not the 400 matches.
    expect(screen.getByTestId('events-total-duration')).toHaveTextContent('00:00:30');
    expect(screen.getByTestId('events-total-disk-space')).toHaveTextContent('1.00MB');
  });

  it('links the Timeline button to /timeline with the filters', async () => {
    initialSearch = { monitor_id: 2, archived: true, page: 2 };
    stub();
    await mountAndSettle();
    const link = screen.getByRole('link', { name: 'Show Timeline' });
    const url = new URL(link.getAttribute('href')!, 'http://x');
    expect(url.pathname).toBe('/timeline');
    expect(url.searchParams.get('monitor_id')).toBe('2');
    expect(url.searchParams.get('archived')).toBe('true');
    expect(url.searchParams.has('page')).toBe(false);
  });

  it('shows a filter\'s terms in the strip, ready to edit', async () => {
    initialSearch = { terms: JSON.stringify([{ attr: 'MonitorId', op: '=', val: '2' }]) };
    stub();
    await mountAndSettle();
    expect(chosenChips('Monitor')).toHaveLength(1);
    expect(screen.getByTestId('events-filter-bar')).not.toHaveClass('hidden');
    expect(screen.queryByTestId('events-terms-banner')).toBeNull();
    expect(screen.queryByTestId('default-hour-hint')).toBeNull();
    expect(eventRequests.at(-1)?.get('monitor_id')).toBe('2');
  });

  it('shows a term list the strip cannot hold in place of the strip', async () => {
    const user = userEvent.setup();
    initialSearch = { terms: JSON.stringify([{ attr: 'MonitorId', op: '!=', val: '2' }]) };
    stub();
    let previewBody: Record<string, unknown> | null = null;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      previewBody = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(paged([event(9)], { total: 1 }));
    }));
    await mount();
    expect(await screen.findByRole('link', { name: 'Event-9' })).toBeInTheDocument();
    expect(JSON.stringify(previewBody)).toContain('"field":"monitor_id","op":"ne","value":2');

    const banner = screen.getByTestId('events-terms-banner');
    expect(banner).toHaveTextContent('Monitor Id not equal to 2');
    expect(screen.getByTestId('events-filter-bar')).toHaveClass('hidden');
    // No last-hour seed: the operator asked for the filter's matches.
    expect(screen.queryByTestId('default-hour-hint')).toBeNull();

    await user.click(within(banner).getByRole('button', { name: /Back to the filter bar/ }));
    await waitFor(() => expect(screen.queryByTestId('events-terms-banner')).toBeNull());
    expect(screen.getByTestId('events-filter-bar')).not.toHaveClass('hidden');
  });

  it('bounds the window with the two Start Date/Time fields', async () => {
    stub();
    let previewBody: unknown = null;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      previewBody = await request.json();
      return HttpResponse.json(paged([event(9)], { total: 1 }));
    }));
    await mountAndSettle();

    // `user.type` cannot drive a datetime-local field segment by segment in
    // jsdom; set the value the way the browser commits it.
    fireEvent.change(screen.getByLabelText('Events starting after'), { target: { value: '2026-08-21T10:00' } });
    await waitFor(() =>
      expect(eventRequests.at(-1)?.get('start_time')).toBe(new Date('2026-08-21T10:00').toISOString().replace(/\.\d{3}Z$/, 'Z')));
    // Start <= bounds the *start*, so it goes through preview (`/events`
    // only bounds the end time).
    fireEvent.change(screen.getByLabelText('Events starting before'), { target: { value: '2026-08-21T11:00' } });
    await waitFor(() => expect(JSON.stringify(previewBody)).toContain(JSON.stringify({
      field: 'start_time', op: 'lte', value: new Date('2026-08-21T11:00').toISOString().replace(/\.\d{3}Z$/, 'Z'),
    })));
  });

  it('refetches from the filter-row refresh button', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    const before = eventRequests.length;
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(eventRequests.length).toBeGreaterThan(before));
  });

  it('links "save as filter" with the current conditions', async () => {
    initialSearch = { monitor_id: 2 };
    stub();
    await mountAndSettle();

    // Legacy's #filterBtn is titled "Filter" (events.php:118).
    const link = screen.getByTitle('Filter');
    // The href carries the conditions as ZoneMinder filter terms, JSON-encoded.
    const terms = decodeURIComponent(link.getAttribute('href')!.replace('/filters?terms=', ''));
    expect(JSON.parse(terms)).toEqual(expect.arrayContaining([
      expect.objectContaining({ val: '2' }),
    ]));
  });
});

describe('ClassicEventsListPage — toolbar, sort and pager', () => {
  it('sorts by a column header, flipping direction on the second click', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('button', { name: /^Id/ }));
    await waitFor(() => expect(eventRequests.at(-1)?.get('sort')).toBe('id'));
    expect(eventRequests.at(-1)?.get('direction')).toBe('asc');

    await user.click(screen.getByRole('button', { name: /^Id/ }));
    await waitFor(() => expect(eventRequests.at(-1)?.get('direction')).toBe('desc'));
  });

  it('sorts by Archived, Emailed and DiskSpace, and reads those sorts back from the URL', async () => {
    const user = userEvent.setup();
    initialSearch = { sort: 'disk_space', dir: 'desc' };
    useEventsColumnsStore.getState().showAll();
    stub();
    await mountAndSettle();
    expect(eventRequests.at(-1)?.get('sort')).toBe('disk_space');
    expect(eventRequests.at(-1)?.get('direction')).toBe('desc');

    await user.click(screen.getByRole('button', { name: /^Archived/ }));
    await waitFor(() => expect(eventRequests.at(-1)?.get('sort')).toBe('archived'));
    await user.click(screen.getByRole('button', { name: /^Emailed/ }));
    await waitFor(() => expect(eventRequests.at(-1)?.get('sort')).toBe('emailed'));
  });

  it('refetches from the toolbar refresh button', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    const before = eventRequests.length;
    await user.click(screen.getByRole('button', { name: 'Refresh events' }));
    await waitFor(() => expect(eventRequests.length).toBeGreaterThan(before));
  });

  it('hides a column from the Columns chooser', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    expect(screen.getByRole('columnheader', { name: /Cause/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Columns/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Toggle column Cause' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: /Cause/ })).toBeNull());
  });

  it('exports the visible events in legacy six formats', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn(() => 'blob:events');
    const original = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      stub();
      await mountAndSettle();
      await user.click(screen.getByRole('button', { name: 'Export data' }));
      expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
      await user.click(screen.getByRole('menuitem', { name: 'SQL' }));
      expect(click).toHaveBeenCalled();
      expect((click.mock.contexts[0] as HTMLAnchorElement).download).toMatch(/^zm-events-.*\.sql$/);
      expect(createObjectURL).toHaveBeenCalled();
    } finally {
      click.mockRestore();
      if (original) Object.defineProperty(URL, 'createObjectURL', original);
    }
  });

  it('pages through the result set', async () => {
    const user = userEvent.setup();
    stub({ total: 60, lastPage: 3 });
    await mountAndSettle();

    expect(screen.getByText('Showing 1 to 2 of 60 rows')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Go to page 2' }));
    await waitFor(() => expect(eventRequests.at(-1)?.get('page')).toBe('2'));

    await user.selectOptions(screen.getByLabelText('Rows per page'), '50');
    await waitFor(() => expect(eventRequests.at(-1)?.get('page_size')).toBe('50'));
  });
});

describe('ClassicEventsListPage — selection and failure states', () => {
  it('offers the bulk bar and enables it once a row is checked', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const archive = screen.getByRole('button', { name: /^Archive$/ });
    expect(archive).toBeDisabled();
    await user.click(screen.getAllByRole('checkbox', { name: /Select event/ })[0]);
    expect(screen.getByRole('button', { name: /^Archive$/ })).toBeEnabled();
  });

  it('draws the edit verbs disabled with a reason for an events:View user', async () => {
    const user = userEvent.setup();
    signIn({ ...ALL_EDIT, user: 'viewer', perms: { ...ALL_EDIT.perms, events: 'View' } });
    stub();
    await mountAndSettle();

    await user.click(screen.getAllByRole('checkbox', { name: /Select event/ })[0]);
    // events.js:342-358: View, Export and Download follow the selection;
    // Archive, Unarchive, Edit and Delete stay disabled without Events edit.
    for (const name of ['View', 'Export', 'Download']) {
      expect(screen.getByRole('button', { name })).toBeEnabled();
    }
    for (const name of ['Archive', 'Unarchive', 'Edit', 'Delete']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('title', `${name}: disabled because cannot edit Events`);
    }
  });

  it('renders an alert when the events query 500s', async () => {
    stub();
    server.use(http.get('/api/v3/events', () =>
      HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'events table locked' }, { status: 500 })));
    await mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
  });

  it('renders an alert when the backend is unreachable', async () => {
    stub();
    server.use(http.get('/api/v3/events', () => HttpResponse.error()));
    await mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
  });

  it('renders the permission notice when events are forbidden', async () => {
    stub();
    server.use(http.get('/api/v3/events', () =>
      HttpResponse.json({ kind: 'FORBIDDEN', error_message: 'nope' }, { status: 403 })));
    await mount();
    expect(await screen.findByText('You do not have permission to view this.')).toBeInTheDocument();
  });

  it('renders nothing at all when signed out', async () => {
    useAuthStore.setState({ accessToken: null, refreshToken: null, isAuthenticated: false, user: null });
    stub();
    const { container } = await mount();
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ClassicEventsListPage — legacy chrome', () => {
  it('hides and shows the filter strip, and remembers the choice', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    expect(screen.getByTestId('events-filter-bar')).toHaveClass('flex');
    await user.click(screen.getByRole('button', { name: 'Hide filter bar' }));
    expect(screen.getByTestId('events-filter-bar')).toHaveClass('hidden');
    // `fbflip` is a cookie in legacy; here it is the persisted UI store.
    expect(useUiStore.getState().classicEventsFilterBarOpen).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Show filter bar' }));
    expect(screen.getByTestId('events-filter-bar')).toHaveClass('flex');
  });

  it('disables Back when the page was not reached from another one', async () => {
    stub();
    await mountAndSettle();
    // The router has nothing behind it and jsdom's history has one entry,
    // which is what a fresh tab looks like.
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  });

  it('drops the pager and loads the lot when pagination is switched off', async () => {
    const user = userEvent.setup();
    stub({ total: 400, lastPage: 16 });
    await mountAndSettle();
    expect(screen.getByLabelText('Rows per page')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide pagination' }));
    await waitFor(() => expect(eventRequests.at(-1)?.get('page_size')).toBe('1000'));
    expect(screen.queryByLabelText('Rows per page')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Show pagination' }));
    await waitFor(() => expect(eventRequests.at(-1)?.get('page_size')).toBe('25'));
  });

  it('puts the table into fullscreen', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    const requestFullscreen = vi.fn();
    Element.prototype.requestFullscreen = requestFullscreen;

    await user.click(screen.getByRole('button', { name: 'Toggle fullscreen' }));
    expect(requestFullscreen).toHaveBeenCalled();
  });
});

describe('ClassicEventsListPage: legacy toolbar and export cells (EV-3)', () => {
  it('orders the left buttons Back, Refresh, Show Timeline, Filter, flip, as events.php:115-120 does', async () => {
    stub();
    await mountAndSettle();
    const left = screen.getByTestId('events-left-buttons');
    const titles = Array.from(left.querySelectorAll('a, button')).map((el) => el.getAttribute('title'));
    expect(titles).toEqual(['Back', 'Refresh', 'Show Timeline', 'Filter', 'Manage Tags', 'Hide filter bar']);
    expect(within(left).getByRole('link', { name: 'Manage Tags' })).toHaveAttribute('href', '/events/tags');
    // Reset filters is not a legacy button; it stays, at the end of the filter bar.
    expect(within(screen.getByTestId('events-filter-bar')).getByRole('button', { name: 'Reset filters' })).toBeInTheDocument();
  });

  it('exports the time and size cells as the table shows them, not ISO and bytes', async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    const original = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    Object.defineProperty(URL, 'createObjectURL', {
      value: (b: Blob) => { blobs.push(b); return 'blob:events'; }, configurable: true, writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      stub({ events: [event(1, { disk_space: 596_010_598 })] });
      await mountAndSettle();
      const row = screen.getByRole('link', { name: 'Event-1' }).closest('tr')!;
      const cells = within(row).getAllByRole('cell').map((c) => c.textContent ?? '');
      const shownTime = cells.find((c) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(c));
      expect(shownTime).toBeDefined();
      expect(cells).toContain('568.40MB');

      await user.click(screen.getByRole('button', { name: 'Export data' }));
      await user.click(screen.getByRole('menuitem', { name: 'CSV' }));
      const csv = await blobs.at(-1)!.text();
      expect(csv).toContain(shownTime!);
      expect(csv).toContain('568.40MB');
      expect(csv).not.toContain('2026-08-21T12:00:00Z');
      expect(csv).not.toContain('596010598');
    } finally {
      click.mockRestore();
      if (original) Object.defineProperty(URL, 'createObjectURL', original);
    }
  });
});
