/**
 * Classic log viewer — the paths `logs.test.tsx` leaves out: the filter
 * controls writing back to the URL, the message search, the server
 * dropdown, the export menu, paging and the empty/permission states.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { renderWithProviders } from '@/test/render';
import { chosenChips, pickChosen } from '@/test/chosen';
import { useAuthStore } from '@/stores/auth';
import type { LogsSearchParams } from '@/features/logs/useLogsPage';
import type { UserClaims } from '@/types';

let mockSearch: LogsSearchParams = {};
const mockNavigate = vi.fn();
// These tests arrive from inside the app, so Back has somewhere to go.
vi.mock('@/features/nav/useCanGoBack', () => ({ useCanGoBack: () => true }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to?: string; [k: string]: unknown }) => (
    <a href={to ?? '#'} {...rest}>{children}</a>
  ),
  useSearch: () => mockSearch,
  useNavigate: () => mockNavigate,
}));

vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const VIEWER = {
  iat: 0, exp: 0, user: 'viewer',
  perms: {
    stream: 'View', events: 'View', control: 'None', monitors: 'View',
    groups: 'View', devices: 'None', snapshots: 'None', system: 'View',
  },
} as unknown as UserClaims;

/** Resolve the functional `search` updater the hook hands to navigate(). */
function lastSearch(prev: LogsSearchParams = {}): LogsSearchParams {
  const arg = mockNavigate.mock.calls.at(-1)?.[0] as { search: (p: LogsSearchParams) => LogsSearchParams };
  return arg.search(prev);
}

const LOGS = [
  { id: 1, time_key: '1780000000', component: 'zmc_m1', pid: 10, level: -2, code: 'ERR', message: 'Failed to capture image', file: 'zmc.cpp', line: 333, server_id: 1 },
  { id: 2, time_key: '1780000001', component: 'zmc_m3', pid: 11, level: -1, code: 'WAR', message: 'MQTT connect returns 14', file: 'zm_mqtt.cpp', line: 34, server_id: 1 },
  { id: 3, time_key: '1780000002', component: 'zmc_m4', pid: null, level: 0, code: 'INF', message: 'Unable to read packet', file: null, line: null, server_id: 2 },
];

const server = setupServer();
let logQueries: URLSearchParams[] = [];

function stub(opts: { logs?: unknown[]; servers?: unknown[]; total?: number; lastPage?: number } = {}) {
  const { logs = LOGS, servers = [], total = logs.length, lastPage = 1 } = opts;
  logQueries = [];
  server.use(
    http.get('/api/v3/logs/components', () => HttpResponse.json(['zmc_m1', 'zmc_m3', 'zmc_m4'])),
    http.get('/api/v3/logs', ({ request }) => {
      const q = new URL(request.url).searchParams;
      // The State readout's per-severity counts (`useLogState`) are
      // page_size=1 reads; only the table's own request is recorded.
      if (q.get('page_size') !== '1') logQueries.push(q);
      return HttpResponse.json({ items: logs, total, per_page: 50, current_page: 1, last_page: lastPage });
    }),
    http.get('/api/v3/servers', () =>
      HttpResponse.json({ items: servers, total: servers.length, per_page: 100, current_page: 1, last_page: 1 })),
    // `useDateTimeFormat` reads ZM's four date/time rows; blank = locale default.
    http.get('/api/v3/configs/:name', ({ params }) =>
      HttpResponse.json({ name: String(params.name), value: '' })),
    http.get('/api/v3/configs', () =>
      HttpResponse.json({
        items: [{
          id: 1, name: 'ZM_WEB_REFRESH_LOGS', value: '60', type: 'integer',
          category: 'web', readonly: 0, private: 0, system: 0,
        }],
        total: 1, per_page: 1000, current_page: 1, last_page: 1,
      })),
  );
}

beforeAll(() => { server.listen({ onUnhandledFrame: 'error' }); });
beforeEach(() => {
  useAuthStore.setState({
    accessToken: 't', refreshToken: 't', isAuthenticated: true,
    user: { iat: 0, exp: 0, user: 'admin' } as unknown as UserClaims,
  });
});
afterEach(() => {
  server.resetHandlers();
  mockSearch = {};
  mockNavigate.mockReset();
  window.localStorage.clear();
  vi.restoreAllMocks();
});
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

async function mount() {
  const { default: Page } = await import('./logs');
  return renderWithProviders(<Page />);
}

describe('ClassicLogsPage — extra paths', () => {
  it('pushes the component filter into the URL and resets the page', async () => {
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    await pickChosen(user, 'Component', 'zmc_m3');
    expect(lastSearch({ page: 4 })).toEqual({ component: 'zmc_m3' });
  });

  it('pushes exact levels into the URL and the request as a level list', async () => {
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    await pickChosen(user, 'Level', 'ERR');
    expect(lastSearch({ page: 2 })).toEqual({ level: 'ERR' });

    // Re-render as the router would, with two levels applied.
    cleanup();
    mockSearch = { level: 'WAR,PNC' };
    await mount();
    await waitFor(() => expect(logQueries.at(-1)?.get('level')).toBe('-1,-4'));
    expect(chosenChips('Level')).toEqual(['WAR', 'PNC']);
  });

  it('empties the level pick from the clear button, which means All', async () => {
    mockSearch = { level: 'WAR' };
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-2');

    await user.click(screen.getByRole('button', { name: 'Clear level' }));
    expect(lastSearch({ level: 'WAR' })).toEqual({});
  });

  it('commits the message search on submit and sends it as ?search=', async () => {
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    const box = screen.getByRole('searchbox', { name: 'Search messages' });
    await user.type(box, 'MQTT{Enter}');
    expect(lastSearch()).toEqual({ q: 'MQTT' });

    cleanup();
    mockSearch = { q: 'MQTT' };
    stub({ logs: [LOGS[1]] });
    await mount();
    await waitFor(() => expect(logQueries.at(-1)?.get('search')).toBe('MQTT'));
    expect(screen.getByText('MQTT connect returns 14')).toBeInTheDocument();
  });

  it('commits the search draft on blur too', async () => {
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    await user.type(screen.getByRole('searchbox', { name: 'Search messages' }), 'packet');
    await user.tab();
    expect(lastSearch()).toEqual({ q: 'packet' });
  });

  it('pushes the start and end date bounds into the URL', async () => {
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    await user.type(screen.getByLabelText('Start Date/Time'), '2026-05-29 00:00:00{Enter}');
    expect(lastSearch()).toEqual({ start: '2026-05-29T00:00' });

    await user.type(screen.getByLabelText('End Date/Time'), '2026-05-30 00:00:00{Enter}');
    expect(lastSearch()).toEqual({ end: '2026-05-30T00:00' });
  });

  it('shows the server dropdown only when the install has more than one server', async () => {
    stub();
    await mount();
    await screen.findByTestId('log-row-1');
    expect(screen.queryByLabelText('Server')).toBeNull();

    cleanup();
    stub({ servers: [{ id: 1, name: 'zm-a' }, { id: 2, name: 'zm-b' }] });
    const user = userEvent.setup();
    await mount();
    const select = await screen.findByLabelText('Server');
    await user.selectOptions(select, '2');
    expect(lastSearch()).toEqual({ server_id: 2 });
  });

  it('sends the component and server filters to the backend', async () => {
    mockSearch = { component: 'zmc_m1', server_id: 2, page: 3 };
    stub({ servers: [{ id: 1, name: 'zm-a' }, { id: 2, name: 'zm-b' }] });
    await mount();

    await waitFor(() => expect(logQueries.length).toBeGreaterThan(0));
    const q = logQueries.at(-1)!;
    expect(q.get('component')).toBe('zmc_m1');
    expect(q.get('server_id')).toBe('2');
    expect(q.get('page')).toBe('3');
  });

  it('exports the filtered rows in the format picked', async () => {
    const createObjectURL = vi.fn(() => 'blob:logs');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    await user.click(screen.getByRole('button', { name: 'Export data' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
    await user.click(screen.getByRole('menuitem', { name: 'JSON' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toMatch(/^zm-logs-.*\.json$/);
    // The table's own columns in legacy order, cells as drawn: level code, not the name.
    const json = JSON.parse(await (createObjectURL.mock.calls[0] as unknown as [Blob])[0].text());
    expect(json.header[0]).toEqual(['Date/Time', 'Component', 'PID', 'Level', 'Message', 'File', 'Line']);
    expect(json.data[0]).toMatchObject({ Component: 'zmc_m1', Level: 'ERR', Message: 'Failed to capture image', Line: 333 });
    // Legacy's IntlDateFormatter(SHORT, LONG): `5/29/26, 6:26:40 AM GMT+10`.
    expect(json.data[0]['Date/Time']).toMatch(/^\d{1,2}\/\d{1,2}\/26, \d{1,2}:26:40 [AP]M \S+/);
  });

  it('disables the export menu when the page is empty', async () => {
    stub({ logs: [], total: 0 });
    await mount();

    expect(await screen.findByText('No matching records found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export data' })).toBeDisabled();
    expect(screen.getByTestId('log-status').textContent).toMatch(/Total: 0 - Displaying: 0 to 0/);
  });

  it('goes back through history from the Back square', async () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(back).toHaveBeenCalledOnce();
  });

  it('refetches from the Refresh square', async () => {
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');
    const before = logQueries.length;

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(logQueries.length).toBeGreaterThan(before));
  });

  it('shows the unreachable state when the backend is down, not an empty table', async () => {
    server.use(
      http.get('/api/v3/logs', () => HttpResponse.error()),
      http.get('/api/v3/servers', () =>
        HttpResponse.json({ items: [], total: 0, per_page: 100, current_page: 1, last_page: 1 })),
    );
    await mount();

    // A dead backend must not read as "no records" — that is the failure the
    // test plan calls out by name.
    expect(await screen.findByText('Cannot reach the server.')).toBeInTheDocument();
    expect(screen.queryByText('No matching records found')).toBeNull();
  });

  it('renders rows with missing pid / file / line without crashing', async () => {
    stub();
    await mount();

    const row = await screen.findByTestId('log-row-3');
    // Cell 0 is the row checkbox.
    const cells = within(row).getAllByRole('cell');
    expect(cells[3]).toHaveTextContent('');
    expect(cells[6]).toHaveTextContent('');
    expect(cells[7]).toHaveTextContent('');
  });

  it('links every `event NNN` in a message to that event', async () => {
    stub({
      logs: [{
        id: 9, time_key: '1780000000', component: 'zmfilter', pid: 1, level: 0,
        code: 'INF', message: 'Deleting event 4321 from monitor 1',
        file: null, line: null, server_id: null,
      }],
    });
    await mount();

    const row = await screen.findByTestId('log-row-9');
    const link = within(row).getByRole('link', { name: 'event 4321' });
    expect(link).toHaveAttribute('href', '/events/$eventId');
    expect(row).toHaveTextContent('Deleting event 4321 from monitor 1');
  });

  it('toggles auto refresh, starting from ZM_WEB_REFRESH_LOGS', async () => {
    stub();
    const user = userEvent.setup();
    await mount();
    await screen.findByTestId('log-row-1');

    const toggle = screen.getByRole('button', { name: 'Auto refresh' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-pressed', 'true'));
    expect(toggle).toHaveAttribute('title', 'Auto refresh every 60 seconds');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle).toHaveAttribute('title', 'Auto refresh off');
  });

  it('hides Clear Logs from a user without system:Edit', async () => {
    useAuthStore.setState({ user: VIEWER });
    stub();
    await mount();

    await screen.findByTestId('log-row-1');
    expect(screen.queryByRole('button', { name: /clear logs/i })).toBeNull();
    // No checkbox column either, as legacy drops it without System edit.
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
