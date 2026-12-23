import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { pickChosenSingle } from '@/test/chosen';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';

vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/skins/registry', () => ({
  skins: {
    modern: { id: 'modern', name: 'Modern', description: 'A live wall and dense tables.', colorSchemes: ['light', 'dark'] },
    classic: { id: 'classic', name: 'Classic ZoneMinder', description: 'Legacy tables.', colorSchemes: ['light'] },
  },
  skinIds: ['modern', 'classic'],
  useSkin: () => ({ id: 'classic', name: 'Classic ZoneMinder', description: 'Legacy tables.', colorSchemes: ['light'] }),
}));

const mockSearch: { category?: string } = {};
const mockNavigate = vi.fn((opts: { search?: (prev: Record<string, unknown>) => Record<string, unknown> }) => {
  const next = opts.search?.({ ...mockSearch }) ?? {};
  delete mockSearch.category;
  if (typeof next.category === 'string') mockSearch.category = next.category;
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to?: string; search?: unknown }) => {
    delete rest.search; // router-only prop; not a DOM attribute
    return <a href={to ?? '#'} {...rest}>{children}</a>;
  },
  useSearch: () => ({ ...mockSearch }),
  useNavigate: () => mockNavigate,
}));

const { default: ClassicOptionsPage } = await import('./settings.options');

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: { iat: 0, exp: 4102444800, user: 'admin', uid: 1 }, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'warn' });
});
afterEach(() => {
  server.resetHandlers();
  delete mockSearch.category;
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

const CONFIGS = [
  { id: 1, name: 'ZM_OPT_USE_AUTH', value: '1', type: 'boolean', category: 'system', readonly: 0, prompt: 'Authenticate user logins', default_value: 'yes' },
  { id: 2, name: 'ZM_WEB_TITLE', value: 'ZoneMinder', type: 'string', category: 'web', readonly: 0, prompt: 'Site title', default_value: 'ZoneMinder' },
  { id: 3, name: 'ZM_WEB_H_REFRESH_MAIN', value: '60', type: 'integer', category: 'highband', readonly: 0 },
  { id: 4, name: 'ZM_MQTT_ENABLED', value: '0', type: 'boolean', category: 'MQTT', readonly: 0, prompt: 'Enable MQTT' },
  { id: 5, name: 'ZM_X10_HOUSE_CODE', value: 'A', type: 'string', category: 'x10', readonly: 0 },
  { id: 6, name: 'ZM_WEB_HOMEVIEW', value: 'console', type: 'string', category: 'web', readonly: 0, prompt: 'The view to show after login' },
];

function seed(x10 = '0') {
  server.use(
    http.get('/api/v3/system/status', () => HttpResponse.json({ running: true, daemons: [] })),
    http.get('/api/v3/host/getVersion', () => HttpResponse.json({ version: '1.37.0', api_version: '3.0' })),
    http.get('/api/v3/daemons', () => HttpResponse.json({ daemons: [] })),
    // `useZmConfig` reads the whole table in one request (`page_size=1000`);
    // the page lists only the rows it renders. The gate belongs to the
    // former, or it would change the rail's category counts.
    http.get('/api/v3/configs', ({ request }) => {
      const wholeTable = new URL(request.url).searchParams.get('page_size') === '1000';
      const items = wholeTable
        ? [...CONFIGS, { id: 0, name: 'ZM_OPT_X10', value: x10, type: 'boolean', category: 'x10', readonly: 0, private: 0, system: 0 }]
        : CONFIGS;
      return HttpResponse.json({ items, total: items.length, per_page: 500, current_page: 1, last_page: 1 });
    }),
  );
}

describe('Classic Options page', () => {
  it('renders the legacy tab rail without bandwidth tabs and with the sub-pages', async () => {
    seed();
    // Legacy opens on System; no ?category= needed.
    renderWithProviders(<ClassicOptionsPage />);
    await waitFor(() => expect(screen.getByText('Authenticate user logins')).toBeInTheDocument());
    const rail = screen.getByRole('navigation', { name: 'Options' });
    const labels = within(rail).getAllByRole('listitem').map((li) => li.textContent);
    expect(labels).toEqual([
      'This Session', 'System', 'API', 'Servers', 'Storage', 'Display', 'Users', 'Roles', 'Groups',
      'Control', 'Encoder Templates', 'Privacy', 'MQTT', 'Menu', 'Scheduled Tasks', 'AI Datasets', 'AI Models', 'AI Classes', 'Run State',
    ]);
    expect(within(rail).getByRole('link', { name: 'API' })).toHaveAttribute('href', '/settings/api-tokens');
    expect(within(rail).getByRole('link', { name: 'AI Models' })).toHaveAttribute('href', '/settings/ai/models');
    expect(within(rail).getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/settings/users');
    expect(within(rail).getByRole('link', { name: 'Groups' })).toHaveAttribute('href', '/groups');
    // bandwidth rows never show
    expect(screen.queryByText('WEB_H_REFRESH_MAIN')).not.toBeInTheDocument();
    // the prompt sits under the input
    expect(screen.getByText('Authenticate user logins')).toBeInTheDocument();
  });

  it('adds the X10 tab when ZM_OPT_X10 is on', async () => {
    seed('1');
    renderWithProviders(<ClassicOptionsPage />);
    const rail = screen.getByRole('navigation', { name: 'Options' });
    await waitFor(() => expect(within(rail).getByRole('button', { name: 'X10' })).toBeInTheDocument());
  });

  it('category tabs switch in place and write ?category=', async () => {
    seed();
    const user = userEvent.setup();
    mockSearch.category = 'web';
    renderWithProviders(<ClassicOptionsPage />);
    await waitFor(() => expect(screen.getByLabelText('WEB_TITLE')).toHaveValue('ZoneMinder'));
    const rail = screen.getByRole('navigation', { name: 'Options' });
    await user.click(within(rail).getByRole('button', { name: 'MQTT' }));
    expect(mockSearch.category).toBe('MQTT');
  });

  it('draws an option with a list of choices as a Chosen single select', async () => {
    seed();
    const user = userEvent.setup();
    mockSearch.category = 'web';
    renderWithProviders(<ClassicOptionsPage />);
    // `select.chosen` (options.php:339-355), named by the row's label.
    const home = await screen.findByLabelText('WEB_HOMEVIEW');
    expect(home).toBe(screen.getByRole('combobox', { name: 'WEB_HOMEVIEW' }));
    expect(home).toHaveTextContent('Console');
    await pickChosenSingle(user, 'WEB_HOMEVIEW', 'Events');
    expect(screen.getByLabelText('WEB_HOMEVIEW')).toHaveTextContent('Events');
  });

  it('?category=display is This Session: the hint, Save and the Skin select', async () => {
    seed();
    const user = userEvent.setup();
    mockSearch.category = 'display';
    useUiStore.setState({ skin: 'classic' });
    renderWithProviders(<ClassicOptionsPage />);
    // `select#skin.chosen` (options.php:72).
    const select = await screen.findByLabelText('Skin');
    expect(select).toBe(screen.getByRole('combobox', { name: 'Skin' }));
    expect(select).toHaveTextContent('classic');
    // Legacy's ThisSessionHint word for word (options.php:63, en_gb.php:871).
    expect(screen.getByText('These settings apply to this browser session only. They are kept in a cookie rather than saved on the server, so they do not affect other sessions or other users.')).toBeInTheDocument();
    expect(screen.queryByLabelText('WEB_TITLE')).not.toBeInTheDocument();

    await pickChosenSingle(user, 'Skin', 'modern');
    expect(useUiStore.getState().skin).not.toBe('modern');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(useUiStore.getState().skin).toBe('modern');
  });

  it('This Session sets the Navbar Type on Save and remembers it', async () => {
    seed();
    const user = userEvent.setup();
    mockSearch.category = 'display';
    useUiStore.setState({ skin: 'classic', classicNavbar: 'normal' });
    renderWithProviders(<ClassicOptionsPage />);
    const group = await screen.findByRole('radiogroup', { name: 'Navbar Type' });
    expect(within(group).getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['normal', 'collapsed', 'left']);
    expect(within(group).getByRole('radio', { name: 'Normal' })).toBeChecked();
    await user.click(within(group).getByRole('radio', { name: 'Left' }));
    expect(useUiStore.getState().classicNavbar).toBe('normal');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(useUiStore.getState().classicNavbar).toBe('left');
    expect(JSON.parse(localStorage.getItem('zm-ui')!).state.classicNavbar).toBe('left');
    useUiStore.setState({ classicNavbar: 'normal' });
  });
});
