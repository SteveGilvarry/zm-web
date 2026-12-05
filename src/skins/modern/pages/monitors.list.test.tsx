/**
 * Monitors list (`/monitors`) in the modern skin, through the real router.
 *
 * The page splits in two: `MonitorsListLayout` owns the chrome (search,
 * status filter, add / refresh / view toggle, columns, count line, empty +
 * error states, page size, pagination, the Add dialog) and
 * `monitors.list.tsx` renders the table or the cards inside it. Both are
 * exercised here from the URL down.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';

import { renderRoute } from '@/test/renderRoute';
import { db, server, setupMockServer } from '@/test/msw/server';
import { makeMonitor, paginated } from '@/test/fixtures';
import { useMonitorsTableStore } from '@/features/monitors/monitorsTable';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import type { Monitor } from '@/types';

setupMockServer();

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  useMonitorsTableStore.getState().resetAll();
  useMonitorFilterStore.getState().reset();
});

async function renderList(path = '/monitors', options?: Parameters<typeof renderRoute>[1]) {
  const rendered = renderRoute(path, options);
  expect((await screen.findAllByRole('heading', { name: /^Monitors$/ })).length)
    .toBeGreaterThan(0);
  return rendered;
}

/** The table row or grid card for a monitor, found by its watch-page link. */
async function tile(id: number): Promise<HTMLElement> {
  return await waitFor(() => {
    const link = document.querySelector(`a[href="/monitors/${id}"]`);
    if (!link) throw new Error(`no tile for monitor ${id}`);
    return (link.closest('tr') ?? link) as HTMLElement;
  });
}

/** Monitor ids in table order. */
function tableIds(): number[] {
  return [...document.querySelectorAll('tbody tr[data-monitor-id]')]
    .map((tr) => Number(tr.getAttribute('data-monitor-id')));
}

/** Render straight into the grid of cards. */
async function renderGrid() {
  useMonitorsTableStore.getState().setViewMode('grid');
  return renderList();
}

describe('Monitors list — renders with data', () => {
  it('shows a card per monitor with its capture mode and runtime', async () => {
    await renderGrid();

    const frontDoor = await tile(1);
    expect(within(frontDoor).getByText('Front Door')).toBeInTheDocument();
    expect(within(frontDoor).getByText('#1')).toBeInTheDocument();
    // capturing: 'Always' + a Connected status row at 15 fps.
    expect(within(frontDoor).getByText('Always')).toBeInTheDocument();
    expect(within(frontDoor).getByText('Connected · 15.0 fps')).toBeInTheDocument();

    const driveway = await tile(2);
    expect(within(driveway).getByText('Driveway')).toBeInTheDocument();
    expect(within(driveway).getByText('NotRunning · 0.0 fps')).toBeInTheDocument();
  });

  it('counts what is shown against what was loaded', async () => {
    await renderList();
    expect(await screen.findByText('Showing 1 to 2 of 2 monitors')).toBeInTheDocument();
  });

  it('opens on the table and switches to the grid and back', async () => {
    const user = userEvent.setup();
    await renderList();
    const row = await tile(1);

    expect(screen.getByRole('button', { name: 'Table view' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(row).getByText('camera.local')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Grid view' }));
    expect(screen.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(await tile(1)).getByText('#1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Columns/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Table view' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('labels a non-capturing monitor Inactive', async () => {
    db.monitors = [makeMonitor({ id: 7, name: 'Shed', capturing: 'None' })];
    await renderList();

    const row = await tile(7);
    expect(within(row).getByText('Inactive')).toBeInTheDocument();
    expect(within(row).getByText('None')).toBeInTheDocument();
  });

  it('labels On Demand capture and passes an unknown mode through', async () => {
    db.monitors = [
      makeMonitor({ id: 3, name: 'Gate', capturing: 'Ondemand' }),
      // A capture mode this build has never heard of — the label falls back
      // to the raw wire value rather than blanking the badge.
      makeMonitor({ id: 4, name: 'Odd', capturing: 'Sometimes' as Monitor['capturing'] }),
    ];
    await renderGrid();

    expect(within(await tile(3)).getByText('On Demand')).toBeInTheDocument();
    expect(within(await tile(4)).getByText('Sometimes')).toBeInTheDocument();
  });

  it('falls back to the resolution when a capturing monitor has no runtime row', async () => {
    // No /monitor-status row for id 5: the card cannot show fps, so it shows
    // the configured resolution instead, and the row says just "Active".
    db.monitors = [makeMonitor({ id: 5, name: 'Attic' })];
    db.monitorStatuses = [];
    const user = userEvent.setup();
    await renderGrid();

    expect(within(await tile(5)).getByText('1920x1080')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Table view' }));
    expect(within(await tile(5)).getByText('Active')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Grid view' }));
    expect(screen.getByRole('button', { name: 'Grid view' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(await tile(5)).getByText('1920x1080')).toBeInTheDocument();
  });

  it('flags monitors with an open live session', async () => {
    server.use(http.get('/api/v3/live/sessions', () => HttpResponse.json([2])));
    await renderList();

    const row = await tile(2);
    await waitFor(() => expect(within(row).getByText('Streaming')).toBeInTheDocument());
    expect(within(await tile(1)).queryByText('Streaming')).not.toBeInTheDocument();
  });
});

describe('Monitors list — filters', () => {
  it('filters by name as the operator types', async () => {
    const user = userEvent.setup();
    await renderList();
    await tile(1);

    await user.type(screen.getByRole('searchbox', { name: 'Search monitors' }), 'drive');

    await waitFor(() => expect(screen.getByText('Showing 1 to 1 of 1 monitor')).toBeInTheDocument());
    expect(screen.getByText('(2 total)')).toBeInTheDocument();
    expect(document.querySelector('a[href="/monitors/2"]')).not.toBeNull();
    expect(document.querySelector('a[href="/monitors/1"]')).toBeNull();
  });

  it('filters by status and says so when nothing survives', async () => {
    const user = userEvent.setup();
    await renderList();
    await tile(1);

    const group = screen.getByRole('group', { name: 'Status filter' });
    await user.click(within(group).getByRole('button', { name: 'Inactive' }));

    expect(within(group).getByRole('button', { name: 'Inactive' }))
      .toHaveAttribute('aria-pressed', 'true');
    // Both seeded monitors capture Always, so "inactive" empties the list.
    expect(await screen.findByText('Try adjusting your filters')).toBeInTheDocument();

    await user.click(within(group).getByRole('button', { name: 'Streaming' }));
    expect(await screen.findByText('Try adjusting your filters')).toBeInTheDocument();

    await user.click(within(group).getByRole('button', { name: 'All' }));
    expect(await tile(1)).toBeInTheDocument();
  });

  it('keeps search, status and view mode out of the URL', async () => {
    // Only `?new=` round-trips today; the rest is browser state, so a
    // filtered list cannot be shared as a link. Asserted so the day that
    // changes, this test changes with it.
    const user = userEvent.setup();
    const { router } = await renderList();
    await tile(1);

    await user.type(screen.getByRole('searchbox', { name: 'Search monitors' }), 'drive');
    await user.click(screen.getByRole('button', { name: 'Grid view' }));

    expect(router.state.location.pathname).toBe('/monitors');
    expect(router.state.location.search).toEqual({});
  });
});

describe('Monitors list — empty and error states', () => {
  it('says so when the fleet is empty', async () => {
    db.monitors = [];
    await renderList();

    expect(await screen.findByText('No monitors found')).toBeInTheDocument();
    expect(screen.getByText('Showing 0 to 0 of 0 monitors')).toBeInTheDocument();
  });

  it('surfaces a 500 with a retry that refetches', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v3/monitors', () => {
        calls += 1;
        return HttpResponse.json({ error_message: 'boom', code: 500 }, { status: 500 });
      }),
    );
    const user = userEvent.setup();
    await renderList();

    expect(await screen.findByText('Cannot reach the server.')).toBeInTheDocument();
    const before = calls;
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });

  it('refetches from the toolbar refresh button', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v3/monitors', () => {
        calls += 1;
        return HttpResponse.json(paginated(db.monitors, { total: db.monitors.length, per_page: 24 }));
      }),
    );
    const user = userEvent.setup();
    await renderList();
    await tile(1);

    const before = calls;
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });
});

describe('Monitors list — permissions', () => {
  it('hides Add monitor from a view-only grant', async () => {
    await renderList('/monitors', { perms: { monitors: 'View' } });
    await tile(1);

    expect(screen.queryByRole('button', { name: 'Add monitor' })).not.toBeInTheDocument();
    // The rest of the toolbar stays usable.
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });

  it('offers Add monitor to an editor', async () => {
    await renderList();
    await tile(1);
    expect(screen.getByRole('button', { name: 'Add monitor' })).toBeInTheDocument();
  });

  it('still renders the clone and delete actions for a view-only grant', async () => {
    // Known gap: only the Add button is behind <RequirePerm>. The per-card
    // clone / delete buttons are not gated, so a View-level operator can
    // still open the clone editor or fire the delete and get a 403 from the backend.
    await renderList('/monitors', { perms: { monitors: 'View' } });
    const card = await tile(1);

    expect(within(card).getByRole('button', { name: 'Clone Front Door' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Delete Front Door' })).toBeInTheDocument();
  });
});

describe('Monitors list — mutations', () => {
  it('Clone opens the editor prefilled from the source and saves nothing until Save', async () => {
    // Legacy console.js `cloneMonitor` goes to `?view=monitor&dupId=N`: the
    // editor, filled from the source, and no row until the operator saves.
    db.monitors = db.monitors.map((m) => (m.id === 1 ? { ...m, rtsp_stream_name: 'frontdoor' } : m));
    const posts: Record<string, unknown>[] = [];
    server.use(
      http.post('/api/v3/monitors', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        posts.push(body);
        const created = makeMonitor({ ...(body as Partial<Monitor>), id: 3 });
        db.monitors.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderList();
    const card = await tile(1);

    await user.click(within(card).getByRole('button', { name: 'Clone Front Door' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add monitor' });
    expect(within(dialog).getByText('Configuration cloned from Monitor: Front Door')).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Clone of Front Door');
    expect(posts).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: /Create monitor/i }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({
      name: 'Clone of Front Door',
      deleted: false,
      sequence: null,
      // Copied from the source rather than reset to the factory defaults.
      path: 'rtsp://camera.local:554/stream1',
      storage_id: 1,
      orientation: 'ROTATE_0',
      // Legacy monitor.php empties the stream name so the copy does not claim the source's.
      rtsp_stream_name: '',
    });
  });

  it('confirms before deleting, then DELETEs the monitor', async () => {
    const deleted: string[] = [];
    server.use(
      http.delete('/api/v3/monitors/:id', ({ params }) => {
        deleted.push(String(params.id));
        db.monitors = db.monitors.filter((m) => m.id !== Number(params.id));
        return HttpResponse.json({ message: 'deleted' });
      }),
    );
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    await renderList();
    const card = await tile(2);

    await user.click(within(card).getByRole('button', { name: 'Delete Driveway' }));

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('Driveway');
    await waitFor(() => expect(deleted).toEqual(['2']));
    expect(await screen.findByText('Monitor deleted')).toBeInTheDocument();
  });

  it('sends nothing when the delete confirmation is dismissed', async () => {
    const deleted: string[] = [];
    server.use(
      http.delete('/api/v3/monitors/:id', ({ params }) => {
        deleted.push(String(params.id));
        return HttpResponse.json({ message: 'deleted' });
      }),
    );
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    await renderList();
    const card = await tile(2);

    await user.click(within(card).getByRole('button', { name: 'Delete Driveway' }));

    expect(deleted).toEqual([]);
    expect(await tile(2)).toBeInTheDocument();
  });

  it('clones from a table row too, without POSTing', async () => {
    let posted = false;
    server.use(
      http.post('/api/v3/monitors', () => {
        posted = true;
        return HttpResponse.json(makeMonitor({ id: 3 }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderList();

    const row = await tile(2);
    await user.click(within(row).getByRole('button', { name: 'Clone Driveway' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add monitor' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Clone of Driveway');
    expect(posted).toBe(false);
  });

  it('deletes from a table row', async () => {
    const deleted: string[] = [];
    server.use(
      http.delete('/api/v3/monitors/:id', ({ params }) => {
        deleted.push(String(params.id));
        db.monitors = db.monitors.filter((m) => m.id !== Number(params.id));
        return HttpResponse.json({ message: 'deleted' });
      }),
    );
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    await renderList();

    await user.click(within(await tile(1)).getByRole('button', { name: 'Delete Front Door' }));
    await waitFor(() => expect(deleted).toEqual(['1']));
  });

  it('reports a source that cannot be read instead of opening an empty editor', async () => {
    server.use(
      http.get('/api/v3/monitors/1', () =>
        HttpResponse.json({ error_message: 'storage full', code: 500 }, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    await renderList();
    const card = await tile(1);

    await user.click(within(card).getByRole('button', { name: 'Clone Front Door' }));

    expect(await screen.findByText(/storage full/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Add monitor' })).not.toBeInTheDocument();
  });
});

describe('Monitors list — Add opens the full editor', () => {
  it('opens from ?new=true and reflects the param in the router', async () => {
    const { router } = await renderList('/monitors?new=true');

    expect(await screen.findByRole('dialog', { name: 'Add monitor' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ new: true });
  });

  it('accepts the legacy ?new=1 spelling', async () => {
    const { router } = await renderList('/monitors?new=1');

    expect(await screen.findByRole('dialog', { name: 'Add monitor' })).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ new: true });
  });

  it('stays closed without the param, opens from the toolbar and closes again', async () => {
    const user = userEvent.setup();
    const { router } = await renderList();
    await tile(1);

    expect(router.state.location.search).toEqual({});
    expect(screen.queryByRole('dialog', { name: 'Add monitor' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add monitor' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add monitor' });
    // Every tab of the editor, not a short form.
    expect(within(dialog).getByRole('button', { name: 'Buffers' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Add monitor' })).not.toBeInTheDocument(),
    );
  });

  it('starts from the legacy defaults and creates the monitor', async () => {
    let body: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/v3/monitors', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        const created = makeMonitor({ ...(body as Partial<Monitor>), id: 9 });
        db.monitors.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderList('/monitors?new=true');
    const dialog = await screen.findByRole('dialog', { name: 'Add monitor' });

    const maxId = Math.max(...db.monitors.map((m) => m.id));
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue(`Monitor-${maxId + 1}`);
    await user.clear(name);
    await user.type(name, 'Back Gate');
    // Legacy refuses an Ffmpeg monitor without a Source Path.
    await user.click(within(dialog).getByRole('button', { name: 'Source' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Source path' }), 'rtsp://10.0.0.7/live');
    await user.click(within(dialog).getByRole('button', { name: /Create monitor/i }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({
      name: 'Back Gate', type: 'Ffmpeg', path: 'rtsp://10.0.0.7/live', width: 1920, height: 1080, deleted: false,
      // The box's new-monitor buffers, not the row defaults.
      max_image_buffer_count: 121, pre_event_count: 5, image_buffer_count: 3,
    });
    expect(await screen.findByText('Monitor "Back Gate" created.')).toBeInTheDocument();
  });

  it('refuses to create without a name', async () => {
    let posted = false;
    server.use(
      http.post('/api/v3/monitors', () => {
        posted = true;
        return HttpResponse.json(makeMonitor({ id: 9 }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderList('/monitors?new=true');
    const dialog = await screen.findByRole('dialog', { name: 'Add monitor' });

    await user.clear(within(dialog).getByRole('textbox', { name: 'Name' }));
    await user.click(within(dialog).getByRole('button', { name: /Create monitor/i }));
    expect(await within(dialog).findByText('Fix the highlighted fields first.')).toBeInTheDocument();
    expect(within(dialog).getByText('Required.')).toBeInTheDocument();
    expect(posted).toBe(false);
  });

  it('rejects a zero resolution before it reaches the API', async () => {
    let posted = false;
    server.use(
      http.post('/api/v3/monitors', () => {
        posted = true;
        return HttpResponse.json(makeMonitor({ id: 9 }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    await renderList('/monitors?new=true');
    const dialog = await screen.findByRole('dialog', { name: 'Add monitor' });

    await user.click(within(dialog).getByRole('button', { name: 'Source' }));
    const width = within(dialog).getByRole('spinbutton', { name: 'Width (px)' });
    await user.clear(width);
    await user.type(width, '0');
    await user.click(within(dialog).getByRole('button', { name: /Create monitor/i }));

    expect(await within(dialog).findByText('Fix the highlighted fields first.')).toBeInTheDocument();
    expect(within(dialog).getByText('Width and height must be whole numbers of at least 1.')).toBeInTheDocument();
    expect(posted).toBe(false);
  });
});


describe('Monitors list — pages', () => {
  const fleet = (n: number) =>
    Array.from({ length: n }, (_, i) => makeMonitor({ id: i + 1, name: `Cam ${i + 1}`, sequence: i + 1 }));

  it('pages the whole fleet with legacy page sizes, All included', async () => {
    db.monitors = fleet(30);
    const user = userEvent.setup();
    await renderList();
    await tile(1);

    const size = screen.getByRole('combobox', { name: 'Monitors per page' });
    expect([...(size as HTMLSelectElement).options].map((o) => o.text))
      .toEqual(['10', '25', '50', '100', '200', 'All']);
    // ZM_WEB_EVENTS_PER_PAGE is not set in the mock config: 25.
    expect(size).toHaveValue('25');
    expect(tableIds()).toHaveLength(25);
    expect(screen.getByText('Showing 1 to 25 of 30 monitors')).toBeInTheDocument();

    const pager = () => screen.getByRole('navigation', { name: 'Pagination' });
    expect(within(pager()).getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await user.click(within(pager()).getByRole('button', { name: 'Page 2' }));
    expect(tableIds()).toEqual([26, 27, 28, 29, 30]);
    expect(within(pager()).getByRole('button', { name: 'Next page' })).toBeDisabled();
    await user.click(within(pager()).getByRole('button', { name: 'Previous page' }));
    expect(tableIds()[0]).toBe(1);
    await user.click(within(pager()).getByRole('button', { name: 'Next page' }));
    expect(tableIds()[0]).toBe(26);

    await user.selectOptions(size, '10');
    expect(tableIds()).toHaveLength(10);
    expect(screen.getByText('Showing 1 to 10 of 30 monitors')).toBeInTheDocument();

    await user.selectOptions(size, 'All');
    expect(tableIds()).toHaveLength(30);
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
  });

  it('slides the five-page window as the operator moves through a long fleet', async () => {
    db.monitors = fleet(100);
    useMonitorsTableStore.getState().setPageSize(10);
    const user = userEvent.setup();
    await renderList();
    await tile(1);

    const pager = () => screen.getByRole('navigation', { name: 'Pagination' });
    const pageNumbers = () =>
      within(pager())
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'))
        .filter((l): l is string => !!l && l.startsWith('Page '));

    expect(pageNumbers()).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5']);
    await user.click(within(pager()).getByRole('button', { name: 'Page 5' }));
    expect(pageNumbers()).toEqual(['Page 3', 'Page 4', 'Page 5', 'Page 6', 'Page 7']);
    await user.click(within(pager()).getByRole('button', { name: 'Page 7' }));
    await user.click(within(pager()).getByRole('button', { name: 'Page 9' }));
    expect(pageNumbers()).toEqual(['Page 6', 'Page 7', 'Page 8', 'Page 9', 'Page 10']);
  });

  it('hides the pager on a single page', async () => {
    await renderList();
    await tile(1);
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
  });

  it('loads every page of a fleet larger than one API page', async () => {
    const seen: string[] = [];
    const all = fleet(501);
    server.use(
      http.get('/api/v3/monitors', ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get('page') ?? 1);
        seen.push(String(page));
        const items = page === 1 ? all.slice(0, 500) : all.slice(500);
        return HttpResponse.json(paginated(items, { total: 501, per_page: 500, current_page: page, last_page: 2 }));
      }),
    );
    useMonitorsTableStore.getState().setPageSize(0);
    await renderList();
    await tile(501);
    expect(seen).toEqual(expect.arrayContaining(['1', '2']));
  });
});

describe('Monitors list — table', () => {
  beforeEach(() => {
    db.monitors = [
      makeMonitor({ id: 1, name: 'Front Door', sequence: 2, path: 'rtsp://10.0.0.5/live', zone_count: 2 }),
      makeMonitor({ id: 2, name: 'Driveway', sequence: 1, path: 'rtsp://192.0.2.1/zz', zone_count: 0 }),
      makeMonitor({ id: 3, name: 'Attic', sequence: 3, path: 'rtsp://10.0.0.9/live', zone_count: 1 }),
    ];
  });

  it('gives editors a checkbox column, and a click on the row ticks it', async () => {
    const user = userEvent.setup();
    await renderList();
    const row = await tile(1);

    const box = within(row).getByRole('checkbox', { name: 'Select Front Door' });
    expect(box).not.toBeChecked();
    // A click on a plain cell (the Function cell) selects the row, as legacy's does.
    await user.click(within(row).getByText('Always'));
    expect(box).toBeChecked();
    expect(row).toHaveAttribute('data-selected', 'true');
    const bar = screen.getByRole('toolbar', { name: 'Selected monitors' });
    expect(within(bar).getByText('1 selected')).toBeInTheDocument();

    // The box itself toggles once, not twice.
    await user.click(box);
    expect(box).not.toBeChecked();
    expect(screen.queryByRole('toolbar', { name: 'Selected monitors' })).not.toBeInTheDocument();
  });

  it('does not select when the name link or an action is clicked', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    await renderList();
    const row = await tile(2);
    await user.click(within(row).getByRole('button', { name: 'Delete Driveway' }));
    expect(within(row).getByRole('checkbox', { name: 'Select Driveway' })).not.toBeChecked();
  });

  it('ticks and clears the whole page from the header box', async () => {
    const user = userEvent.setup();
    await renderList();
    await tile(1);
    const all = screen.getByRole('checkbox', { name: 'Select all monitors on this page' });

    await user.click(within(await tile(3)).getByRole('checkbox', { name: 'Select Attic' }));
    expect((all as HTMLInputElement).indeterminate).toBe(true);
    await user.click(all);
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    expect(all).toBeChecked();
    await user.click(all);
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
  });

  it('has no checkbox column for a view-only grant', async () => {
    const user = userEvent.setup();
    await renderList('/monitors', { perms: { monitors: 'View' } });
    const row = await tile(1);
    expect(within(row).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(within(row).getByText('Always'));
    expect(screen.queryByRole('toolbar', { name: 'Selected monitors' })).not.toBeInTheDocument();
  });

  it('Select narrows the list to the checked rows through the Monitor filter', async () => {
    const user = userEvent.setup();
    await renderList();
    await user.click(within(await tile(1)).getByRole('checkbox', { name: 'Select Front Door' }));
    await user.click(within(await tile(3)).getByRole('checkbox', { name: 'Select Attic' }));

    await user.click(within(screen.getByRole('toolbar', { name: 'Selected monitors' })).getByRole('button', { name: 'Select' }));

    await waitFor(() => expect(tableIds()).toEqual([1, 3]));
    expect(useMonitorFilterStore.getState().monitorIds).toEqual([1, 3]);
    expect(screen.queryByRole('toolbar', { name: 'Selected monitors' })).not.toBeInTheDocument();
    // The Filters button carries the count, so the narrowing is never invisible.
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('2');
    expect(screen.getByText('(3 total)')).toBeInTheDocument();
  });

  it('clears the selection from the selection line', async () => {
    const user = userEvent.setup();
    await renderList();
    await user.click(within(await tile(1)).getByRole('checkbox', { name: 'Select Front Door' }));
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(within(await tile(1)).getByRole('checkbox', { name: 'Select Front Door' })).not.toBeChecked();
  });

  it('starts in sequence order, sorts on a header click, and resets', async () => {
    const user = userEvent.setup();
    await renderList();
    await tile(1);
    expect(tableIds()).toEqual([2, 1, 3]);
    const reset = screen.getByRole('button', { name: 'Reset to default sort order' });
    expect(reset).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(tableIds()).toEqual([3, 2, 1]);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');
    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(tableIds()).toEqual([1, 2, 3]);
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');

    await user.click(screen.getByRole('button', { name: 'Zones' }));
    expect(tableIds()).toEqual([2, 3, 1]);

    await user.click(reset);
    expect(tableIds()).toEqual([2, 1, 3]);
    expect(reset).toBeDisabled();
  });

  it('hides Manufacturer, Model and Sequence until the operator turns them on', async () => {
    server.use(
      http.get('/api/v3/manufacturers', () =>
        HttpResponse.json(paginated([{ id: 4, name: 'Axis' }], { total: 1, per_page: 500 }))),
    );
    db.monitors = db.monitors.map((m) => (m.id === 1 ? { ...m, manufacturer_id: 4 } : m));
    const user = userEvent.setup();
    await renderList();
    await tile(1);
    const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent?.trim()).filter(Boolean);
    expect(headers()).toEqual(['Id', 'Thumbnail', 'Name', 'Function', 'Source', 'Zones', 'Actions']);

    await user.click(screen.getByRole('button', { name: /^Columns/ }));
    const manufacturer = screen.getByRole('checkbox', { name: 'Manufacturer' });
    expect(manufacturer).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Model' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Sequence' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Name' })).toBeChecked();

    await user.click(manufacturer);
    await user.click(screen.getByRole('checkbox', { name: 'Sequence' }));
    await user.click(screen.getByRole('checkbox', { name: 'Thumbnail' }));
    expect(headers()).toEqual(['Id', 'Name', 'Manufacturer', 'Function', 'Source', 'Zones', 'Sequence', 'Actions']);
    expect(await within(await tile(1)).findByText('Axis')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset columns' }));
    expect(headers()).toEqual(['Id', 'Thumbnail', 'Name', 'Function', 'Source', 'Zones', 'Actions']);
  });

  it('searches the source and the path, not just the name', async () => {
    const user = userEvent.setup();
    await renderList();
    await tile(1);
    const box = screen.getByRole('searchbox', { name: 'Search monitors' });
    await user.type(box, '192.0.2');
    await waitFor(() => expect(tableIds()).toEqual([2]));
    await user.clear(box);
    await user.type(box, '/live');
    await waitFor(() => expect(tableIds()).toEqual([1, 3]));
  });

  it('keeps sort, page size, page, search and columns across a reload', async () => {
    const user = userEvent.setup();
    const first = await renderList();
    await tile(1);
    await user.click(screen.getByRole('button', { name: 'Name' }));
    await user.click(screen.getByRole('button', { name: 'Name' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Monitors per page' }), '50');
    await user.type(screen.getByRole('searchbox', { name: 'Search monitors' }), '10.0.0');
    await user.click(screen.getByRole('button', { name: /^Columns/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Zones' }));
    first.unmount();

    // What a reload reads back: the saved JSON, rehydrated.
    const saved = window.localStorage.getItem('zm-monitors-table');
    useMonitorsTableStore.getState().resetAll();
    window.localStorage.setItem('zm-monitors-table', saved!);
    await useMonitorsTableStore.persist.rehydrate();

    await renderList();
    await tile(1);
    expect(screen.getByRole('searchbox', { name: 'Search monitors' })).toHaveValue('10.0.0');
    expect(screen.getByRole('combobox', { name: 'Monitors per page' })).toHaveValue('50');
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.queryByRole('columnheader', { name: 'Zones' })).not.toBeInTheDocument();
    // "10.0.0": Front Door and Attic, name descending.
    expect(tableIds()).toEqual([1, 3]);
  });
});
