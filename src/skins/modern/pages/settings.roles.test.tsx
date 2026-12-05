/** Settings → Roles (modern): the table and the editor over the same hooks as classic. */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { configListHandler } from '@/test/msw/handlers';
import { makeRole } from '@/test/fixtures/optionsAdmin';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';

const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, ...rest }: { children: ReactNode; to?: string; params?: Record<string, string>; search?: unknown }) => {
    delete rest.search;
    return <a href={(to ?? '#').replace('$roleId', params?.roleId ?? '')} {...rest}>{children}</a>;
  },
  useSearch: () => ({}),
  useNavigate: () => mockNavigate,
}));
vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const ALL_EDIT = {
  stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
  groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
};
const ADMIN = { iat: 0, exp: 4102444800, user: 'admin', uid: 1, perms: ALL_EDIT };
const VIEWER = { ...ADMIN, user: 'ops', uid: 2, perms: { ...ALL_EDIT, system: 'View' } };
const signIn = (user: unknown = ADMIN) =>
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', isAuthenticated: true, user: user as never });

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  useToastStore.getState().clear();
  mockNavigate.mockClear();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

const paged = <T,>(items: T[]) => ({ items, total: items.length, per_page: 1000, current_page: 1, last_page: 1 });
const ROLES = [makeRole({ id: 1, name: 'Operators', events: 'Edit' })];

let sent: unknown[] = [];
function seed() {
  sent = [];
  server.use(
    http.get('/api/v3/me', () => HttpResponse.json({}, { status: 404 })),
    configListHandler({}),
    http.get('/api/v3/roles', () => HttpResponse.json(paged(ROLES))),
    http.get('/api/v3/roles/:id', () => HttpResponse.json(ROLES[0])),
    http.get('/api/v3/users', () => HttpResponse.json(paged([{ id: 5, username: 'kim', name: 'Kim', email: '', enabled: 1, role_id: 1 }]))),
    http.put('/api/v3/roles/:id', async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(ROLES[0]);
    }),
    http.delete('/api/v3/roles/:id', ({ params }) => {
      sent.push(`DELETE ${params.id}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/api/v3/monitors', () => HttpResponse.json(paged([
      { id: 4, name: 'Gate', sequence: 1, deleted: 0 },
      { id: 5, name: 'Yard', sequence: 2, deleted: 0 },
    ]))),
    // Group and monitor ids overlap on purpose (5): their radio sets must stay apart.
    http.get('/api/v3/groups', () => HttpResponse.json(paged([
      { id: 1, name: 'Outside', parent_id: null },
      { id: 5, name: 'Perimeter', parent_id: 1 },
    ]))),
    http.get('/api/v3/groups-monitors', () => HttpResponse.json(paged([{ id: 1, group_id: 1, monitor_id: 4 }]))),
    http.get('/api/v3/roles/:id/monitors-permissions', () =>
      HttpResponse.json([{ id: 1, role_id: 1, target_id: 5, permission: 'View' }])),
    http.get('/api/v3/roles/:id/groups-permissions', () => HttpResponse.json([])),
    http.put('/api/v3/roles/:id/:table/:target', async ({ request, params }) => {
      const body = await request.json();
      sent.push(`PUT ${params.table}/${params.target} ${(body as { permission: string }).permission}`);
      return HttpResponse.json({ id: 9, role_id: 1, target_id: Number(params.target), ...(body as object) });
    }),
    http.delete('/api/v3/roles/:id/:table/:target', ({ params }) => {
      sent.push(`DELETE ${params.table}/${params.target}`);
      return new HttpResponse(null, { status: 204 });
    }),
  );
}

describe('modern Settings → Roles', () => {
  it('lists roles with level pills and user counts; deletes the marked ones', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    const { default: Page } = await import('./settings.roles');
    renderWithProviders(<Page />);
    const link = await screen.findByRole('link', { name: 'Operators' });
    expect(link).toHaveAttribute('href', '/settings/roles/1');
    const row = link.closest('tr')!;
    expect(within(row).getByText('Edit')).toBeInTheDocument();
    await waitFor(() => expect(within(row).getAllByRole('cell').at(-1)).toHaveTextContent('1'));

    await user.click(screen.getByRole('button', { name: 'Add Role' }));
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/settings/roles/$roleId', params: { roleId: '0' } });

    await user.click(within(row).getByRole('checkbox', { name: 'Mark Operators' }));
    await user.click(screen.getByRole('button', { name: 'Delete selected (1)' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(sent).toEqual(['DELETE 1']));
  });

  it('read-only for a System viewer', async () => {
    signIn(VIEWER);
    seed();
    const { default: Page } = await import('./settings.roles');
    renderWithProviders(<Page />);
    await screen.findByText('Operators');
    expect(screen.queryByRole('button', { name: 'Add Role' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('the editor saves changed levels and lists the role’s users', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    const { default: Page } = await import('./settings.roles.edit');
    renderWithProviders(<Page roleId={1} />);
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Operators'));
    expect(await screen.findByRole('link', { name: 'kim' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Control'), 'View');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual([{ control: 'View' }]));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/settings/roles' }));
  });

  it('the editor shows group and monitor tables and saves only the radios that changed', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    const { default: Page } = await import('./settings.roles.edit');
    renderWithProviders(<Page roleId={1} />);
    const groups = await screen.findByRole('region', { name: 'Groups Permissions' });
    const monitors = screen.getByRole('region', { name: 'Monitor Permissions' });
    expect(await within(groups).findByRole('radio', { name: 'Outside: Inherit' })).toBeChecked();
    expect(within(groups).getByText('Gate')).toBeInTheDocument();
    expect(within(groups).getByText('Perimeter').closest('td')).toHaveAttribute('data-depth', '1');
    await waitFor(() => expect(within(monitors).getByRole('radio', { name: 'Yard: View' })).toBeChecked());
    expect(within(monitors).getByText('#4')).toBeInTheDocument();

    await user.click(within(monitors).getByRole('radio', { name: 'Yard: Inherit' }));
    await user.click(within(monitors).getByRole('radio', { name: 'Gate: Edit' }));
    await user.click(within(groups).getByRole('radio', { name: 'Perimeter: None' }));
    // Group 5 and monitor 5 each keep their own choice.
    expect(within(monitors).getByRole('radio', { name: 'Yard: Inherit' })).toBeChecked();
    expect(within(groups).getByRole('radio', { name: 'Perimeter: None' })).toBeChecked();
    expect(within(monitors).getByRole('radio', { name: 'Yard: Inherit' })).not.toHaveAttribute(
      'name',
      within(groups).getByRole('radio', { name: 'Perimeter: None' }).getAttribute('name')!,
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/settings/roles' }));
    expect([...sent].sort()).toEqual([
      'DELETE monitors-permissions/5',
      'PUT groups-permissions/5 None',
      'PUT monitors-permissions/4 Edit',
    ]);
  });

  it('the editor hides the groups table without Groups Edit and reports a failed load', async () => {
    signIn({ ...ADMIN, perms: { ...ALL_EDIT, groups: 'View' } });
    seed();
    server.use(http.get('/api/v3/roles/:id/monitors-permissions', () => HttpResponse.json({ error: 'x' }, { status: 500 })));
    const { default: Page } = await import('./settings.roles.edit');
    renderWithProviders(<Page roleId={1} />);
    const monitors = await screen.findByRole('region', { name: 'Monitor Permissions' });
    expect(await within(monitors).findByText('Could not load permissions.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Groups Permissions' })).toBeNull();
  });

  it('the editor says when there are no groups or monitors', async () => {
    signIn();
    seed();
    server.use(
      http.get('/api/v3/monitors', () => HttpResponse.json(paged([]))),
      http.get('/api/v3/groups', () => HttpResponse.json(paged([]))),
    );
    const { default: Page } = await import('./settings.roles.edit');
    renderWithProviders(<Page roleId={0} />);
    expect(await screen.findByText('No groups defined.')).toBeInTheDocument();
    expect(screen.getByText('No monitors.')).toBeInTheDocument();
  });
});
