import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useSearch: () => ({}),
}));

const { default: LoginPage } = await import('./login');

/** Decodable and unexpired: the store only counts such a token as signed in. */
const TOKEN = `h.${btoa(JSON.stringify({ user: 'admin', exp: 4102444800 }))}.s`;

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'warn' }));
beforeEach(() => {
  useAuthStore.getState().clearAuth();
  navigate.mockClear();
});
afterEach(() => server.resetHandlers());
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

describe('Login page', () => {
  it('POSTs credentials, stores tokens and navigates home', async () => {
    let body: unknown = null;
    server.use(
      http.post('/api/v3/auth/login', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({
          access_token: TOKEN,
          refresh_token: 'r.s.t',
          token_type: 'Bearer',
          expires_in: 3600,
        });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<LoginPage />);

    await user.type(screen.getByLabelText('Username'), 'admin');
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(body).toEqual({ username: 'admin', password: 'secret' }));
    await waitFor(() => expect(useAuthStore.getState().accessToken).toBe(TOKEN));
    // Destination, not call shape: the target comes from `ZM_WEB_HOMEVIEW`
    // and defaults to the console, so this goes through `href`.
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ href: '/', replace: true }), { timeout: 4000 });
  });

  /** Sign in with `/me` and the config table answering, or not. */
  const signIn = async (home: { user?: string; site?: string } | 'down') => {
    server.use(
      http.post('/api/v3/auth/login', () => HttpResponse.json({
        access_token: TOKEN, refresh_token: 'r.s.t', token_type: 'Bearer', expires_in: 3600,
      })),
      http.get('/api/v3/me', () => (home === 'down'
        ? HttpResponse.json({ message: 'no' }, { status: 500 })
        : HttpResponse.json({ user: { id: 1, username: 'admin', home_view: home.user ?? '' } }))),
      http.get('/api/v3/configs', () => {
        const items = home !== 'down' && home.site ? [{ name: 'ZM_WEB_HOMEVIEW', value: home.site }] : [];
        return HttpResponse.json({ items, total: items.length, per_page: 1000, current_page: 1, last_page: 1 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<LoginPage />);
    await user.type(screen.getByLabelText('Username'), 'admin');
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    await waitFor(() => expect(navigate).toHaveBeenCalled(), { timeout: 4000 });
    expect(navigate).toHaveBeenCalledTimes(1);
    return (navigate.mock.calls[0][0] as { href: string }).href;
  };

  it('lands on the operator\'s own Home View before the site\'s', async () => {
    expect(await signIn({ user: 'montage', site: 'events' })).toBe('/montage');
  });

  it('lands on ZM_WEB_HOMEVIEW, which only loads after the sign-in', async () => {
    expect(await signIn({ site: 'events' })).toBe('/events');
  });

  it('still lands on the console when neither can be read', async () => {
    expect(await signIn('down')).toBe('/');
  });

  it('shows the backend error message when login fails', async () => {
    server.use(
      http.post('/api/v3/auth/login', () =>
        HttpResponse.json({ message: 'Bad credentials' }, { status: 401 }),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<LoginPage />);

    await user.type(screen.getByLabelText('Username'), 'admin');
    await user.type(screen.getByLabelText('Password'), 'nope');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(screen.getByText('Bad credentials')).toBeInTheDocument());
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });
});
