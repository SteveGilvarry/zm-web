/**
 * The modern sidebar's Log item carries legacy's `logState()` as a small
 * state mark: none while the log is quiet, warn at the alert counts, danger
 * at the alarm counts.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import type { UserClaims } from '@/types';
import { defaultMenu, makeMenuItem } from '@/test/fixtures/optionsAdmin';
import type { MenuItem } from '@/api/menuItems';

vi.mock('@tanstack/react-router', () => ({
  useRouterState: () => ({ location: { pathname: '/' } }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to, ...rest }: { children: ReactNode; to?: string; [k: string]: unknown }) => (
    <a href={to ?? '#'} {...rest}>{children}</a>
  ),
}));

const { Sidebar } = await import('./Sidebar');

let logTotals: Record<string, number> = {};
let menu: MenuItem[] | 'fail' = [];
let configRows: Array<{ name: string; value: string }> = [];
let desktop = true;
const server = setupServer(
  http.get('/api/v3/system/menu', () => (menu === 'fail'
    ? HttpResponse.json({ error: 'x' }, { status: 500 })
    : HttpResponse.json(menu))),
  http.get('/api/v3/logs', ({ request }) => {
    const level = new URL(request.url).searchParams.get('level') ?? '';
    return HttpResponse.json({ items: [], total: logTotals[level] ?? 0, per_page: 1, current_page: 1, last_page: 1 });
  }),
  http.get('/api/v3/configs', () => HttpResponse.json({ items: configRows, total: configRows.length, per_page: 1000, current_page: 1, last_page: 1 })),
  http.get('/api/v3/me', () => HttpResponse.json({ kind: 'NOT_FOUND' }, { status: 404 })),
);
beforeAll(() => {
  // jsdom has no matchMedia; the sidebar asks whether it is on a desktop.
  window.matchMedia = ((query: string) => ({
    matches: desktop, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  useAuthStore.setState({
    accessToken: 't', refreshToken: 't', isAuthenticated: true,
    user: { iat: 0, exp: 0, user: 'admin', perms: { system: 'View' } } as unknown as UserClaims,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); logTotals = {}; menu = []; configRows = []; desktop = true; });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

describe('Sidebar — Log state', () => {
  it('shows no mark while the log is quiet', async () => {
    renderWithProviders(<Sidebar />);
    await screen.findByRole('link', { name: 'Log' });
    // Give the four count queries time to land.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('nav-state-/logs')).toBeNull();
  });

  it('marks the Log item danger at the alarm counts (one FATAL by default)', async () => {
    logTotals = { '-3': 1 };
    renderWithProviders(<Sidebar />);
    await waitFor(() => expect(screen.getByTestId('nav-state-/logs')).toHaveClass('bg-danger'));
    expect(screen.getByRole('img', { name: 'Log has errors' })).toBeInTheDocument();
  });

  it('marks it warn at the alert counts (one ERROR by default)', async () => {
    logTotals = { '-2': 1 };
    renderWithProviders(<Sidebar />);
    await waitFor(() => expect(screen.getByTestId('nav-state-/logs')).toHaveClass('bg-warn'));
  });
});

describe('Sidebar — collapse toggle', () => {
  it('offers the toggle on a desktop', () => {
    renderWithProviders(<Sidebar />);
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
  });

  it('leaves it out of the phone-width drawer, where collapse does nothing', () => {
    desktop = false;
    renderWithProviders(<Sidebar />);
    expect(screen.queryByRole('button', { name: /sidebar/, hidden: true })).toBeNull();
  });
});

describe('Sidebar — account sheet', () => {
  it('names the account button after the visible username, so the name contains what is seen', () => {
    renderWithProviders(<Sidebar />);
    expect(screen.getByRole('button', { name: 'Account admin' })).toHaveTextContent('admin');
  });

  it('opens from the avatar, makes no /sessions request and shows no logged-in list', async () => {
    // zm-api removed /sessions (zm-api#198); the list waits on a replacement route.
    const seen: string[] = [];
    const onStart = ({ request }: { request: Request }) => { seen.push(new URL(request.url).pathname); };
    server.events.on('request:start', onStart);
    renderWithProviders(<Sidebar />);
    await userEvent.click(screen.getByRole('button', { name: 'Account admin' }));
    const dialog = await screen.findByRole('dialog');
    await new Promise((r) => setTimeout(r, 50));
    server.events.removeListener('request:start', onStart);
    expect(within(dialog).getByText('Signed in as admin')).toBeInTheDocument();
    expect(seen.filter((p) => p.includes('/sessions'))).toEqual([]);
    expect(within(dialog).queryByText('Other logged in users')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Log out' })).toBeInTheDocument();
  });
});

describe('Sidebar — Change password', () => {
  const openSheet = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Account admin' }));
    return screen.findByRole('dialog');
  };

  it('is offered in the sidebar and the account sheet with ZM_USER_SELF_EDIT on', async () => {
    configRows = [{ name: 'ZM_USER_SELF_EDIT', value: '1' }];
    renderWithProviders(<Sidebar />);
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument();
    const sheet = await openSheet();
    expect(within(sheet).getByRole('button', { name: 'Change password' })).toBeInTheDocument();
  });

  it('is left out of both with it off, as legacy refuses the edit', async () => {
    configRows = [{ name: 'ZM_USER_SELF_EDIT', value: '0' }];
    renderWithProviders(<Sidebar />);
    await new Promise((r) => setTimeout(r, 50));
    const sheet = await openSheet();
    expect(within(sheet).getByRole('button', { name: 'Log out' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change password', hidden: true })).toBeNull();
  });
});

describe('Sidebar — follows the operator menu (MenuItems)', () => {
  const ALL = { stream: 'View', events: 'View', control: 'View', monitors: 'View', groups: 'View', system: 'Edit' };
  beforeAll(() => {
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin', perms: ALL } as unknown as UserClaims });
  });
  afterAll(() => {
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin', perms: { system: 'View' } } as unknown as UserClaims });
  });
  const linkNames = () => within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link').map((a) => a.textContent);
  const settle = () => new Promise((r) => setTimeout(r, 50));

  it('the default menu gives the same links in the same order as the fixed list', async () => {
    menu = 'fail';
    const { unmount } = renderWithProviders(<Sidebar />);
    await settle();
    const fixed = linkNames();
    unmount();
    menu = defaultMenu();
    renderWithProviders(<Sidebar />);
    await settle();
    expect(linkNames()).toEqual(fixed);
    expect(fixed.slice(0, 5)).toEqual(['Console', 'Monitors', 'Cycle', 'Montage', 'Review']);
  });

  it('hides a disabled row, shows a custom label as stored, and keeps pages with no row', async () => {
    menu = defaultMenu().map((row) => (
      row.menu_key === 'Montage' ? { ...row, enabled: false }
        : row.menu_key === 'Events' ? { ...row, label: 'Recordings' }
          : row));
    renderWithProviders(<Sidebar />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    await waitFor(() => expect(within(nav).getByRole('link', { name: 'Recordings' })).toHaveAttribute('href', '/events'));
    expect(within(nav).queryByRole('link', { name: 'Montage' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Events' })).toBeNull();
    // No MenuItems row: always listed, so the menu editor is one click away.
    expect(within(nav).getByRole('link', { name: 'Menu' })).toHaveAttribute('href', '/settings/menu');
    expect(within(nav).getByRole('link', { name: 'Monitors' })).toBeInTheDocument();
  });

  it('reorders entries by sort order', async () => {
    menu = [
      makeMenuItem({ id: 1, menu_key: 'Console', sort_order: 1 }),
      makeMenuItem({ id: 2, menu_key: 'MontageReview', sort_order: 2 }),
      makeMenuItem({ id: 3, menu_key: 'Watch', sort_order: 3 }),
      makeMenuItem({ id: 4, menu_key: 'Montage', sort_order: 4 }),
      makeMenuItem({ id: 5, menu_key: 'Events', sort_order: 5 }),
    ];
    renderWithProviders(<Sidebar />);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Log' })).toBeNull());
    expect(linkNames().slice(0, 6)).toEqual(['Console', 'Monitors', 'Review', 'Cycle', 'Montage', 'Events']);
  });

  it('follows the menu order across the groups, with an added link where the menu has it', async () => {
    menu = [
      makeMenuItem({ id: 1, menu_key: 'Log', sort_order: 1 }),
      makeMenuItem({ id: 2, menu_key: 'Events', sort_order: 2 }),
      makeMenuItem({ id: 3, menu_key: 'Wiki', sort_order: 3, link: 'https://wiki.example.com' }),
      makeMenuItem({ id: 4, menu_key: 'Console', sort_order: 4 }),
      makeMenuItem({ id: 5, menu_key: 'Montage', sort_order: 5 }),
    ];
    renderWithProviders(<Sidebar />);
    await screen.findByRole('link', { name: 'Wiki' });
    expect(linkNames().slice(0, 6)).toEqual(['Log', 'Events', 'Wiki', 'Console', 'Monitors', 'Montage']);
    // The pages with no menu row stay reachable below, once each.
    expect(linkNames()).toContain('Menu');
    expect(new Set(linkNames()).size).toBe(linkNames().length);
  });

  it('keeps the fixed list while the menu request fails', async () => {
    menu = 'fail';
    renderWithProviders(<Sidebar />);
    await settle();
    expect(screen.getByRole('link', { name: 'Montage' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Events' })).toBeInTheDocument();
  });

  it('lists an operator-added link, opening outside links in a new tab', async () => {
    menu = [...defaultMenu(), makeMenuItem({ id: 50, menu_key: 'Wiki', sort_order: 500, link: 'https://wiki.example.com' })];
    renderWithProviders(<Sidebar />);
    const link = await screen.findByRole('link', { name: 'Wiki' });
    expect(link).toHaveAttribute('href', 'https://wiki.example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('shows the three help links when ZM_HOME_ABOUT is on', async () => {
    configRows = [{ name: 'ZM_HOME_ABOUT', value: '1' }];
    renderWithProviders(<Sidebar />);
    const docs = await screen.findByRole('link', { name: 'Documentation' });
    expect(docs).toHaveAttribute('href', 'https://zoneminder.readthedocs.io/en/stable/');
    expect(docs).toHaveAttribute('target', '_blank');
    expect(docs).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'ZoneMinder' })).toHaveAttribute('href', 'https://zoneminder.com/');
    expect(screen.getByRole('link', { name: 'Support' })).toHaveAttribute('href', 'https://forums.zoneminder.com/');
  });

  it('leaves the help links out when ZM_HOME_ABOUT is off', async () => {
    configRows = [{ name: 'ZM_HOME_ABOUT', value: '0' }];
    renderWithProviders(<Sidebar />);
    await settle();
    expect(screen.queryByRole('link', { name: 'Documentation' })).toBeNull();
  });
});
