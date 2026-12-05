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

vi.mock('@tanstack/react-router', () => ({
  useRouterState: () => ({ location: { pathname: '/' } }),
  useNavigate: () => vi.fn(),
  Link: ({ children, to, ...rest }: { children: ReactNode; to?: string; [k: string]: unknown }) => (
    <a href={to ?? '#'} {...rest}>{children}</a>
  ),
}));

const { Sidebar } = await import('./Sidebar');

let logTotals: Record<string, number> = {};
const server = setupServer(
  http.get('/api/v3/logs', ({ request }) => {
    const level = new URL(request.url).searchParams.get('level') ?? '';
    return HttpResponse.json({ items: [], total: logTotals[level] ?? 0, per_page: 1, current_page: 1, last_page: 1 });
  }),
  http.get('/api/v3/configs', () => HttpResponse.json({ items: [], total: 0, per_page: 1000, current_page: 1, last_page: 1 })),
  http.get('/api/v3/me', () => HttpResponse.json({ kind: 'NOT_FOUND' }, { status: 404 })),
);
beforeAll(() => {
  // jsdom has no matchMedia; the sidebar asks whether it is on a desktop.
  window.matchMedia = ((query: string) => ({
    matches: true, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  useAuthStore.setState({
    accessToken: 't', refreshToken: 't', isAuthenticated: true,
    user: { iat: 0, exp: 0, user: 'admin', perms: { system: 'View' } } as unknown as UserClaims,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); logTotals = {}; });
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
