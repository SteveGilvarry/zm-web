/** Settings → Menu (modern): draft edits, Save / Discard, sorting, Reset behind a confirm. */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { defaultMenu } from '@/test/fixtures/optionsAdmin';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';

vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const ALL_EDIT = {
  stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
  groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
};
const ADMIN = { iat: 0, exp: 4102444800, user: 'admin', uid: 1, perms: ALL_EDIT };
const signIn = () =>
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', isAuthenticated: true, user: ADMIN as never });

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  useToastStore.getState().clear();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

let sent: unknown[] = [];
let resets = 0;
function seed() {
  sent = [];
  resets = 0;
  let items = defaultMenu().slice(0, 3);
  server.use(
    http.get('/api/v3/me', () => HttpResponse.json({}, { status: 404 })),
    http.get('/api/v3/configs', () => HttpResponse.json({ items: [], total: 0, per_page: 1000, current_page: 1, last_page: 1 })),
    http.get('/api/v3/menu-items', () => HttpResponse.json(items)),
    http.post('/api/v3/menu-items/reset', () => {
      resets++;
      items = defaultMenu();
      return HttpResponse.json(items);
    }),
    http.put('/api/v3/menu-items/:id', async ({ request, params }) => {
      sent.push({ id: Number(params.id), body: await request.json() });
      return HttpResponse.json(defaultMenu()[0]);
    }),
  );
}

describe('modern Settings → Menu', () => {
  it('Save is off until something changes; Discard drops the draft; Save sends it', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    const { default: Page } = await import('./settings.menu');
    renderWithProviders(<Page />);
    await screen.findByText('Console');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'Enable Watch' }));
    expect(save).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByRole('checkbox', { name: 'Enable Watch' })).toBeChecked();

    await user.click(screen.getByRole('button', { name: /Sort/ }));
    await user.click(screen.getByRole('button', { name: 'Move Console down' }));
    await user.type(screen.getByLabelText('Custom Label for Montage'), 'Wall');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent).toEqual([
      { id: 2, body: { sort_order: 10 } },
      { id: 1, body: { sort_order: 20 } },
      // Renumbering touches every row: Montage goes 20 → 30.
      { id: 3, body: { label: 'Wall', sort_order: 30 } },
    ]);
    // Rows show the dashboard route a built-in opens.
    const consoleRow = screen.getByRole('checkbox', { name: 'Enable Console' }).closest('tr')!;
    expect(within(consoleRow).getByText('/')).toBeInTheDocument();
  });

  it('Reset asks first; Cancel sends nothing', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    const { default: Page } = await import('./settings.menu');
    renderWithProviders(<Page />);
    await screen.findByText('Console');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Put back the default navigation entries?');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(resets).toBe(0);
  });

  it('confirmed Reset POSTs once, discards the draft, lists the defaults and refreshes the navbar menu', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    const { default: Page } = await import('./settings.menu');
    const { queryClient } = renderWithProviders(<Page />);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByText('Console');
    await user.click(screen.getByRole('checkbox', { name: 'Enable Watch' }));
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(defaultMenu().length + 1));
    expect(resets).toBe(1);
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Enable Watch' })).toBeChecked();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['system', 'menu'] });
    expect(sent).toHaveLength(0);
  });

  it('a refused Reset is shown and the table stays', async () => {
    signIn();
    seed();
    server.use(http.post('/api/v3/menu-items/reset', () => HttpResponse.json({ error: 'Needs System Edit' }, { status: 403 })));
    const user = userEvent.setup();
    const { default: Page } = await import('./settings.menu');
    renderWithProviders(<Page />);
    await screen.findByText('Console');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });
});
