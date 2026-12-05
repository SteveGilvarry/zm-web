/**
 * The role editor (classic): legacy `role.php` — Role Details, Global
 * Permissions, Assigned Users; Save / Cancel; name required and unique.
 */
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
  Link: ({ children, to, search, ...rest }: { children: ReactNode; to?: string; search?: { uid?: number } }) => (
    <a href={`${to ?? '#'}${search?.uid != null ? `?uid=${search.uid}` : ''}`} {...rest}>{children}</a>
  ),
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

function signIn(user: unknown = ADMIN) {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', isAuthenticated: true, user: user as never });
}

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

const OPS = makeRole({ id: 3, name: 'Operators', description: 'Day shift', events: 'Edit', monitors: 'View' });
const ROLES = [OPS, makeRole({ id: 4, name: 'Auditors' })];
const USERS = [
  { id: 7, username: 'zoe', name: 'Zoe Z', email: '', enabled: 1, role_id: 3 },
  { id: 8, username: 'al', name: 'Al A', email: '', enabled: 1, role_id: 3 },
  { id: 9, username: 'other', name: '', email: '', enabled: 1, role_id: 4 },
];

let sent: Array<{ method: string; path: string; body: unknown }> = [];
function seed(snapshots = '0') {
  sent = [];
  server.use(
    http.get('/api/v3/me', () => HttpResponse.json({}, { status: 404 })),
    configListHandler({ ZM_FEATURES_SNAPSHOTS: snapshots }),
    http.get('/api/v3/roles', () => HttpResponse.json(paged(ROLES))),
    http.get('/api/v3/roles/:id', ({ params }) => {
      const role = ROLES.find((r) => r.id === Number(params.id));
      return role ? HttpResponse.json(role) : HttpResponse.json({ error: 'not found' }, { status: 404 });
    }),
    http.get('/api/v3/users', () => HttpResponse.json(paged(USERS))),
    http.put('/api/v3/roles/:id', async ({ request, params }) => {
      sent.push({ method: 'PUT', path: `/roles/${params.id}`, body: await request.json() });
      return HttpResponse.json(OPS);
    }),
    http.post('/api/v3/roles', async ({ request }) => {
      const body = await request.json();
      sent.push({ method: 'POST', path: '/roles', body });
      return HttpResponse.json({ ...makeRole(), ...(body as object), id: 9 }, { status: 201 });
    }),
    http.get('/api/v3/monitors', () => HttpResponse.json(paged([
      { id: 5, name: 'Yard', sequence: 2, deleted: 0 },
      { id: 4, name: 'Gate', sequence: 1, deleted: 0 },
    ]))),
    http.get('/api/v3/groups', () => HttpResponse.json(paged([
      { id: 1, name: 'Outside', parent_id: null },
      { id: 2, name: 'Perimeter', parent_id: 1 },
    ]))),
    http.get('/api/v3/groups-monitors', () => HttpResponse.json(paged([
      { id: 1, group_id: 1, monitor_id: 4 },
      { id: 2, group_id: 1, monitor_id: 5 },
    ]))),
    http.get('/api/v3/roles/:id/monitors-permissions', () =>
      HttpResponse.json([{ id: 1, role_id: 3, target_id: 5, permission: 'View' }])),
    http.get('/api/v3/roles/:id/groups-permissions', () =>
      HttpResponse.json([{ id: 2, role_id: 3, target_id: 2, permission: 'Edit' }])),
    http.put('/api/v3/roles/:id/:table/:target', async ({ request, params }) => {
      const body = await request.json();
      sent.push({ method: 'PUT', path: `/roles/${params.id}/${params.table}/${params.target}`, body });
      return HttpResponse.json({ id: 50, role_id: Number(params.id), target_id: Number(params.target), ...(body as object) });
    }),
    http.delete('/api/v3/roles/:id/:table/:target', ({ params }) => {
      sent.push({ method: 'DELETE', path: `/roles/${params.id}/${params.table}/${params.target}`, body: null });
      return new HttpResponse(null, { status: 204 });
    }),
  );
}

const radios = (group: HTMLElement) =>
  within(group).getAllByRole('radio').map((r) => [(r.closest('label') as HTMLElement).textContent?.trim(), (r as HTMLInputElement).checked]);

async function mount(roleId: number) {
  const { default: Page } = await import('./settings.roles.edit');
  return renderWithProviders(<Page roleId={roleId} />);
}

describe('ClassicRoleEditorPage', () => {
  it('fills Role Details and Global Permissions from the role, and lists its users', async () => {
    signIn();
    seed();
    await mount(3);
    expect(await screen.findByRole('heading', { name: 'Role - Operators' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Operators'));
    expect(screen.getByLabelText('Description')).toHaveValue('Day shift');
    expect(screen.getByLabelText('Events')).toHaveValue('Edit');
    expect(screen.getByLabelText('Monitors')).toHaveValue('View');
    // Stream offers None/View only; Monitors adds Create.
    expect([...(screen.getByLabelText('Stream') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['None', 'View']);
    expect([...(screen.getByLabelText('Monitors') as HTMLSelectElement).options].map((o) => o.value))
      .toEqual(['None', 'View', 'Edit', 'Create']);
    // Snapshots only with ZM_FEATURES_SNAPSHOTS.
    expect(screen.queryByLabelText('Snapshots')).toBeNull();

    const assigned = screen.getByRole('group', { name: 'Assigned Users' });
    const links = await within(assigned).findAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['al', 'zoe']);
    expect(links[1]).toHaveAttribute('href', '/settings/users?uid=7');
  });

  it('shows the Snapshots select when snapshots are on', async () => {
    signIn();
    seed('1');
    await mount(3);
    expect(await screen.findByLabelText('Snapshots')).toBeInTheDocument();
  });

  it('Save sends only the changed fields and returns to the list', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount(3);
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Operators'));
    await user.selectOptions(screen.getByLabelText('System'), 'View');
    await user.clear(screen.getByLabelText('Description'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ method: 'PUT', path: '/roles/3', body: { system: 'View', description: null } });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/settings/roles' }));
  });

  it('rid 0 creates: blank form, no Assigned Users, POST with every level', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount(0);
    expect(screen.getByLabelText('Name')).toHaveAttribute('placeholder', 'New Role');
    expect(screen.queryByRole('group', { name: 'Assigned Users' })).toBeNull();
    await user.type(screen.getByLabelText('Name'), 'Night');
    await user.selectOptions(screen.getByLabelText('Stream'), 'View');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      method: 'POST',
      path: '/roles',
      body: {
        name: 'Night', stream: 'View', events: 'None', control: 'None', monitors: 'None',
        groups: 'None', snapshots: 'None', system: 'None', devices: 'None',
      },
    });
  });

  it('refuses a blank or duplicate name, as actions/role.php does', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount(0);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Role name is required');
    await user.type(screen.getByLabelText('Name'), 'Auditors');
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Auditors'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('There already exists a role with this Name');
    expect(sent).toHaveLength(0);
  });

  it('Cancel and Back return to the list', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount(3);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(mockNavigate).toHaveBeenCalledTimes(2);
  });

  it('says "No users assigned" for an unused role', async () => {
    signIn();
    seed();
    server.use(http.get('/api/v3/users', () => HttpResponse.json(paged([]))));
    await mount(3);
    expect(await screen.findByText('No users assigned to this role')).toBeInTheDocument();
  });

  it('Groups Permissions reproduces role.php: tree rows "Id Name", monitors, Inherit/None/View/Edit radios', async () => {
    signIn();
    seed();
    await mount(3);
    const fs = await screen.findByRole('group', { name: 'Groups Permissions' });
    const table = within(fs).getByRole('table');
    const head = within(table).getAllByRole('columnheader');
    expect(head.map((h) => h.textContent)).toEqual(['Name', 'Monitors', 'Permission']);
    // max depth 1: Name spans two columns.
    expect(head[0]).toHaveAttribute('colspan', '2');
    const outside = await within(fs).findByRole('radiogroup', { name: '1 Outside' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getAllByRole('cell')[0]).toHaveTextContent('1 Outside');
    expect(within(rows[0]).getAllByRole('cell')[1]).toHaveTextContent('Gate, Yard');
    // The child gets one empty indent cell, then a name cell one narrower.
    const childCells = within(rows[1]).getAllByRole('cell');
    expect(childCells[0].textContent?.trim()).toBe('');
    expect(childCells[1]).toHaveTextContent('2 Perimeter');
    expect(childCells[1]).toHaveAttribute('colspan', '1');
    expect(radios(outside)).toEqual([['Inherit', true], ['None', false], ['View', false], ['Edit', false]]);
    await waitFor(() => expect(radios(within(fs).getByRole('radiogroup', { name: '2 Perimeter' }))[3]).toEqual(['Edit', true]));
    expect(within(outside).getByLabelText('Inherit')).toHaveAttribute('name', 'group_permission[1]');
  });

  it('Monitor Permissions lists monitors by Sequence: Id, Name, radios with the stored level', async () => {
    signIn();
    seed();
    await mount(3);
    const fs = await screen.findByRole('group', { name: 'Monitor Permissions' });
    const table = within(fs).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Id', 'Name', 'Permission']);
    await within(fs).findByRole('radiogroup', { name: 'Gate' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell').slice(0, 2).map((c) => c.textContent))).toEqual([['4', 'Gate'], ['5', 'Yard']]);
    await waitFor(() => expect(radios(within(fs).getByRole('radiogroup', { name: 'Yard' }))[2]).toEqual(['View', true]));
  });

  it('Save writes the radios that changed: PUT a level, DELETE back to Inherit', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount(3);
    const yard = await screen.findByRole('radiogroup', { name: 'Yard' });
    await waitFor(() => expect(within(yard).getByLabelText('View')).toBeChecked());
    await user.click(within(yard).getByLabelText('Inherit'));
    await user.click(within(screen.getByRole('radiogroup', { name: 'Gate' })).getByLabelText('Edit'));
    await user.click(within(screen.getByRole('radiogroup', { name: '1 Outside' })).getByLabelText('None'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/settings/roles' }));
    expect(sent).toHaveLength(3);
    expect(sent).toEqual(expect.arrayContaining([
      { method: 'PUT', path: '/roles/3/groups-permissions/1', body: { permission: 'None' } },
      { method: 'PUT', path: '/roles/3/monitors-permissions/4', body: { permission: 'Edit' } },
      { method: 'DELETE', path: '/roles/3/monitors-permissions/5', body: null },
    ]));
  });

  it('a new role shows both tables at Inherit and writes rows after the create', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount(0);
    const gate = await screen.findByRole('radiogroup', { name: 'Gate' });
    expect(within(gate).getByLabelText('Inherit')).toBeChecked();
    expect(within(await screen.findByRole('radiogroup', { name: '2 Perimeter' })).getByLabelText('Inherit')).toBeChecked();
    await user.type(screen.getByLabelText('Name'), 'Night');
    await user.click(within(gate).getByLabelText('View'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/roles' });
    expect(sent[1]).toEqual({ method: 'PUT', path: '/roles/9/monitors-permissions/4', body: { permission: 'View' } });
  });

  it('a row that fails to save is named in the alert', async () => {
    signIn();
    seed();
    server.use(http.put('/api/v3/roles/:id/:table/:target', () => HttpResponse.json({ error: 'nope' }, { status: 500 })));
    const user = userEvent.setup();
    await mount(3);
    await user.click(within(await screen.findByRole('radiogroup', { name: 'Gate' })).getByLabelText('None'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The role was saved, but these permissions were not: Gate');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('hides Groups Permissions without Groups Edit, as role.php does', async () => {
    signIn({ ...ADMIN, perms: { ...ALL_EDIT, groups: 'View' } });
    seed();
    await mount(3);
    expect(await screen.findByRole('group', { name: 'Monitor Permissions' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Groups Permissions' })).toBeNull();
  });

  it('says so when the permission lists fail to load, and offers no radios', async () => {
    signIn();
    seed();
    server.use(http.get('/api/v3/roles/:id/monitors-permissions', () => HttpResponse.json({ error: 'x' }, { status: 500 })));
    await mount(3);
    const fs = await screen.findByRole('group', { name: 'Monitor Permissions' });
    expect(await within(fs).findByText('Could not load permissions.')).toBeInTheDocument();
    expect(within(fs).queryAllByRole('radio')).toHaveLength(0);
  });

  it('needs System Edit, as role.php does', async () => {
    signIn(VIEWER);
    seed();
    await mount(3);
    expect(screen.queryByLabelText('Name')).toBeNull();
  });
});
