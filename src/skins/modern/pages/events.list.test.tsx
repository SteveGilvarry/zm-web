/**
 * Route-level tests for the modern skin’s events list (`/events`).
 *
 * `/events` carries the richest search-param contract in the app
 * (`monitor_id`, `group`, `cause`, `archived`, `start`, `end`, `notes`,
 * `tag`, `q`, `page`, `page_size`, `sort`, `dir`), so these tests drive it
 * through the real router in both directions: a URL in, and a control
 * click out.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import type { PaginatedResponse, ZmEvent } from '@/types';

import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeEvent, makeFilter, makeGroupMonitor, makeTag, paginated } from '@/test/fixtures';
import { useEventsStripStore } from '@/stores/eventsStrip';

setupMockServer();

afterEach(() => {
  vi.restoreAllMocks();
  // The strip remembers its terms in localStorage; no test may inherit them.
  useEventsStripStore.getState().clear();
});

/**
 * Replace `/events` with a recording handler. Returns the array of request
 * URLs so a test can assert exactly what the page asked the API for.
 */
function recordEventQueries(
  envelope?: (rows: ZmEvent[]) => PaginatedResponse<ZmEvent>,
) {
  const urls: URL[] = [];
  server.use(
    http.get('/api/v3/events', ({ request }) => {
      const url = new URL(request.url);
      urls.push(url);
      const monitorId = url.searchParams.get('monitor_id');
      const rows = monitorId
        ? db.events.filter((e) => e.monitor_id === Number(monitorId))
        : db.events;
      return HttpResponse.json(envelope ? envelope(rows) : paginated(rows));
    }),
  );
  return urls;
}

/**
 * One event card, located through its per-row download link — the only
 * element in the card with a stable accessible name — then widened to the
 * card element that link sits in.
 */
/**
 * One event's row. The list renders a table by default now (docs/DESIGN.md);
 * the per-event download link is still the anchor that identifies it.
 */
function row(id: number) {
  const link = screen.getByRole('link', { name: `Download video for event ${id}` });
  return within(link.closest('tr') ?? link.parentElement!);
}

/** Wait for the list to paint. */
async function rows() {
  return screen.findByRole('link', { name: 'Download video for event 101' });
}

/**
 * The seven occasional filters live behind the query line's Filters button
 * now, so a test that touches one has to open it first.
 */
async function openFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /^Filters/ }));
}

/** The Monitor chip's button — its accessible name carries the count. */
function monitorChip() {
  return screen.getByRole('button', { name: /^Monitor (All Monitors|\d+ active)$/ });
}

/** Open the Monitor chip and tick each named monitor. */
async function pickMonitors(user: ReturnType<typeof userEvent.setup>, ...names: string[]) {
  await user.click(monitorChip());
  const list = within(screen.getByRole('listbox', { name: 'Monitor options' }));
  for (const name of names) await user.click(list.getByRole('checkbox', { name }));
  await user.keyboard('{Escape}');
}

describe('EventsListPage — modern skin', () => {
  it('renders one row per event with monitor, cause, counts and archive state', async () => {
    renderRoute('/events');
    await rows();

    expect(screen.getByText('Showing 3 of 3 events')).toBeVisible();

    const front = row(101);
    expect(front.getByText('Event-101')).toBeVisible();
    expect(front.getByText('101')).toBeVisible();
    expect(front.getByText('Front Door')).toBeVisible();
    expect(front.getByText('Motion')).toBeVisible();
    expect(front.getByText('9000')).toBeVisible();   // frames
    expect(front.getByText('120')).toBeVisible();    // alarm frames
    expect(front.queryByLabelText('Archived')).toBeNull();

    // 102 lives on monitor 2 and is archived — the row carries the mark.
    const drive = row(102);
    expect(drive.getByText('Driveway')).toBeVisible();
    expect(drive.getByText('Forced Web')).toBeVisible();
    expect(drive.getByLabelText('Archived')).toBeVisible();

    // Footer totals sum the visible page (600 + 13 + 600 s, 3 × 40 MB).
    expect(screen.getByTestId('modern-total-duration')).toHaveTextContent('Σ Duration 20:13');
    expect(screen.getByTestId('modern-total-disk')).toHaveTextContent('Σ Disk 120 MB');

    // Every card links to its event, and the video href carries the token.
    expect(
      screen.getByRole('link', { name: 'Download video for event 103' }),
    ).toHaveAttribute('href', expect.stringContaining('/events/103/video?token='));
  });

  it('seeds the last hour on a plain landing and clears it on request', async () => {
    const urls = recordEventQueries();
    const user = userEvent.setup();
    renderRoute('/events');
    await rows();

    const hint = screen.getByTestId('default-hour-hint');
    expect(hint).toHaveTextContent('Showing events from the last hour only');

    await waitFor(() => expect(urls).toHaveLength(1));
    const seeded = urls[0].searchParams.get('start_time')!;
    // Full ISO with seconds and Z — the backend's parser is strict.
    expect(seeded).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    const ageMinutes = (Date.now() - Date.parse(seeded)) / 60_000;
    expect(ageMinutes).toBeGreaterThan(59);
    expect(ageMinutes).toBeLessThan(61);

    await user.click(within(hint).getByRole('button', { name: 'Clear' }));
    expect(screen.queryByTestId('default-hour-hint')).toBeNull();
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('start_time')).toBeNull());
  });

  it('does not seed the last hour when the URL already names a filter', async () => {
    const urls = recordEventQueries();
    renderRoute('/events?monitor_id=1');
    await rows();

    expect(screen.queryByTestId('default-hour-hint')).toBeNull();
    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0].searchParams.get('start_time')).toBeNull();
  });

  it('shows the empty state when nothing matches', async () => {
    db.events = [];
    renderRoute('/events');

    expect(await screen.findByText('No events found')).toBeVisible();
    expect(screen.getByText('Try adjusting your filters')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Export data' })).toBeDisabled();
  });

  it('surfaces a backend failure instead of an empty list', async () => {
    server.use(
      http.get('/api/v3/events', () =>
        HttpResponse.json({ error_message: 'events table locked' }, { status: 500 }),
      ),
    );
    renderRoute('/events');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Cannot reach the server.');
    expect(screen.queryByRole('link', { name: /Download video/ })).toBeNull();
  });

  /* ------------------------------------------------------------------ */
  /*  URL → UI                                                          */
  /* ------------------------------------------------------------------ */

  it('sends every URL filter through to the API', async () => {
    const urls = recordEventQueries((rows) =>
      paginated(rows, { total: 60, per_page: 5, current_page: 2 }),
    );
    renderRoute(
      '/events?monitor_id=2&archived=true&sort=max_score&dir=desc' +
        '&page=2&page_size=5&start=2026-08-01T00:00',
    );
    await screen.findByRole('link', { name: 'Download video for event 102' });

    await waitFor(() => expect(urls).toHaveLength(1));
    const q = urls[0].searchParams;
    expect(q.get('monitor_id')).toBe('2');
    expect(q.get('archived')).toBe('true');
    expect(q.get('sort')).toBe('max_score');
    expect(q.get('direction')).toBe('desc');
    expect(q.get('page')).toBe('2');
    expect(q.get('page_size')).toBe('5');
    // Local wall-clock in the URL, full ISO on the wire.
    expect(q.get('start_time')).toBe(new Date('2026-08-01T00:00').toISOString().replace(/\.\d{3}Z$/, 'Z'));
  });

  it('bounds the start time from above, as legacy\'s Start Date/Time <= does', async () => {
    let body: unknown = null;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(paginated([makeEvent({ id: 101 })]));
    }));
    renderRoute('/events?monitor_id=1&end=2026-08-02T12:30');
    await rows();
    // `/events` can only bound the end time, which drops events still
    // recording; preview says `start_time <=`.
    expect(JSON.stringify(body)).toContain(JSON.stringify({
      field: 'start_time', op: 'lte', value: new Date('2026-08-02T12:30').toISOString().replace(/\.\d{3}Z$/, 'Z'),
    }));
  });

  it('reflects the URL in every filter control', async () => {
    db.tags = [makeTag({ id: 1, name: 'Important' })];
    renderRoute('/events?monitor_id=2&cause=Forced%20Web&q=Event&page_size=5&sort=id&dir=desc&group=1');
    await screen.findByRole('link', { name: 'Download video for event 102' });

    expect(monitorChip()).toHaveAccessibleName(/1 active/);
    expect(screen.getByRole('combobox', { name: 'Events per page' })).toHaveValue('5');
    // Two of the URL's filters are behind the disclosure, and the button
    // counts them so they are never applied invisibly.
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('2');
    await openFilters(userEvent.setup());
    // An <input list=…> is a combobox, not a textbox.
    expect(screen.getByRole('combobox', { name: 'Cause' })).toHaveValue('Forced Web');
    expect(screen.getByRole('button', { name: 'Group 1 active' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search events' })).toHaveValue('Event');
    expect(screen.getByRole('button', { name: 'Id, sorted descending' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('sends one picked event type as the notes substring', async () => {
    const urls = recordEventQueries();
    renderRoute('/events?notes=detected');
    await screen.findByRole('link', { name: 'Download video for event 103' });

    await openFilters(userEvent.setup());
    // Legacy's Notes term is a fixed list of event types, not free text.
    expect(screen.getByRole('button', { name: 'Event Type 1 active' })).toBeInTheDocument();
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('notes')).toBe('detected'));
    // No "within this page" caveat: the total is the filtered total.
    expect(screen.queryByText(/within this page/)).toBeNull();
  });

  it('picks several event types, which the URL keeps as a list', async () => {
    const user = userEvent.setup();
    recordEventQueries();
    const { router } = renderRoute('/events');
    await rows();

    await openFilters(user);
    await user.click(screen.getByRole('button', { name: 'Event Type Any' }));
    await user.click(screen.getByRole('checkbox', { name: 'Motion' }));
    await user.click(screen.getByRole('checkbox', { name: 'Linked' }));
    await waitFor(
      () => expect(router.state.location.search).toMatchObject({ notes: ['Motion', 'Linked'] }),
      { timeout: 3000 },
    );
  });

  it('sends the tag filter as tag_id', async () => {
    db.tags = [makeTag({ id: 1, name: 'Important' }), makeTag({ id: 2, name: 'Review' })];
    db.events = [
      makeEvent({ id: 101, monitor_id: 1, tags: [{ id: 1, name: 'Important' }] }),
      makeEvent({ id: 102, monitor_id: 1, tags: null }),
    ];
    const urls = recordEventQueries();
    renderRoute('/events?tag=1');
    await rows();

    const user = userEvent.setup();
    await openFilters(user);
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('tag_id')).toBe('1'));
    await user.click(screen.getByRole('button', { name: 'Tag 1 active' }));
    // Tag counts ride along in the option label.
    expect(screen.getByRole('checkbox', { name: 'Important (3)' })).toBeChecked();
    // A second tag ORs in, as legacy's multi-select does.
    await user.click(screen.getByRole('checkbox', { name: /^Review/ }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('tag_id')).toBe('1,2'));
  });

  it('offers No Tag and Any Tag, each on its own', async () => {
    db.tags = [makeTag({ id: 1, name: 'Important' })];
    const urls = recordEventQueries();
    const { router } = renderRoute('/events?tag=1');
    await rows();

    const user = userEvent.setup();
    await openFilters(user);
    await user.click(screen.getByRole('button', { name: 'Tag 1 active' }));
    await user.click(screen.getByRole('checkbox', { name: 'No Tag' }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ tag: 'none' }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('tag_id')).toBe('none'));
    expect(screen.getByRole('checkbox', { name: /^Important/ })).not.toBeChecked();

    await user.click(screen.getByRole('checkbox', { name: 'Any Tag' }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('tag_id')).toBe('any'));
    expect(screen.getByRole('checkbox', { name: 'No Tag' })).not.toBeChecked();
  });

  it('runs a group filter through /filters/preview with the group monitors', async () => {
    db.groupMonitors = [
      makeGroupMonitor({ id: 1, group_id: 1, monitor_id: 1 }),
      makeGroupMonitor({ id: 2, group_id: 1, monitor_id: 2 }),
      makeGroupMonitor({ id: 3, group_id: 2, monitor_id: 2 }),
    ];
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/v3/filters/preview', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(paginated(db.events));
      }),
    );

    renderRoute('/events?group=1&archived=false');
    await rows();

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toEqual({
      where: {
        match: 'all',
        rules: [
          { field: 'monitor_id', op: 'in', value: [1, 2] },
          { field: 'archived', op: 'eq', value: 0 },
        ],
      },
      sort: { field: 'start_time', dir: 'asc' },
    });
  });

  it('shows nothing for a group with no monitors, without calling the API', async () => {
    db.groupMonitors = [];
    let previewed = 0;
    server.use(
      http.post('/api/v3/filters/preview', () => {
        previewed += 1;
        return HttpResponse.json(paginated([]));
      }),
    );

    renderRoute('/events?group=1');
    expect(await screen.findByText('No events found')).toBeVisible();
    expect(screen.getByText('Showing 0 of 0 events')).toBeVisible();
    expect(previewed).toBe(0);
  });

  it('seeds the saved-filter link with the active conditions', async () => {
    renderRoute('/events?monitor_id=2&archived=true&notes=van');
    // No event on this page has "van" in its notes, so the list is empty —
    // the seeded link is built from the URL, not from the rows.
    await screen.findByText('No events found');
    await openFilters(userEvent.setup());

    const link = screen.getByRole('link', { name: 'Save these conditions as a filter' });
    const href = link.getAttribute('href')!;
    const url = new URL(href, 'http://localhost');
    expect(url.pathname).toBe('/filters');

    // The router serialises the search value, so the param is a JSON string
    // that itself holds the JSON terms array.
    let terms: unknown = url.searchParams.get('terms');
    while (typeof terms === 'string') terms = JSON.parse(terms);

    expect(terms).toEqual([
      { obr: '0', attr: 'MonitorId', op: '=', val: '2', cbr: '0' },
      { cnj: 'and', obr: '0', attr: 'Notes', op: 'LIKE', val: 'van', cbr: '0' },
      { cnj: 'and', obr: '0', attr: 'Archived', op: '=', val: '1', cbr: '0' },
    ]);
  });

  /* ------------------------------------------------------------------ */
  /*  UI → URL                                                          */
  /* ------------------------------------------------------------------ */

  it('writes the monitor, cause, tag and group filters back to the URL', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    await pickMonitors(user, 'Driveway');
    await waitFor(() => expect(router.state.location.search).toEqual({ monitor_id: 2 }));

    await openFilters(user);
    await user.type(screen.getByRole('combobox', { name: 'Cause' }), 'Forced Web');
    await waitFor(
      () => expect(router.state.location.search).toEqual({ monitor_id: 2, cause: 'Forced Web' }),
      { timeout: 3000 },
    );

    await user.click(screen.getByRole('button', { name: 'Tag All Tags' }));
    await user.click(screen.getByRole('checkbox', { name: /^Important/ }));
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ tag: 1 }),
    );

    await user.click(screen.getByRole('button', { name: 'Group All Groups' }));
    await user.click(screen.getByRole('checkbox', { name: 'Outdoor' }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ group: 1 }));

    // Unticking each chip (and an empty Cause box) removes the param again.
    await user.click(screen.getByRole('checkbox', { name: 'Outdoor' }));
    await user.click(screen.getByRole('button', { name: 'Tag 1 active' }));
    await user.click(screen.getByRole('checkbox', { name: /^Important/ }));
    await user.clear(screen.getByRole('combobox', { name: 'Cause' }));
    await user.keyboard('{Escape}');
    await pickMonitors(user, 'Driveway');
    await waitFor(() => expect(router.state.location.search).toEqual({}), { timeout: 3000 });
  });

  it('picks several monitors and lists them through /filters/preview', async () => {
    const user = userEvent.setup();
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/v3/filters/preview', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(paginated(db.events));
      }),
    );
    const { router } = renderRoute('/events');
    await rows();

    await pickMonitors(user, 'Front Door', 'Driveway');

    // Both ids ride in the URL, as an array — one id would be a bare number.
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ monitor_id: [1, 2] }));
    expect(monitorChip()).toHaveAccessibleName(/2 active/);

    // …and several monitors can only be listed through the preview route.
    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({
      where: {
        match: 'all',
        // Alongside the page's default last-hour bound.
        rules: expect.arrayContaining([{ field: 'monitor_id', op: 'in', value: [1, 2] }]),
      },
    });
  });

  it('cycles the archived toggle through the URL', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    await user.click(screen.getByRole('button', { name: 'Archived' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ archived: true }));

    await user.click(screen.getByRole('button', { name: 'Unarchived' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ archived: false }));

    await user.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('toggles sort field and direction from the sort bar', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    // start_time / ascending is the default from ZM_WEB_EVENT_SORT_*.
    expect(screen.getByRole('button', { name: 'Start, sorted ascending' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Sort by Max score' }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ sort: 'max_score', dir: 'asc' }),
    );

    // Same field again flips the direction.
    await user.click(screen.getByRole('button', { name: 'Max score, sorted ascending' }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ sort: 'max_score', dir: 'desc' }),
    );
  });

  it('offers the sort fields zm-api#20 added and sends them to the API', async () => {
    const urls = recordEventQueries();
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    // The table sorts by the columns it shows; `notes` has no column, so it
    // is reachable through the URL (`?sort=notes`) rather than a header.
    for (const [label, field] of [
      ['Name', 'name'], ['Cause', 'cause'], ['Monitor', 'monitor_id'],
      ['Frames', 'frames'],
    ] as const) {
      await user.click(screen.getByRole('button', { name: `Sort by ${label}` }));
      await waitFor(() => expect(router.state.location.search).toMatchObject({ sort: field }));
      await waitFor(() => expect(urls.at(-1)!.searchParams.get('sort')).toBe(field));
    }
  });

  it('debounces the free-text boxes into the URL', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    await user.type(screen.getByRole('searchbox', { name: 'Search events' }), 'Event-102');
    await waitFor(
      () => expect(router.state.location.search).toMatchObject({ q: 'Event-102' }),
      { timeout: 3000 },
    );

    await openFilters(user);
    await user.click(screen.getByRole('button', { name: 'Event Type Any' }));
    await user.click(screen.getByRole('checkbox', { name: 'Motion' }));
    await waitFor(
      () => expect(router.state.location.search).toMatchObject({ q: 'Event-102', notes: 'Motion' }),
      { timeout: 3000 },
    );
  });

  it('writes the date bounds and the page size, then resets everything', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    await openFilters(user);
    const after = screen.getByLabelText('Events starting after');
    await user.clear(after);
    await user.type(after, '2026-08-01T09:30');
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ start: '2026-08-01T09:30' }),
    );

    await user.type(screen.getByLabelText('Events starting before'), '2026-08-02T18:00');
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ end: '2026-08-02T18:00' }),
    );

    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    await user.keyboard('{Escape}');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Events per page' }), '50');
    await waitFor(() => expect(router.state.location.search).toMatchObject({ page_size: 50 }));
    // Reset cleared the filters; the page size set afterwards survives.
    await waitFor(() => expect(router.state.location.search).toEqual({ page_size: 50 }));
    expect(screen.queryByTestId('default-hour-hint')).toBeNull();
  });

  it('refetches on demand', async () => {
    const urls = recordEventQueries();
    const user = userEvent.setup();
    renderRoute('/events');
    await rows();
    await waitFor(() => expect(urls).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: 'Refresh events' }));
    await waitFor(() => expect(urls.length).toBeGreaterThan(1));
  });

  /* ------------------------------------------------------------------ */
  /*  Paging                                                            */
  /* ------------------------------------------------------------------ */

  it('pages through the URL and keeps the pager in step', async () => {
    const urls = recordEventQueries((rows) => paginated(rows, { total: 75, per_page: 25 }));
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Go to page 1' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(screen.getByRole('button', { name: 'Go to page 2' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ page: 2 }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('page')).toBe('2'));

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ page: 3 }));
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ page: 2 }));

    // Page 1 is the default, so it leaves the URL rather than being written.
    await user.click(screen.getByRole('button', { name: 'Go to page 1' }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('jumps to a page from the numeric box and ignores out-of-range values', async () => {
    recordEventQueries((rows) => paginated(rows, { total: 75, per_page: 25 }));
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    // The pager unmounts while the next page is in flight, so re-query it.
    const jump = () => screen.getByRole('spinbutton', { name: 'Jump to page' });
    expect(jump()).toHaveValue(1);

    await user.clear(jump());
    await user.type(jump(), '3');
    await user.click(screen.getByRole('button', { name: 'Go' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ page: 3 }));
    await waitFor(() => expect(jump()).toHaveValue(3));

    // 9 is past the last page — the box snaps back and the URL is untouched.
    await user.clear(jump());
    await user.type(jump(), '9');
    await user.click(screen.getByRole('button', { name: 'Go' }));
    expect(jump()).toHaveValue(3);
    expect(router.state.location.search).toEqual({ page: 3 });
  });

  it('slides the five-page window around the current page', async () => {
    recordEventQueries((rows) => paginated(rows, { total: 250, per_page: 25 }));
    const user = userEvent.setup();
    const { router } = renderRoute('/events?page=5');
    await rows();

    // Middle of a ten-page set: the window centres on the current page.
    expect(
      screen.getAllByRole('button', { name: /^Go to page / })
        .map((b) => b.textContent),
    ).toEqual(['3', '4', '5', '6', '7']);
    expect(screen.getByText('of 10')).toBeVisible();

    // Near the end it pins to the last five instead of running past 10.
    await user.click(screen.getByRole('button', { name: 'Go to page 7' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ page: 7 }));
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /^Go to page / })
          .map((b) => b.textContent),
      ).toEqual(['5', '6', '7', '8', '9']),
    );

    await user.click(screen.getByRole('button', { name: 'Go to page 9' }));
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /^Go to page / })
          .map((b) => b.textContent),
      ).toEqual(['6', '7', '8', '9', '10']),
    );
  });

  it('hides the pager when everything fits on one page', async () => {
    renderRoute('/events');
    await rows();
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Jump to page' })).toBeNull();
  });

  /* ------------------------------------------------------------------ */
  /*  Selection, bulk mutations and permissions                         */
  /* ------------------------------------------------------------------ */

  it('keeps the bulk bar hidden until a row is selected', async () => {
    const user = userEvent.setup();
    renderRoute('/events');
    await rows();

    expect(screen.queryByRole('region', { name: 'Bulk event actions' })).toBeNull();

    await user.click(row(101).getByRole('checkbox', { name: /^Select event/ }));
    const bar = within(screen.getByRole('region', { name: 'Bulk event actions' }));
    expect(bar.getByText('1 selected')).toBeVisible();
    // A checkbox announces its own state, so the label stays constant.
    expect(row(101).getByRole('checkbox', { name: /^Select event/ })).toBeChecked();

    await user.click(bar.getByRole('button', { name: 'Clear selection' }));
    expect(screen.queryByRole('region', { name: 'Bulk event actions' })).toBeNull();
  });

  it('selects a row when the row itself is clicked', async () => {
    const user = userEvent.setup();
    renderRoute('/events');
    await rows();

    // Legacy's `data-click-to-select`: the row, not just the checkbox.
    await user.click(row(101).getAllByRole('cell').at(-2)!);
    expect(row(101).getByRole('checkbox', { name: /^Select event/ })).toBeChecked();

    // A second click on the same cell clears it again.
    await user.click(row(101).getAllByRole('cell').at(-2)!);
    expect(row(101).getByRole('checkbox', { name: /^Select event/ })).not.toBeChecked();
  });

  it('flags an emailed event under its name', async () => {
    db.events = [makeEvent({ id: 101, monitor_id: 1, emailed: 1 })];
    renderRoute('/events');
    await rows();
    expect(row(101).getByLabelText('Emailed')).toBeInTheDocument();
  });

  it('archives the selection one PATCH at a time', async () => {
    const user = userEvent.setup();
    const seen: Array<{ id: string; body: unknown }> = [];
    server.use(
      http.patch('/api/v3/events/:id', async ({ request, params }) => {
        seen.push({ id: String(params.id), body: await request.json() });
        return HttpResponse.json(makeEvent({ id: Number(params.id), archived: 1 }));
      }),
    );

    renderRoute('/events');
    await rows();
    await user.click(row(101).getByRole('checkbox', { name: /^Select event/ }));
    await user.click(row(103).getByRole('checkbox', { name: /^Select event/ }));

    const bar = within(screen.getByRole('region', { name: 'Bulk event actions' }));
    expect(bar.getByText('2 selected')).toBeVisible();
    await user.click(bar.getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(seen).toHaveLength(2));
    expect(seen).toEqual([
      { id: '101', body: { archived: true } },
      { id: '103', body: { archived: true } },
    ]);
    // A clean run clears the selection and puts the bar away.
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Bulk event actions' })).toBeNull(),
    );
  });

  it('unarchives with archived:false', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/v3/events/:id', async ({ request, params }) => {
        bodies.push(await request.json());
        return HttpResponse.json(makeEvent({ id: Number(params.id) }));
      }),
    );

    renderRoute('/events');
    await rows();
    await user.click(row(102).getByRole('checkbox', { name: /^Select event/ }));
    await user.click(
      within(screen.getByRole('region', { name: 'Bulk event actions' }))
        .getByRole('button', { name: 'Unarchive' }),
    );
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Unarchive' }));

    await waitFor(() => expect(bodies).toEqual([{ archived: false }]));
  });

  it('deletes the selection after confirming', async () => {
    const user = userEvent.setup();
    const deleted: string[] = [];
    server.use(
      http.delete('/api/v3/events/:id', ({ params }) => {
        deleted.push(String(params.id));
        db.events = db.events.filter((e) => e.id !== Number(params.id));
        return HttpResponse.json({ message: 'deleted' });
      }),
    );

    renderRoute('/events');
    await rows();
    await user.click(row(101).getByRole('checkbox', { name: /^Select event/ }));
    await user.click(
      within(screen.getByRole('region', { name: 'Bulk event actions' }))
        .getByRole('button', { name: 'Delete' }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Delete Confirmation' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleted).toEqual(['101']));
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Download video for event 101' })).toBeNull(),
    );
  });

  it('does not delete when the confirm is dismissed', async () => {
    const user = userEvent.setup();
    let deletes = 0;
    server.use(
      http.delete('/api/v3/events/:id', () => {
        deletes += 1;
        return HttpResponse.json({ message: 'deleted' });
      }),
    );

    renderRoute('/events');
    await rows();
    await user.click(row(101).getByRole('checkbox', { name: /^Select event/ }));
    await user.click(
      within(screen.getByRole('region', { name: 'Bulk event actions' }))
        .getByRole('button', { name: 'Delete' }),
    );
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect(deletes).toBe(0);
    expect(screen.getByRole('region', { name: 'Bulk event actions' })).toBeVisible();
  });

  it('reports the ids a bulk action could not update', async () => {
    const user = userEvent.setup();
    server.use(
      http.patch('/api/v3/events/:id', () =>
        HttpResponse.json({ error_message: 'event is locked' }, { status: 409 }),
      ),
    );

    renderRoute('/events');
    await rows();
    await user.click(row(101).getByRole('checkbox', { name: /^Select event/ }));
    await user.click(
      within(screen.getByRole('region', { name: 'Bulk event actions' }))
        .getByRole('button', { name: 'Archive' }),
    );

    const failures = await screen.findByTestId('bulk-failures');
    expect(failures).toHaveTextContent('Archive: 0 of 1 succeeded');
    expect(failures).toHaveTextContent('#101');
  });

  it('PATCHes only the fields the bulk edit form filled in', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/v3/events/:id', async ({ request, params }) => {
        bodies.push(await request.json());
        return HttpResponse.json(makeEvent({ id: Number(params.id) }));
      }),
    );

    renderRoute('/events');
    await rows();
    await user.click(row(101).getByRole('checkbox', { name: /^Select event/ }));
    await user.click(
      within(screen.getByRole('region', { name: 'Bulk event actions' }))
        .getByRole('button', { name: 'Edit' }),
    );

    const form = screen.getByTestId('event-edit-form');
    await user.type(within(form).getByRole('textbox', { name: 'Event cause' }), 'Manual');
    await user.click(within(form).getByRole('radio', { name: 'Archive' }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(bodies).toEqual([{ cause: 'Manual', archived: true }]));
  });

  it('hides every editing action from a view-only operator', async () => {
    const user = userEvent.setup();
    renderRoute('/events', { perms: { events: 'View' } });
    await rows();

    await user.click(row(101).getByRole('checkbox', { name: /^Select event/ }));
    const bar = within(screen.getByRole('region', { name: 'Bulk event actions' }));

    // Read-only actions stay.
    expect(bar.getByRole('button', { name: 'View' })).toBeVisible();
    expect(bar.getByRole('button', { name: 'Download' })).toBeVisible();
    // Everything that writes is gone.
    expect(bar.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(bar.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(bar.queryByRole('button', { name: 'Unarchive' })).toBeNull();
    expect(bar.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('opens the first selected event from the bulk View button', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/events');
    await rows();

    await user.click(row(103).getByRole('checkbox', { name: /^Select event/ }));
    await user.click(
      within(screen.getByRole('region', { name: 'Bulk event actions' }))
        .getByRole('button', { name: 'View' }),
    );

    await waitFor(() => expect(router.state.location.pathname).toBe('/events/103'));
  });

  /* ------------------------------------------------------------------ */
  /*  Columns and export                                                */
  /* ------------------------------------------------------------------ */

  it('exports the visible page as JSON from the six-format menu', async () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:zm');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const user = userEvent.setup();

    renderRoute('/events');
    await rows();
    await user.click(screen.getByRole('button', { name: 'Export data' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
    await user.click(screen.getByRole('menuitem', { name: 'JSON' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0];
    const json = JSON.parse(await blob.text());
    expect(json.data[0]).toMatchObject({ Name: 'Event-101' });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:zm');
  });

  it('exports the time and size cells as the table shows them, not ISO and bytes', async () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:zm');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    server.use(http.get('/api/v3/events', () => HttpResponse.json(paginated([
      makeEvent({
        id: 101, monitor_id: 1, name: 'Event-101',
        start_date_time: '2026-08-21T12:00:00Z', end_date_time: '2026-08-21T12:00:30Z', disk_space: 596_010_598,
        length: 350,
      }),
    ]))));
    const user = userEvent.setup();

    renderRoute('/events');
    await rows();
    const cells = row(101).getAllByRole('cell').map((c) => c.textContent ?? '');
    const shownTime = cells.find((c) => /\d{2}:\d{2}/.test(c) && !c.includes('T12:00:00Z'));
    const shownSize = cells.find((c) => /\d (MB|MiB)$/.test(c));
    expect(shownTime).toBeDefined();
    expect(shownSize).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Export data' }));
    await user.click(screen.getByRole('menuitem', { name: 'CSV' }));
    const csv = await createObjectURL.mock.calls[0][0].text();
    expect(csv).toContain(shownTime!);
    expect(csv).toContain(shownSize!);
    // Duration as the table shows it (5:50), not the classic HH:MM:SS.
    expect(cells).toContain('5:50');
    expect(csv).toContain(',5:50,');
    expect(csv).not.toContain('00:05:50');
    expect(csv).not.toContain('2026-08-21T12:00:00Z');
    expect(csv).not.toContain('596010598');
  });

  /* ------------------------------------------------------------------ */
  /*  Double-click and remembered terms                                 */
  /* ------------------------------------------------------------------ */

  it('opens an event on a row double-click, with the list context', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/events?sort=id&dir=desc');
    await rows();

    await user.dblClick(row(102).getByText('Event-102').closest('td')!.previousElementSibling!);
    await waitFor(() => expect(router.state.location.pathname).toBe('/events/102'));
    expect(router.state.location.search).toMatchObject({ sort: 'id', dir: 'desc' });
  });

  it('brings the picked monitor back on the next visit, in the URL, with one request', async () => {
    const user = userEvent.setup();
    const first = renderRoute('/events');
    await rows();
    await pickMonitors(user, 'Driveway');
    await waitFor(() => expect(first.router.state.location.search).toEqual({ monitor_id: 2 }));
    first.unmount();

    const urls = recordEventQueries();
    const { router } = renderRoute('/events');
    await waitFor(() => expect(router.state.location.search).toEqual({ monitor_id: 2 }));
    await waitFor(() => expect(urls.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(urls.map((u) => u.searchParams.get('monitor_id'))).toEqual(['2']);
    expect(monitorChip()).toHaveAccessibleName('Monitor 1 active');
  });

  it('lets a link with a term win over the remembered ones', async () => {
    useEventsStripStore.getState().save({ monitor_id: 2 });
    const urls = recordEventQueries();
    const { router } = renderRoute('/events?monitor_id=1');
    await rows();
    expect(router.state.location.search).toEqual({ monitor_id: 1 });
    expect(urls.map((u) => u.searchParams.get('monitor_id'))).toEqual(['1']);
    expect(useEventsStripStore.getState().terms).toEqual({ monitor_id: 2 });
  });

  it('fills the strip from a filter\'s terms and keeps the filter\'s name', async () => {
    db.filters = [makeFilter({ id: 7, name: 'Back door', query_json: JSON.stringify({ terms: [{ attr: 'MonitorId', op: '=', val: '2' }] }) })];
    const urls = recordEventQueries();
    const { router } = renderRoute('/events?filter_id=7');
    expect(await screen.findByText('Matches of filter Back door')).toBeVisible();
    await waitFor(() => expect(monitorChip()).toHaveAccessibleName('Monitor 1 active'));
    await waitFor(() => expect(urls.map((u) => u.searchParams.get('monitor_id'))).toEqual(['2']));
    expect(screen.queryByRole('button', { name: 'Back to the filter bar' })).toBeNull();

    // The first edit turns the terms into the strip's own values.
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Archived' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ monitor_id: 2, archived: true }));
    expect(screen.queryByText('Matches of filter Back door')).toBeNull();
  });

  it('keeps the banner for terms the strip has no control for', async () => {
    const terms = JSON.stringify([{ attr: 'MonitorId', op: '!=', val: '2' }]);
    renderRoute(`/events?terms=${encodeURIComponent(terms)}`);
    expect(await screen.findByTestId('events-terms-banner')).toHaveTextContent('Monitor Id not equal to 2');
    expect(screen.queryByRole('button', { name: /^Monitor / })).toBeNull();
    await rows();
  });

  it('switches paging off and on, and offers All', async () => {
    const urls = recordEventQueries();
    const user = userEvent.setup();
    const { router } = renderRoute('/events?page_size=50');
    await rows();
    const perPage = screen.getByRole('combobox', { name: 'Events per page' });
    expect(within(perPage).getAllByRole('option').at(-1)).toHaveTextContent('All');

    const toggle = screen.getByRole('button', { name: 'Show all rows' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    await waitFor(() => expect(router.state.location.search).toMatchObject({ page_size: 0 }));
    await waitFor(() => expect(urls.at(-1)!.searchParams.get('page_size')).toBe('1000'));
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await user.click(toggle);
    await waitFor(() => expect(router.state.location.search).toMatchObject({ page_size: 50 }));
  });

  it('puts the list in fullscreen', async () => {
    const request = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.requestFullscreen = request;
    renderRoute('/events');
    await rows();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Fullscreen' }));
    expect(request).toHaveBeenCalledTimes(1);
    expect((request.mock.contexts[0] as HTMLElement).contains(screen.getByRole('table'))).toBe(true);
  });

  it('opens the event preview from the thumbnail on hover', async () => {
    renderRoute('/events');
    await rows();
    await userEvent.setup().hover(await screen.findByTestId('event-thumb-101'));
    expect(await screen.findByTestId('event-thumb-video-101')).toHaveAttribute(
      'src', expect.stringContaining('/events/101/stream/video.mp4'),
    );
  });

  it('opens the column chooser from the toolbar', async () => {
    const user = userEvent.setup();
    renderRoute('/events');
    await rows();

    const columns = screen.getByRole('button', { name: /^Columns/ });
    expect(columns).toHaveAttribute('aria-expanded', 'false');
    await user.click(columns);
    expect(columns).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu')).toBeVisible();
  });
});
