/**
 * Integration tests for the Console page (classic skin) — the legacy
 * `?view=console` table: the monitor rows and their cells, the verb toolbar
 * and what each verb sends to the backend, column visibility, search, the
 * filter row, paging and the footer totals.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { configListHandler } from '@/test/msw/handlers';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { renderWithProviders } from '@/test/render';
import { pickChosen, chosenChips } from '@/test/chosen';
import { useAuthStore } from '@/stores/auth';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { useMonitorFilterRowStore } from '@/stores/monitorFilterRow';
import { useConsoleColumnsStore } from '@/features/console/consoleColumns';
import { parseEventsSearch } from '@/features/events/eventsSearch';
import { useToastStore } from '@/components/common/toastStore';
import { useUiStore } from '@/stores/ui';

/* ---------------------------------------------------------------- router */

let mockSearch: Record<string, unknown> = {};
const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mockSearch,
  useNavigate: () => mockNavigate,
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
  items, total: items.length, per_page: 100, current_page: 1, last_page: 1, ...over,
});

const MONITORS = [
  {
    id: 1, name: 'Front Door', sequence: 1, capturing: 'Always', analysing: 'Always',
    recording: 'OnMotion', type: 'Ffmpeg', path: 'rtsp://10.0.0.11/h264', host: null,
    device: null, width: 1920, height: 1080, orientation: 'ROTATE_0', server_id: 1,
    storage_id: 1, manufacturer_id: 7, model_id: 9, zone_count: 2, onvif_event_listener: 0,
    enabled: 1, decoding_enabled: 1, method: 'system', function: 'Modect',
  },
  {
    id: 2, name: 'Driveway', sequence: 2, capturing: 'Always', analysing: 'None',
    recording: 'None', type: 'Ffmpeg', path: null, host: '10.0.0.12', device: null,
    width: 2560, height: 1440, orientation: 'ROTATE_90', server_id: null,
    storage_id: 1, manufacturer_id: null, model_id: null, zone_count: 1,
    onvif_event_listener: 0, enabled: 1, decoding_enabled: 1, method: 'system',
    function: 'Monitor',
  },
  {
    id: 3, name: 'Garage', sequence: 3, capturing: 'None', analysing: 'None',
    recording: 'None', type: 'Local', path: null, host: null, device: '/dev/video0',
    width: 640, height: 480, orientation: 'ROTATE_0', server_id: 1, storage_id: 1,
    manufacturer_id: null, model_id: null, zone_count: 0, onvif_event_listener: 0,
    enabled: 0, decoding_enabled: 0, method: 'system', function: 'None',
  },
];

const summary = (monitor_id: number, over: Record<string, number> = {}) => ({
  monitor_id,
  total_events: 0, total_event_disk_space: 0,
  hour_events: 0, hour_event_disk_space: 0,
  day_events: 0, day_event_disk_space: 0,
  week_events: 0, week_event_disk_space: 0,
  month_events: 0, month_event_disk_space: 0,
  archived_events: 0, archived_event_disk_space: 0,
  ...over,
});

const SUMMARIES = [
  summary(1, { total_events: 30, total_event_disk_space: 2_097_152, hour_events: 7, day_events: 12, archived_events: 3 }),
  summary(2, { total_events: 4, total_event_disk_space: 1_048_576, hour_events: 0, day_events: 1 }),
];

// Fresh stamps: a status row older than 90 s reads Offline, as in legacy.
const FRESH = new Date().toISOString();
const STATUSES = [
  { monitor_id: 1, status: 'Connected', capture_fps: '10.00', analysis_fps: '5.00', capture_bandwidth: 2048, updated_on: FRESH },
  { monitor_id: 2, status: 'Running', capture_fps: '0.00', analysis_fps: '0.00', capture_bandwidth: 0, updated_on: FRESH },
];

const DEFAULT_CONFIGS: Record<string, string> = {
  ZM_WEB_EVENTS_PER_PAGE: '25',
  ZM_WEB_LIST_THUMBS: '1',
  ZM_WEB_ID_ON_CONSOLE: '1',
};

/* ---------------------------------------------------------------- server */

const server = setupServer();

/** Everything that hit the backend during a test, as `METHOD /path`. */
let calls: Array<{ method: string; path: string; body?: unknown }> = [];

interface StubOptions {
  monitors?: unknown[];
  summaries?: unknown[];
  statuses?: unknown[];
  servers?: unknown[];
  storage?: unknown[];
  configs?: Record<string, string>;
}

function stub(options: StubOptions = {}) {
  const {
    monitors = MONITORS, summaries = SUMMARIES, statuses = STATUSES,
    servers = [{ id: 1, name: 'edge-01' }],
    // Two storage areas: the legacy Storage column only appears when there
    // is more than one and the user can edit system settings.
    storage = [{ id: 1, name: 'Default' }, { id: 2, name: 'Archive' }],
    configs = {},
  } = options;
  const cfg = { ...DEFAULT_CONFIGS, ...configs };

  server.use(
    http.get('/api/v3/monitors', () => HttpResponse.json(paged(monitors))),
    http.get('/api/v3/live/sessions', () => HttpResponse.json([])),
    // No `/me` on this backend: `usePerms` then works off the token claim,
    // which is what `signIn()` sets.
    http.get('/api/v3/me', () => HttpResponse.json({ kind: 'NOT_FOUND' }, { status: 404 })),
    http.get('/api/v3/events', () => HttpResponse.json(paged([], { per_page: 10 }))),
    http.get('/api/v3/events/counts/:hours', () => HttpResponse.json({ counts: [], hours: 24 })),
    http.get('/api/v3/daemons', () => HttpResponse.json({ daemons: [] })),
    http.get('/api/v3/system/status', () => HttpResponse.json({ running: true, daemons: [] })),
    http.get('/api/v3/event-summaries', () => HttpResponse.json(paged(summaries, { per_page: 200 }))),
    http.get('/api/v3/monitor-status', () => HttpResponse.json(paged(statuses, { per_page: 1000 }))),
    http.get('/api/v3/groups', () => HttpResponse.json(paged([{ id: 3, name: 'Front Yard' }], { per_page: 200 }))),
    http.get('/api/v3/groups-monitors', () =>
      HttpResponse.json(paged([{ id: 1, group_id: 3, monitor_id: 1 }], { per_page: 1000 }))),
    http.get('/api/v3/servers', () => HttpResponse.json(paged(servers))),
    http.get('/api/v3/storage', () => HttpResponse.json(paged(storage))),
    http.get('/api/v3/manufacturers', () => HttpResponse.json(paged([{ id: 7, name: 'Hikvision' }], { per_page: 500 }))),
    http.get('/api/v3/models', () => HttpResponse.json(paged([{ id: 9, name: 'DS-2CD' }], { per_page: 500 }))),
    configListHandler(cfg),
    http.post('/api/v3/discovery/probe', () => HttpResponse.json([])),
    // EXPORT
    http.get('/api/v3/host/getVersion', () => HttpResponse.json({ version: '1.39.41', api_version: '3', db_version: '1.39.41' })),
    http.get('/api/v3/monitors/:id/zones', () => HttpResponse.json(paged([], { per_page: 1000 }))),
    // Mutations
    http.get('/api/v3/monitors/:id', ({ params }) => {
      const m = MONITORS.find((x) => x.id === Number(params.id));
      return m ? HttpResponse.json(m) : HttpResponse.json({ kind: 'NOT_FOUND' }, { status: 404 });
    }),
    http.post('/api/v3/monitors', async ({ request }) => {
      calls.push({ method: 'POST', path: '/monitors', body: await request.json() });
      return HttpResponse.json({ ...MONITORS[0], id: 99, name: 'Front Door (clone)' });
    }),
    http.patch('/api/v3/monitors/:id', async ({ params, request }) => {
      calls.push({ method: 'PATCH', path: `/monitors/${params.id}`, body: await request.json() });
      return HttpResponse.json({ ...MONITORS[0], id: Number(params.id) });
    }),
    http.delete('/api/v3/monitors/:id', ({ params }) => {
      calls.push({ method: 'DELETE', path: `/monitors/${params.id}` });
      return new HttpResponse(null, { status: 204 });
    }),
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
    accessToken: 'test', refreshToken: 'test', isAuthenticated: true,
    user: perms as never,
  });
}

beforeAll(() => { server.listen({ onUnhandledFrame: 'error' }); });
beforeEach(() => { signIn(); });
afterEach(() => {
  server.resetHandlers();
  calls = [];
  mockSearch = {};
  mockNavigate.mockReset();
  useMonitorFilterStore.getState().reset();
  useMonitorFilterRowStore.getState().reset();
  useConsoleColumnsStore.getState().reset();
  useToastStore.getState().clear();
  useUiStore.setState({ classicFilterPanelOpen: true });
});
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

async function mount() {
  const { default: Page } = await import('./console');
  return renderWithProviders(<Page />);
}

/** Wait for the three seeded monitors to be on screen. */
async function mountAndSettle() {
  const view = await mount();
  await screen.findByTestId('console-row-1');
  await waitFor(() => expect(screen.getByTestId('console-row-3')).toBeInTheDocument());
  return view;
}

/* ----------------------------------------------------------------- tests */

describe('ClassicConsolePage — table', () => {
  it('renders one row per monitor with the legacy cell contents', async () => {
    stub();
    await mountAndSettle();

    const row1 = screen.getByTestId('console-row-1');
    // Id + Name link to Watch.
    expect(within(row1).getByRole('link', { name: '1' })).toHaveAttribute('href', '/monitors/1');
    // The lens sits beside the name link (console.js builds the cell as
    // `<i class="lens"> <a>Name</a>`), so both are present and only the name
    // is the link.
    await waitFor(() => expect(within(row1).getByRole('img', { name: 'Connected' })).toBeInTheDocument());
    expect(within(row1).getByRole('link', { name: 'Front Door' })).toHaveAttribute('href', '/monitors/1');
    // Function cell: the legacy multi-line summary.
    expect(within(row1).getByText('Analysing: Always')).toBeInTheDocument();
    expect(within(row1).getByText('Recording: OnMotion')).toBeInTheDocument();
    // Source cell links to the editor and shows the resolved host + geometry.
    expect(within(row1).getByRole('link', { name: '10.0.0.11' }))
      .toHaveAttribute('href', '/monitors/1?edit=true');
    expect(within(row1).getByText('1920x1080')).toBeInTheDocument();
    // Server / Storage names resolved from the lookup queries.
    await waitFor(() => expect(within(row1).getByText('edge-01')).toBeInTheDocument());
    expect(within(row1).getByText('Default')).toBeInTheDocument();
    // Events count links to a monitor-scoped events list; the period columns
    // carry a start bound (legacy `StartDateTime >= -1 hour`), archived the flag.
    expect(within(row1).getByRole('link', { name: '30' })).toHaveAttribute('href', '/events?monitor_id=1');
    const hourHref = within(row1).getByRole('link', { name: '7' }).getAttribute('href')!;
    expect(hourHref).toMatch(/^\/events\?monitor_id=1&start=\d{4}-\d{2}-\d{2}T\d{2}%3A\d{2}%3A\d{2}Z$/);
    const hourStart = Date.parse(decodeURIComponent(hourHref.split('start=')[1]));
    expect(Math.abs(Date.now() - 3_600_000 - hourStart)).toBeLessThan(60_000);
    expect(within(row1).getByRole('link', { name: '3' })).toHaveAttribute('href', '/events?monitor_id=1&archived=true');
    // Zones cell links to the zone editor.
    expect(within(row1).getByRole('link', { name: '2' })).toHaveAttribute('href', '/monitors/1/zones');

    // A monitor with no status row reads "Offline", has no stream, and so
    // neither its Id nor its Name is a link (console.js:206).
    const row3 = screen.getByTestId('console-row-3');
    expect(within(row3).getByText('Offline')).toBeInTheDocument();
    expect(within(row3).queryByRole('link', { name: '3' })).toBeNull();
    expect(within(row3).queryByRole('link', { name: 'Garage' })).toBeNull();
    expect(within(row3).queryByRole('link', { name: /Watch Garage/ })).toBeNull();
    // Local monitors show their device as the source.
    expect(within(row3).getByRole('link', { name: '/dev/video0' })).toBeInTheDocument();
  });

  it('shows the runtime lens label, per-monitor fps/bandwidth and the status pills', async () => {
    stub();
    await mountAndSettle();

    const row1 = screen.getByTestId('console-row-1');
    expect(within(row1).getByRole('img', { name: 'Connected' })).toBeInTheDocument();
    // ZoneMinder's formatting, not ours: the stored decimal echoed verbatim
    // and `human_filesize()` with a rate suffix — two places, no space,
    // lowercase k. Checked against 1.39.16 (`9.89 fps 1.43MB/s`).
    // `CaptureFPS/AnalysisFPS fps bandwidth`, console.js:284-298.
    expect(within(row1).getByTestId('console-runtime-1')).toHaveTextContent('10.00/5.00 fps 2.00kB/s');

    // Driveway's process is up but produces no frames: legacy's errorText reason.
    expect(within(screen.getByTestId('console-row-2')).getByRole('img', { name: 'No capture FPS' })).toBeInTheDocument();
    // Garage has no status row, so the lens reads Not Running.
    const row3 = screen.getByTestId('console-row-3');
    expect(within(row3).getByRole('img', { name: 'Not Running' })).toBeInTheDocument();

    const pills = screen.getByTestId('console-status-pills');
    // Order of first appearance down the sequence; no runtime row is Not Running.
    expect(pills).toHaveTextContent('Capturing33.3%Not Capturing33.3%Not Running33.3%');
  });

  it('totals the visible rows in the footer', async () => {
    stub();
    await mountAndSettle();

    const foot = screen.getByTestId('console-classic-table').querySelector('tfoot')!;
    expect(within(foot).getByText('Total: 3')).toBeInTheDocument();
    // 30 + 4 total events, 3 MB of disk between them.
    expect(within(foot).getByText('34')).toBeInTheDocument();
    expect(within(foot).getByText('3.00MB')).toBeInTheDocument();
    // Two footer cells read 3: archived events (3) and zones (2 + 1 + 0).
    expect(within(foot).getAllByText('3')).toHaveLength(2);
    // Footer counts link like the cells do, scoped to every visible monitor.
    expect(within(foot).getByRole('link', { name: '34' })).toHaveAttribute('href', '/events?');
    // The zones total opens every monitor's zones (console.js:75).
    expect(within(foot).getAllByRole('link', { name: '3' }).map((a) => a.getAttribute('href')))
      .toEqual(['/events?archived=true', '/zones']);
    // Runtime totals cell: aggregate bandwidth and fps.
    // Summed fps prints as PHP would: trailing zeros dropped, so 5 not 5.00.
    expect(within(foot).getByTestId('console-runtime-totals')).toHaveTextContent('2.00kB/s 10 fps / 5 fps');
  });

  it('scopes the footer links to the visible monitors once the table is narrowed', async () => {
    stub();
    useMonitorFilterStore.getState().setMonitorIds([1, 2]);
    await mount();
    await screen.findByTestId('console-row-2');
    const foot = screen.getByTestId('console-classic-table').querySelector('tfoot')!;
    expect(within(foot).getByText('Total: 2')).toBeInTheDocument();
    const href = within(foot).getByRole('link', { name: '34' }).getAttribute('href') ?? '';
    expect(parseEventsSearch(Object.fromEntries(new URLSearchParams(href.split('?')[1]))).monitor_id).toEqual([1, 2]);
  });

  it('sorts by a column header and flips direction on a second click', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const ids = () => screen.getAllByTestId(/^console-row-/).map((r) => r.dataset.testid);
    expect(ids()).toEqual(['console-row-1', 'console-row-2', 'console-row-3']);

    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(ids()).toEqual(['console-row-2', 'console-row-1', 'console-row-3']);
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'ascending');

    await user.click(screen.getByRole('button', { name: 'Name' }));
    expect(ids()).toEqual(['console-row-3', 'console-row-1', 'console-row-2']);
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'descending');

    // The dedicated reset button puts the sequence order back.
    await user.click(screen.getByRole('button', { name: 'Reset sort order' }));
    expect(ids()).toEqual(['console-row-1', 'console-row-2', 'console-row-3']);
  });
});

describe('ClassicConsolePage — Zones header and thumbnails', () => {
  it('links the Zones header to every monitor\'s zones and still sorts beside it', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    const header = screen.getByRole('columnheader', { name: /Zones/ });
    expect(within(header).getByRole('link', { name: 'Zones' })).toHaveAttribute('href', '/zones');
    await user.click(within(header).getByRole('button', { name: 'Sort by Zones' }));
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    const ids = screen.getAllByTestId(/^console-row-/).map((r) => r.getAttribute('data-testid'));
    expect(ids).toEqual(['console-row-3', 'console-row-2', 'console-row-1']);
  });

  it('sizes thumbnails 48 wide by the camera\'s displayed ratio', async () => {
    stub();
    await mountAndSettle();
    expect(screen.getByTestId('console-thumb-1')).toHaveStyle({ width: '48px', height: '27px' });
    // ROTATE_90: 2560x1440 is displayed 1440 wide and 2560 high.
    expect(screen.getByTestId('console-thumb-2')).toHaveStyle({ width: '48px', height: '85px' });
  });

  it('takes the thumbnail size from ZM_WEB_LIST_THUMB_WIDTH and _HEIGHT', async () => {
    stub({ configs: { ZM_WEB_LIST_THUMB_WIDTH: '96', ZM_WEB_LIST_THUMB_HEIGHT: '40' } });
    await mountAndSettle();
    await waitFor(() => expect(screen.getByTestId('console-thumb-1')).toHaveStyle({ width: '96px', height: '40px' }));
  });
});

describe('ClassicConsolePage — search, filter row and paging', () => {
  it('narrows the rows with the search box', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.type(screen.getByRole('searchbox', { name: 'Search monitors' }), 'drive');
    await waitFor(() => expect(screen.queryByTestId('console-row-1')).toBeNull());
    expect(screen.getByTestId('console-row-2')).toBeInTheDocument();
    expect(screen.getByTestId('console-classic-table').querySelector('tfoot')).toHaveTextContent('Total: 1');
  });

  it('narrows the rows with the legacy filter row and can be hidden', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    expect(screen.getByRole('group', { name: 'Monitor filter bar' })).toBeInTheDocument();
    await pickChosen(user, 'Recording', 'On Motion');
    await waitFor(() => expect(screen.queryByTestId('console-row-2')).toBeNull());
    expect(screen.getByTestId('console-row-1')).toBeInTheDocument();

    // Clearing the field with the × restores every row.
    await user.click(screen.getByRole('button', { name: 'Clear recording' }));
    await waitFor(() => expect(screen.getByTestId('console-row-2')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Hide filters' }));
    expect(screen.queryByRole('group', { name: 'Monitor filter bar' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show filters' }));
    expect(screen.getByRole('group', { name: 'Monitor filter bar' })).toBeInTheDocument();
  });

  it('pages at ZM_WEB_EVENTS_PER_PAGE and honours the rows-per-page select', async () => {
    const user = userEvent.setup();
    stub({ configs: { ZM_WEB_EVENTS_PER_PAGE: '2' } });
    await mount();
    await screen.findByTestId('console-row-1');

    await waitFor(() => expect(screen.queryByTestId('console-row-3')).toBeNull());
    expect(screen.getByText('Showing 1 to 2 of 3 rows')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => expect(screen.getByTestId('console-row-3')).toBeInTheDocument());
    expect(screen.queryByTestId('console-row-1')).toBeNull();

    await user.selectOptions(screen.getByLabelText('Rows per page'), '10');
    await waitFor(() => expect(screen.getByTestId('console-row-1')).toBeInTheDocument());
    expect(screen.getByText('Showing 1 to 3 of 3 rows')).toBeInTheDocument();
  });
});

describe('ClassicConsolePage — columns and export', () => {
  it('hides a column from the Columns menu and restores it with Reset columns', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    expect(screen.getByRole('columnheader', { name: /Source/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Source' }));
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: /Source/ })).toBeNull());

    await user.click(screen.getByRole('menuitem', { name: 'Reset columns' }));
    await waitFor(() => expect(screen.getByRole('columnheader', { name: /Source/ })).toBeInTheDocument());
  });

  it('lists Server and Storage in the Columns menu only when the table can show them', async () => {
    const user = userEvent.setup();
    stub({ servers: [], storage: [{ id: 1, name: 'Default' }] });
    await mountAndSettle();
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    expect(screen.getAllByRole('menuitemcheckbox').map((c) => c.textContent)).toEqual([
      'Id', 'Thumbnail', 'Name', 'Manufacturer', 'Model', 'Function', 'Source',
      'Events', 'Hour', 'Day', 'Week', 'Month', 'Archived', 'Zones', 'Sequence',
    ]);
  });

  it('turning on a lookup column fetches its names', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Manufacturer' }));
    await waitFor(() =>
      expect(within(screen.getByTestId('console-row-1')).getByText('Hikvision')).toBeInTheDocument());
    // Monitor 2 has no manufacturer id — legacy shows an em dash.
    expect(within(screen.getByTestId('console-row-2')).getAllByText('—').length).toBeGreaterThan(0);
  });

  it('exports every monitor\'s config as zm_monitors_export.json', async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn(() => 'blob:console');
    const original = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      stub();
      await mountAndSettle();

      const downloads: string[] = [];
      click.mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download); });
      await user.click(screen.getByRole('button', { name: 'Export' }));
      await waitFor(() => expect(downloads).toEqual(['zm_monitors_export.json']));
      expect(createObjectURL).toHaveBeenCalledTimes(1);
    } finally {
      click.mockRestore();
      if (original) Object.defineProperty(URL, 'createObjectURL', original);
    }
  });
});

describe('ClassicConsolePage — period cells', () => {
  it('prints 0.00B under a zero count, never null, as ajax/console.php does', async () => {
    // Monitor 3 has no summary row at all; monitor 2 has none in the last hour.
    stub();
    await mountAndSettle();
    const row3 = screen.getByTestId('console-row-3');
    expect(within(row3).queryByText('null')).toBeNull();
    expect(within(row3).getAllByText('0.00B').length).toBeGreaterThanOrEqual(6);
    const row2 = screen.getByTestId('console-row-2');
    expect(within(row2).queryByText('null')).toBeNull();
    expect(within(row2).getByText('1.00MB')).toBeInTheDocument();
  });
});

describe('ClassicConsolePage — Name cell', () => {
  it('prints the group ancestry under the name, each segment a link', async () => {
    stub({
      // Front Yard nested under Outside, and monitor 1 in the child.
      monitors: MONITORS,
    });
    server.use(
      http.get('/api/v3/groups', () => HttpResponse.json(paged(
        [{ id: 2, name: 'Outside', parent_id: null }, { id: 3, name: 'Front Yard', parent_id: 2 }],
        { per_page: 200 },
      ))),
    );
    await mountAndSettle();

    const groups = await screen.findByTestId('console-groups-1');
    expect(groups).toHaveTextContent('Outside > Front Yard');
    // Legacy links each segment to `?view=montagereview&GroupId=`: the group
    // rides in the URL, so a copied link or a new tab keeps it.
    expect(within(groups).getByRole('link', { name: 'Outside' })).toHaveAttribute('href', '/montagereview?group=2');
    const child = within(groups).getByRole('link', { name: 'Front Yard' });
    expect(child).toHaveAttribute('href', '/montagereview?group=3');
    // A monitor in no group gets no second line.
    expect(screen.queryByTestId('console-groups-2')).toBeNull();
  });

  it('suffixes a soft-deleted monitor and drops its links', async () => {
    stub({ monitors: [{ ...MONITORS[0], deleted: 1 }, MONITORS[1]] });
    const user = userEvent.setup();
    const view = await mount();
    // Hidden like legacy until the Status select holds Deleted.
    await screen.findByTestId('console-row-2');
    expect(screen.queryByTestId('console-row-1')).toBeNull();
    await pickChosen(user, 'Status', 'Deleted');
    const row1 = await screen.findByTestId('console-row-1');
    expect(screen.queryByTestId('console-row-2')).toBeNull();
    await waitFor(() => expect(within(row1).getByText('(deleted)')).toBeInTheDocument());
    expect(within(row1).queryByRole('link', { name: 'Front Door' })).toBeNull();
    expect(within(row1).queryByRole('link', { name: '1' })).toBeNull();
    view.unmount();
  });

  it('drops the watch links for a user without Stream permission', async () => {
    signIn({ iat: 0, exp: 0, user: 'viewer', perms: { ...ALL_EDIT.perms, stream: 'None' } });
    stub();
    await mountAndSettle();
    const row1 = screen.getByTestId('console-row-1');
    expect(within(row1).queryByRole('link', { name: 'Front Door' })).toBeNull();
    expect(row1).toHaveTextContent('Front Door');
    // No thumbnail either: ajax/console.php wants canView('Stream').
    expect(within(row1).queryByRole('link', { name: 'Watch Front Door' })).toBeNull();
  });
});

describe('ClassicConsolePage — toolbar gating', () => {
  it('disables Add without Create and says why, as legacy does', async () => {
    stub();
    await mountAndSettle();
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute('title', 'Your user is not allowed to add a new monitor');
  });

  it('says a filter is on while the panel is hidden, and opens it from there', async () => {
    useUiStore.setState({ classicFilterPanelOpen: false });
    useMonitorFilterStore.getState().setCapturing(['None']);
    const user = userEvent.setup();
    stub();
    await mount();
    expect(await screen.findByTestId('console-row-3')).toBeInTheDocument();
    expect(screen.queryByTestId('console-row-1')).toBeNull();
    await user.click(screen.getByRole('button', { name: '1 filter on' }));
    expect(screen.getByRole('group', { name: 'Monitor filter bar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '1 filter on' })).toBeNull();
  });

  it('remembers the filter panel across mounts', async () => {
    const user = userEvent.setup();
    stub();
    const view = await mountAndSettle();
    expect(screen.getByRole('group', { name: 'Monitor filter bar' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hide filters' }));
    expect(screen.queryByRole('group', { name: 'Monitor filter bar' })).toBeNull();
    expect(useUiStore.getState().classicFilterPanelOpen).toBe(false);

    view.unmount();
    await mountAndSettle();
    expect(screen.queryByRole('group', { name: 'Monitor filter bar' })).toBeNull();
  });
});

describe('ClassicConsolePage — verbs', () => {
  it('shows the edit verbs only with monitors:Edit', async () => {
    stub();
    await mountAndSettle();
    for (const name of ['Scan Network', 'Add', 'Clone', 'Edit', 'Delete', 'Restart', 'Select', 'Sort']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('checkbox', { name: 'Select all monitors on this page' })).toBeInTheDocument();
  });

  it('draws the edit verbs disabled, with a reason, for a view-only user', async () => {
    signIn({ iat: 0, exp: 0, user: 'viewer', perms: { monitors: 'View' } });
    stub();
    await mountAndSettle();

    // console.php:184-210: the verb group renders for everyone, disabled.
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute('title', 'Your user is not allowed to add a new monitor');
    for (const name of ['Clone', 'Edit', 'Delete', 'Restart', 'Select']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('title', `${name}: disabled because cannot edit Monitors`);
    }
    // Sort stays enabled (console.php:213) and Scan Network stays hidden.
    expect(screen.getByRole('button', { name: 'Sort' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /scan network/i })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Select all monitors on this page' })).toBeNull();
    // The read-only table is still there, its Source as text, not an editor link.
    expect(screen.getByTestId('console-classic-table')).toBeInTheDocument();
    const row1 = screen.getByTestId('console-row-1');
    expect(within(row1).getByText('10.0.0.11')).toBeInTheDocument();
    expect(within(row1).queryByRole('link', { name: '10.0.0.11' })).toBeNull();
  });

  it('prints a missing storage area as a red "Deleted N"', async () => {
    stub({ monitors: [{ ...MONITORS[0], storage_id: 9 }] });
    await mount();
    const row1 = await screen.findByTestId('console-row-1');
    await waitFor(() => expect(within(row1).getByText('Deleted 9')).toBeInTheDocument());
  });

  it('selects a row on a click anywhere but its links, as data-click-to-select does', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    const row1 = screen.getByTestId('console-row-1');
    const box = within(row1).getByRole('checkbox', { name: 'Select Front Door' });
    // A Stream viewer gets the thumbnail (the Stream-less case is tested above).
    expect(within(row1).getByRole('link', { name: 'Watch Front Door' })).toBeInTheDocument();
    await user.click(within(row1).getByText('1920x1080'));
    expect(box).toBeChecked();
    await user.click(within(row1).getByText('1920x1080'));
    expect(box).not.toBeChecked();
    // The checkbox itself still toggles once, not twice.
    await user.click(box);
    expect(box).toBeChecked();
  });

  it('deletes the selected monitors after confirming', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      stub();
      await mountAndSettle();

      expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
      await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
      await user.click(screen.getByRole('checkbox', { name: 'Select Driveway' }));
      await user.click(screen.getByRole('button', { name: 'Delete' }));

      expect(confirm).toHaveBeenCalledWith(
        'Deleting a monitor only marks it as deleted.  Events will age out. If you want them to be immediately removed, please delete them first.\nAre you sure you wish to delete?',
      );
      await waitFor(() => expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(2));
      expect(calls.map((c) => c.path).sort()).toEqual(['/monitors/1', '/monitors/2']);
      await waitFor(() => expect(useToastStore.getState().toasts.map((x) => x.message)).toEqual(['2 monitors marked as deleted']));
    } finally {
      confirm.mockRestore();
    }
  });

  it('names the monitors a delete could not mark, and keeps them ticked', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      stub();
      server.use(http.delete('/api/v3/monitors/2', () => HttpResponse.json({ message: 'database is locked' }, { status: 500 })));
      await mountAndSettle();
      await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
      await user.click(screen.getByRole('checkbox', { name: 'Select Driveway' }));
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(useToastStore.getState().toasts.map((x) => x.message)).toEqual([
        '1 monitor marked as deleted', 'Could not delete Driveway: database is locked',
      ]));
      expect(screen.getByRole('checkbox', { name: 'Select Front Door' })).not.toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Select Driveway' })).toBeChecked();
    } finally {
      confirm.mockRestore();
    }
  });

  it('restarts the selected monitors\' capture daemons straight away, as legacy does', async () => {
    const user = userEvent.setup();
    // console.js `restartMonitor` submits the form with no confirm.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      stub();
      // zm-api names each daemon by its command line.
      server.use(
        http.get('/api/v3/daemons', () => HttpResponse.json({
          daemons: [
            { id: 'zmc -m 1', name: 'zmc -m 1', state: 'running', restart_count: 0, monitor_id: 1 },
            { id: 'zmc -m 2', name: 'zmc -m 2', state: 'running', restart_count: 0, monitor_id: 2 },
            { id: 'zmc -m 3', name: 'zmc -m 3', state: 'stopped', restart_count: 0, monitor_id: 3 },
          ],
        })),
        http.post('/api/v3/daemons/:id/restart', ({ request }) => {
          calls.push({ method: 'POST', path: new URL(request.url).pathname });
          return HttpResponse.json({ success: true, message: 'ok' });
        }),
      );
      await mountAndSettle();

      // console.js: disabled until a row is ticked.
      const restart = screen.getByRole('button', { name: 'Restart' });
      expect(restart).toBeDisabled();
      await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
      await user.click(screen.getByRole('checkbox', { name: 'Select Driveway' }));
      expect(restart).toBeEnabled();
      await user.click(restart);

      expect(confirm).not.toHaveBeenCalled();
      await waitFor(() => expect(calls).toHaveLength(2));
      expect(calls.map((c) => c.path).sort()).toEqual([
        '/api/v3/daemons/zmc%20-m%201/restart',
        '/api/v3/daemons/zmc%20-m%202/restart',
      ]);
    } finally {
      confirm.mockRestore();
    }
  });

  it('shows Scan Network to an editor though no arp path is in the config table', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    await user.click(screen.getByRole('button', { name: 'Scan Network' }));
    // Legacy's add_monitors page takes the console's place, and Back returns.
    expect(await screen.findByRole('toolbar', { name: 'Add Monitors' })).toBeInTheDocument();
    expect(screen.queryByRole('toolbar', { name: 'Console actions' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('toolbar', { name: 'Console actions' })).toBeInTheDocument();
  });

  it('Add on the scan page opens the editor, and Cancel comes back to the scan', async () => {
    const user = userEvent.setup();
    stub();
    signIn({ ...ALL_EDIT, perms: { ...ALL_EDIT.perms, monitors: 'Create' } });
    await mountAndSettle();
    await user.click(screen.getByRole('button', { name: 'Scan Network' }));
    const scan = await screen.findByRole('toolbar', { name: 'Add Monitors' });
    await user.click(within(scan).getByRole('button', { name: 'Add' }));
    const editor = await screen.findByTestId('monitor-editor');
    expect(screen.queryByRole('toolbar', { name: 'Add Monitors' })).toBeNull();
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('toolbar', { name: 'Add Monitors' })).toBeInTheDocument();
  });

  it('does not delete when the confirm is dismissed', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      stub();
      await mountAndSettle();
      await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
      await user.click(screen.getByRole('button', { name: 'Delete' }));
      expect(confirm).toHaveBeenCalled();
      expect(calls).toEqual([]);
    } finally {
      confirm.mockRestore();
    }
  });

  it('Clone opens the editor prefilled from the source and saves nothing until Save', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
    await user.click(screen.getByRole('button', { name: 'Clone' }));

    const editor = await screen.findByTestId('monitor-editor');
    expect(within(editor).getByRole('status')).toHaveTextContent('Configuration cloned from Monitor: Front Door');
    expect(within(editor).getByDisplayValue('Clone of Front Door')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(editor).getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect((post.body as { name: string; path: string }).name).toBe('Clone of Front Door');
    expect((post.body as { name: string; path: string }).path).toBe('rtsp://10.0.0.11/h264');
  });

  it('enables Clone only with exactly one row ticked, as console.js does', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    const clone = screen.getByRole('button', { name: 'Clone' });
    expect(clone).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
    expect(clone).toBeEnabled();
    await user.click(screen.getByRole('checkbox', { name: 'Select Driveway' }));
    expect(clone).toBeDisabled();
    // Edit and Delete still work on several rows.
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
    expect(clone).toBeEnabled();
  });

  it('routes Edit to the monitor editor for the first selected row', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('checkbox', { name: 'Select Driveway' }));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(mockNavigate).toHaveBeenCalledWith({
      to: '/monitors/$monitorId', params: { monitorId: '2' }, search: { edit: true },
    });
  });

  it('Select narrows the table to the checked monitors through the Monitor filter', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('checkbox', { name: 'Select Front Door' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Garage' }));
    await user.click(screen.getByRole('button', { name: 'Select' }));

    await waitFor(() => expect(screen.queryByTestId('console-row-2')).toBeNull());
    expect(screen.getByTestId('console-row-1')).toBeInTheDocument();
    expect(screen.getByTestId('console-row-3')).toBeInTheDocument();
    // The Monitor filter is a multi-select (legacy's Chosen widget), so the
    // checked set shows as two chips; nothing was written.
    expect(chosenChips('Monitor').map((c) => c.split(' ')[0])).toEqual(['1', '3']);
    expect(calls).toEqual([]);
    expect(screen.getByRole('checkbox', { name: 'Select Front Door' })).not.toBeChecked();

    // Clearing the field brings every row back.
    await user.click(screen.getByRole('button', { name: 'Clear monitor' }));
    await waitFor(() => expect(screen.getByTestId('console-row-2')).toBeInTheDocument());
  });

  it('toggling Sort mode makes the rows draggable and renumbers on drop', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const sortBtn = screen.getByRole('button', { name: 'Sort' });
    expect(sortBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(sortBtn);
    expect(sortBtn).toHaveAttribute('aria-pressed', 'true');

    const row1 = screen.getByTestId('console-row-1');
    const row3 = screen.getByTestId('console-row-3');
    expect(row1).toHaveAttribute('draggable', 'true');

    const dataTransfer = { effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: () => '1' };
    await user.pointer({ keys: '[MouseLeft>]', target: row1 });
    // jsdom has no real drag; fire the handlers the row installs.
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.dragStart(row1, { dataTransfer });
    fireEvent.dragOver(row3, { dataTransfer });
    fireEvent.drop(row3, { dataTransfer });

    // Moving 1 to the end renumbers 2→1, 3→2, 1→3.
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(3));
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => [c.path, c.body])).toEqual(
      expect.arrayContaining([
        ['/monitors/2', { sequence: 1 }],
        ['/monitors/3', { sequence: 2 }],
        ['/monitors/1', { sequence: 3 }],
      ]),
    );
  });

  it('Add opens the full monitor editor in place of the console', async () => {
    const user = userEvent.setup();
    // Legacy needs Create, not Edit, to actually add a monitor.
    signIn({ iat: 0, exp: 0, user: 'admin', perms: { ...ALL_EDIT.perms, monitors: 'Create' } });
    stub();
    await mountAndSettle();
    expect(screen.queryByTestId('monitor-editor')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add' }));
    // The full legacy monitor page, not a short form: a fresh Monitor-N, every tab.
    const editor = await screen.findByTestId('monitor-editor');
    expect(within(editor).getByRole('heading', { name: /^Monitor - Monitor-\d+$/ })).toBeInTheDocument();
    expect(within(editor).getByRole('button', { name: 'Buffers' })).toBeInTheDocument();
    // Legacy disables Save on a new monitor; Save and close creates it.
    expect(within(editor).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(editor).getByRole('button', { name: 'Save and close' })).toBeEnabled();
    // The console underneath is hidden, not gone.
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('monitor-editor')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });

  it('refreshes the monitor list', async () => {
    const user = userEvent.setup();
    let monitorFetches = 0;
    stub();
    server.use(http.get('/api/v3/monitors', () => {
      monitorFetches += 1;
      return HttpResponse.json(paged(MONITORS));
    }));
    await mountAndSettle();
    const before = monitorFetches;
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(monitorFetches).toBeGreaterThan(before));
  });
});

describe('ClassicConsolePage — empty and failure states', () => {
  it('shows the legacy empty message when no monitor is configured', async () => {
    stub({ monitors: [], summaries: [], statuses: [] });
    await mount();
    expect(await screen.findByText('No matching records found')).toBeInTheDocument();
    expect(screen.queryByTestId('console-classic-table')).toBeNull();
  });

  it('renders an alert when the monitor list 500s', async () => {
    stub();
    server.use(http.get('/api/v3/monitors', () =>
      HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'monitors table locked' }, { status: 500 })));
    await mount();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Cannot reach the server.');
    expect(screen.queryByTestId('console-classic-table')).toBeNull();
  });

  it('renders an alert when the backend is unreachable', async () => {
    stub();
    server.use(http.get('/api/v3/monitors', () => HttpResponse.error()));
    await mount();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Cannot reach the server.');
  });

  it('renders the permission notice when the monitor list is forbidden', async () => {
    stub();
    server.use(http.get('/api/v3/monitors', () =>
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
