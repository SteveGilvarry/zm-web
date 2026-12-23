/**
 * Classic top navigation: the legacy navbar's item list, its `canView()`
 * gating, the active-page marker and the log-out verb.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import type { UserClaims, UserPerms } from '@/types';

let pathname = '/';
const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname }),
  useNavigate: () => mockNavigate,
  Link: ({ children, to, ...rest }: { children: ReactNode; to?: string; [k: string]: unknown }) => (
    <a href={to ?? '#'} {...rest}>{children}</a>
  ),
}));

const { ClassicTopNav } = await import('./TopNav');

const ALL_EDIT: UserPerms = {
  stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
  groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
};

function signIn(perms?: Partial<UserPerms>, name = 'admin') {
  useAuthStore.setState({
    accessToken: 't',
    refreshToken: 't',
    isAuthenticated: true,
    user: { iat: 0, exp: 0, user: name, perms: { ...ALL_EDIT, ...perms } } as unknown as UserClaims,
  });
}

let logoutCalls = 0;
/** `logState()` counts one `GET /logs` per severity; `page_size:1` reads `total`. */
let logTotals: Record<string, number> = {};
function configRows(overrides: Record<string, string> = {}) {
  return Object.entries({ ZM_HOME_ABOUT: '0', ...overrides }).map(([name, value], i) => ({
    id: i + 1, name, value, type: 'string', category: 'web', readonly: 0, private: 0, system: 0,
  }));
}
let configOverrides: Record<string, string> = {};
let states: Array<{ id: number; name: string; is_active: number }> = [];

const server = setupServer(
  http.get('/api/v3/system/status', () => HttpResponse.json({ running: true, daemons: [] })),
  http.get('/api/v3/states', () => HttpResponse.json({
    items: states.map((st) => ({ ...st, definition: '' })),
    total: states.length, per_page: 200, current_page: 1, last_page: 1,
  })),
  http.get('/api/v3/auth/logout', () => { logoutCalls += 1; return new HttpResponse(null, { status: 204 }); }),
  http.get('/api/v3/me', () => HttpResponse.json({ kind: 'NOT_FOUND' }, { status: 404 })),
  // No MenuItems rows: the navbar keeps its built-in list.
  http.get('/api/v3/system/menu', () => HttpResponse.json([])),
  http.get('/api/v3/configs', () => HttpResponse.json({
    items: configRows(configOverrides), total: 1, per_page: 1000, current_page: 1, last_page: 1,
  })),
  http.get('/api/v3/logs', ({ request }) => {
    const level = new URL(request.url).searchParams.get('level') ?? '';
    return HttpResponse.json({
      items: [], total: logTotals[level] ?? 0, per_page: 1, current_page: 1, last_page: 1,
    });
  }),
);
beforeAll(() => { server.listen({ onUnhandledFrame: 'error' }); });
afterEach(() => {
  server.resetHandlers();
  pathname = '/';
  logoutCalls = 0;
  states = [];
  mockNavigate.mockReset();
  logTotals = {};
  configOverrides = {};
  useUiStore.setState({ classicStatBarOpen: true, classicNavbar: 'normal' });
  useAuthStore.getState().clearAuth();
});
afterAll(() => { server.close(); });

const navNames = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((a) => a.textContent);

describe('ClassicTopNav', () => {
  it('lists the legacy items in the legacy order for a full-access user', () => {
    signIn();
    renderWithProviders(<ClassicTopNav />);
    expect(navNames()).toEqual([
      'Console', 'Cycle', 'Montage', 'Montage Review', 'Events',
      'Options', 'Log', 'Groups', 'Filters', 'Reports', 'Audit Events Report',
    ]);
  });

  it('points each item at its route', () => {
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Console' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: 'Montage Review' })).toHaveAttribute('href', '/montagereview');
    expect(within(nav).getByRole('link', { name: 'Audit Events Report' })).toHaveAttribute('href', '/audit');
  });

  it('shows the signed-in user as the account link that opens the logout modal', async () => {
    signIn(undefined, 'operator');
    renderWithProviders(<ClassicTopNav />);
    // No stand-alone log-out verb with builtin auth: legacy logs out from the modal.
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'operator' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText("Current login is 'operator'")).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Logout' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('makes no /sessions request and shows no logged-in list, even for a System viewer', async () => {
    // zm-api removed /sessions (zm-api#198); the list waits on a replacement route.
    signIn(undefined, 'admin');
    const seen: string[] = [];
    const onStart = ({ request }: { request: Request }) => { seen.push(new URL(request.url).pathname); };
    server.events.on('request:start', onStart);
    renderWithProviders(<ClassicTopNav />);
    await userEvent.click(screen.getByRole('button', { name: 'admin' }));
    const dialog = await screen.findByRole('dialog');
    await new Promise((r) => setTimeout(r, 50));
    server.events.removeListener('request:start', onStart);
    expect(seen.filter((p) => p.includes('/sessions'))).toEqual([]);
    expect(within(dialog).queryByText('Other logged in users:')).toBeNull();
  });

  it('hides the Config button when ZM_USER_SELF_EDIT is off', async () => {
    signIn({ system: 'None' } as Partial<UserPerms>, 'viewer');
    renderWithProviders(<ClassicTopNav />);
    await userEvent.click(screen.getByRole('button', { name: 'viewer' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Config' })).toBeNull();
  });

  it('offers Config to the own user page when ZM_USER_SELF_EDIT is on', async () => {
    signIn(undefined, 'admin');
    server.use(http.get('/api/v3/configs', () => HttpResponse.json({
      items: [{ id: 1, name: 'ZM_USER_SELF_EDIT', value: '1', type: 'boolean', category: 'system', readonly: 0, private: 0, system: 0, source: 'db' }],
      total: 1, per_page: 1000, current_page: 1, last_page: 1,
    })));
    renderWithProviders(<ClassicTopNav />);
    await userEvent.click(screen.getByRole('button', { name: 'admin' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Config' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/settings/users' })));
  });

  it('omits the user chip when the token carries no name', () => {
    useAuthStore.setState({
      accessToken: 't', refreshToken: 't', isAuthenticated: true,
      user: { iat: 0, exp: 0, perms: ALL_EDIT } as unknown as UserClaims,
    });
    renderWithProviders(<ClassicTopNav />);
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
    expect(screen.queryByText('admin')).toBeNull();
  });

  it('hides the stream pages from a user without stream View', () => {
    signIn({ stream: 'None' });
    renderWithProviders(<ClassicTopNav />);
    const names = navNames();
    expect(names).not.toContain('Cycle');
    expect(names).not.toContain('Montage');
    expect(names).not.toContain('Montage Review');
    expect(names).toContain('Console');
    expect(names).toContain('Events');
  });

  it('hides every events page from a user without events View', () => {
    signIn({ events: 'None' });
    renderWithProviders(<ClassicTopNav />);
    const names = navNames();
    for (const hidden of ['Events', 'Filters', 'Reports', 'Audit Events Report']) {
      expect(names).not.toContain(hidden);
    }
  });

  it('hides Options, Log and the run-state toggle without system View', async () => {
    signIn({ system: 'None' });
    renderWithProviders(<ClassicTopNav />);
    const names = navNames();
    expect(names).not.toContain('Options');
    expect(names).not.toContain('Log');
    expect(names).toContain('Groups');
    await waitFor(() => expect(screen.queryByRole('button', { name: /Run state/ })).toBeNull());
  });

  it('hides Groups from a user without groups View', () => {
    signIn({ groups: 'None' });
    renderWithProviders(<ClassicTopNav />);
    expect(navNames()).not.toContain('Groups');
  });

  it('offers the run-state toggle to a system editor', async () => {
    signIn();
    renderWithProviders(<ClassicTopNav />);
    expect(await screen.findByRole('button', { name: 'Run state: Running. Change run state' })).toBeInTheDocument();
  });

  it('names the active saved state on the button, as legacy runtimeStatus() does', async () => {
    states = [{ id: 1, name: 'default', is_active: 0 }, { id: 2, name: 'Away', is_active: 1 }];
    signIn();
    renderWithProviders(<ClassicTopNav />);
    expect(await screen.findByRole('button', { name: 'Run state: Away. Change run state' })).toHaveTextContent('Away');
  });

  it('reads Running, not "default", while the default state is active', async () => {
    states = [{ id: 1, name: 'default', is_active: 1 }];
    signIn();
    renderWithProviders(<ClassicTopNav />);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Run state:/ })).toHaveTextContent('Running'));
  });

  it('shows the status as text, with no button, to a System View user', async () => {
    signIn({ system: 'View' });
    renderWithProviders(<ClassicTopNav />);
    await waitFor(() => expect(screen.getByTestId('classic-run-state')).toHaveTextContent('Running'));
    expect(screen.queryByRole('button', { name: /Run state/ })).toBeNull();
  });

  it('marks only the current page with aria-current', () => {
    pathname = '/events/28876';
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Events' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Console' })).not.toHaveAttribute('aria-current');
  });

  it('marks Console current only on the root path, not on every route', () => {
    pathname = '/';
    signIn();
    const { unmount } = renderWithProviders(<ClassicTopNav />);
    expect(within(screen.getByRole('navigation', { name: 'Main' }))
      .getByRole('link', { name: 'Console' })).toHaveAttribute('aria-current', 'page');
    unmount();

    pathname = '/logs';
    renderWithProviders(<ClassicTopNav />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Console' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: 'Log' })).toHaveAttribute('aria-current', 'page');
  });

  it('calls the backend, clears the session and routes to /login on log out', async () => {
    signIn();
    renderWithProviders(<ClassicTopNav />);
    await userEvent.click(screen.getByRole('button', { name: 'admin' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Logout' }));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/login' }));
    expect(logoutCalls).toBe(1);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('still clears the session when the logout request fails', async () => {
    signIn();
    server.use(http.get('/api/v3/auth/logout', () => HttpResponse.error()));
    renderWithProviders(<ClassicTopNav />);
    await userEvent.click(screen.getByRole('button', { name: 'admin' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Logout' }));

    await waitFor(() => expect(useAuthStore.getState().isAuthenticated).toBe(false));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/login' });
  });
});

describe('ClassicTopNav — the operator\'s menu (Options → Menu)', () => {
  it('follows the MenuItems rows: order, hidden entries, custom labels and links', async () => {
    signIn();
    server.use(http.get('/api/v3/system/menu', () => HttpResponse.json([
      { id: 5, menu_key: 'Events', enabled: true, label: null, sort_order: 10, icon: null, icon_type: 'material', link: null },
      { id: 1, menu_key: 'Console', enabled: true, label: 'Home', sort_order: 20, icon: null, icon_type: 'material', link: null },
      { id: 9, menu_key: 'Wiki', enabled: true, label: null, sort_order: 30, icon: null, icon_type: 'none', link: 'https://wiki.zoneminder.com' },
      { id: 12, menu_key: 'Map', enabled: true, label: null, sort_order: 40, icon: null, icon_type: 'material', link: null },
      { id: 13, menu_key: 'Intercom', enabled: true, label: null, sort_order: 50, icon: null, icon_type: 'none', link: null },
    ])));
    renderWithProviders(<ClassicTopNav />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    await waitFor(() => expect(within(nav).getByRole('link', { name: 'Home' })).toBeInTheDocument());
    const names = within(nav).getAllByRole('link').map((l) => l.textContent);
    expect(names).toEqual(['Events', 'Home', 'Wiki']);
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    const wiki = within(nav).getByRole('link', { name: 'Wiki' });
    expect(wiki).toHaveAttribute('href', 'https://wiki.zoneminder.com');
    expect(wiki).toHaveAttribute('target', '_blank');
    // Groups and the rest are hidden rows; Map has no page here; a custom
    // key with no link would be legacy's `?view=Intercom`, which we cannot serve.
    expect(within(nav).queryByRole('link', { name: 'Groups' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Intercom' })).toBeNull();
  });
});

describe('ClassicTopNav — brand, flip and log state', () => {
  it('links the brand to ZM_HOME_URL when ZM_HOME_ABOUT is off', async () => {
    configOverrides = { ZM_HOME_URL: 'https://example.test/', ZM_HOME_CONTENT: 'My ZM' };
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const brand = await screen.findByRole('link', { name: 'My ZM' });
    expect(brand).toHaveAttribute('href', 'https://example.test/');
  });

  it('opens the about dropdown with ZM_HOME_ABOUT on', async () => {
    const user = userEvent.setup();
    configOverrides = { ZM_HOME_ABOUT: '1' };
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const brand = await screen.findByRole('button', { name: 'ZoneMinder' });
    await user.click(brand);
    const menu = screen.getByRole('menu', { name: 'About ZoneMinder' });
    expect(within(menu).getAllByRole('menuitem').map((a) => a.textContent))
      .toEqual(['ZoneMinder', 'Documentation', 'Support']);
    expect(within(menu).getByRole('menuitem', { name: 'Documentation' }))
      .toHaveAttribute('href', 'https://zoneminder.readthedocs.io/en/stable/');
  });

  it('flips the stat strip and remembers the choice', async () => {
    const user = userEvent.setup();
    signIn();
    renderWithProviders(<ClassicTopNav />);
    await user.click(screen.getByRole('button', { name: 'Hide server stats' }));
    expect(useUiStore.getState().classicStatBarOpen).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Show server stats' }));
    expect(useUiStore.getState().classicStatBarOpen).toBe(true);
  });

  it('greens the Log item while the log is quiet and reddens it at the alarm count', async () => {
    signIn();
    const view = renderWithProviders(<ClassicTopNav />);
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Log' })).toHaveAttribute('data-log-state', 'ok'));
    view.unmount();

    // One FATAL row is ZoneMinder's default alarm threshold.
    logTotals = { '-3': 1 };
    renderWithProviders(<ClassicTopNav />);
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Log' })).toHaveAttribute('data-log-state', 'alarm'));
  });

  it('lets the log state colour win over the plain nav link colour', async () => {
    // Legacy's `nav-link text-danger` paints the Log item red; a second
    // colour class on the same link would let the cascade pick cyan.
    logTotals = { '-3': 1 };
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const log = screen.getByRole('link', { name: 'Log' });
    await waitFor(() => expect(log).toHaveAttribute('data-log-state', 'alarm'));
    expect(log).toHaveClass('text-[#dc3545]');
    expect(log).not.toHaveClass('text-classic-nav-link');
    expect(log).not.toHaveClass('text-classic-nav-fg');
    // Other items keep the nav link colour.
    expect(screen.getByRole('link', { name: 'Events' })).toHaveClass('text-classic-nav-link');
  });

  it('keeps the log state colour on the Log item while it is the current page', async () => {
    pathname = '/logs';
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const log = screen.getByRole('link', { name: 'Log' });
    await waitFor(() => expect(log).toHaveAttribute('data-log-state', 'ok'));
    expect(log).toHaveClass('text-[#28a745]');
    expect(log).not.toHaveClass('text-classic-nav-fg');
  });

  it('Navbar Type Collapsed keeps the items behind a button and closes after a pick', async () => {
    signIn();
    useUiStore.setState({ classicNavbar: 'collapsed' });
    const user = userEvent.setup();
    renderWithProviders(<ClassicTopNav />);
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Toggle navigation' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(navNames()).toContain('Montage');
    await user.click(screen.getByRole('link', { name: 'Montage' }));
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  });

  it('Navbar Type Left moves the header to the side; Normal has a toggle only on a narrow screen', () => {
    signIn();
    useUiStore.setState({ classicNavbar: 'left' });
    const { unmount } = renderWithProviders(<ClassicTopNav />);
    expect(screen.getByRole('banner')).toHaveClass('lg:fixed', 'lg:w-56');
    expect(navNames()).toContain('Console');
    unmount();
    useUiStore.setState({ classicNavbar: 'normal' });
    renderWithProviders(<ClassicTopNav />);
    expect(screen.getByRole('banner')).not.toHaveClass('lg:fixed');
    expect(screen.getByRole('button', { name: 'Toggle navigation' }).parentElement).toHaveClass('md:hidden');
  });
});

describe('ClassicTopNav — narrow screens', () => {
  // jsdom applies no stylesheet, so the breakpoint is read from the classes:
  // `max-md:hidden` is what folds the menu below 768 px.
  const nav = () => document.getElementById('classic-main-nav')!;

  it('folds the menu behind Toggle navigation', async () => {
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const toggle = screen.getByRole('button', { name: 'Toggle navigation' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(nav()).toHaveClass('max-md:hidden');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(nav()).not.toHaveClass('max-md:hidden');
    await userEvent.click(toggle);
    expect(nav()).toHaveClass('max-md:hidden');
  });

  it('folds it again on the next page', async () => {
    signIn();
    const { rerender } = renderWithProviders(<ClassicTopNav />);
    await userEvent.click(screen.getByRole('button', { name: 'Toggle navigation' }));
    pathname = '/events';
    rerender(<ClassicTopNav />);
    expect(nav()).toHaveClass('max-md:hidden');
  });

  it('Toggle gauges flips the stat strip', async () => {
    signIn();
    renderWithProviders(<ClassicTopNav />);
    const gauges = screen.getByRole('button', { name: 'Toggle gauges' });
    expect(gauges).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(gauges);
    expect(useUiStore.getState().classicStatBarOpen).toBe(false);
    expect(gauges).toHaveAttribute('aria-expanded', 'false');
  });
});
