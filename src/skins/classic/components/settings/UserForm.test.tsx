/**
 * Legacy `?view=user`: one form, one Save. The account goes first, then the
 * changed permission rows through their own routes; a failure half way names
 * what was saved and what was not, and Save again sends only the rest.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { configListHandler } from '@/test/msw/handlers';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import type { User } from '@/types';
import { ClassicUserForm } from './UserForm';

const EDIT = { stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit', groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit' };
const signIn = (perms: Record<string, string> = EDIT) =>
  useAuthStore.setState({
    accessToken: 't', refreshToken: 't', isAuthenticated: true,
    user: { iat: 0, exp: 4102444800, user: 'admin', uid: 1, perms } as never,
  });

const OPS = {
  id: 7, username: 'ops', name: 'Ops', email: 'ops@example.com', phone: '', enabled: 1, api_enabled: 1,
  language: '', home_view: 'log', role_id: null,
  stream: 'View', events: 'View', control: 'None', monitors: 'View', groups: 'None', devices: 'None', snapshots: 'None', system: 'None',
} as unknown as User;

const paged = (items: unknown[]) =>
  HttpResponse.json({ items, total: items.length, per_page: 1000, current_page: 1, last_page: 1 });

interface Row { id: number; user_id: number; permission: string; group_id?: number; monitor_id?: number }
let sent: Array<{ call: string; body?: unknown }> = [];
let monitorRows: Row[] = [];
let groupRows: Row[] = [];
let failing: string[] = [];

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => {
  signIn();
  sent = [];
  failing = [];
  monitorRows = [{ id: 51, user_id: 7, monitor_id: 11, permission: 'Edit' }, { id: 52, user_id: 99, monitor_id: 10, permission: 'None' }];
  groupRows = [];
  const refuse = (call: string) => failing.includes(call) && HttpResponse.json({ error_message: 'nope' }, { status: 500 });
  server.use(
    configListHandler({ ZM_OPT_USE_API: '1' }),
    http.get('/api/v3/me', () => HttpResponse.json({}, { status: 404 })),
    http.get('/api/v3/roles', () => paged([{ id: 5, name: 'Night', monitors: 'Create' }])),
    http.get('/api/v3/roles/5/:table', () => HttpResponse.json([])),
    http.get('/api/v3/monitors', () => paged([
      { id: 10, name: 'Yard', sequence: 2, deleted: 0 }, { id: 11, name: 'Door', sequence: 1, deleted: 0 },
    ])),
    http.get('/api/v3/groups', () => paged([{ id: 1, name: 'Outside', parent_id: null }, { id: 2, name: 'Back', parent_id: 1 }])),
    http.get('/api/v3/groups-monitors', () => paged([{ id: 1, group_id: 2, monitor_id: 10 }])),
    http.get('/api/v3/monitors-permissions', () => paged(monitorRows)),
    http.get('/api/v3/groups-permissions', () => paged(groupRows)),
    http.post('/api/v3/users', async ({ request }) => {
      const body = await request.json() as object;
      sent.push({ call: 'POST users', body });
      return refuse('POST users') || HttpResponse.json({ ...OPS, ...body, id: 8 }, { status: 201 });
    }),
    http.put('/api/v3/users/:id', async ({ request, params }) => {
      const body = await request.json() as object;
      sent.push({ call: `PUT users/${params.id}`, body });
      return refuse('PUT users') || HttpResponse.json({ ...OPS, ...body, id: Number(params.id) });
    }),
    http.post('/api/v3/groups-permissions', async ({ request }) => {
      const body = await request.json() as Omit<Row, 'id'>;
      sent.push({ call: 'POST groups', body });
      const refused = refuse('POST groups');
      if (refused) return refused;
      groupRows.push({ id: 60, ...body });
      return HttpResponse.json(groupRows.at(-1), { status: 201 });
    }),
    http.post('/api/v3/monitors-permissions', async ({ request }) => {
      const body = await request.json() as Omit<Row, 'id'>;
      sent.push({ call: 'POST monitors', body });
      const refused = refuse('POST monitors');
      if (refused) return refused;
      monitorRows.push({ id: 61, ...body });
      return HttpResponse.json(monitorRows.at(-1), { status: 201 });
    }),
    http.delete('/api/v3/monitors-permissions/:id', ({ params }) => {
      sent.push({ call: `DELETE monitors/${params.id}` });
      monitorRows = monitorRows.filter((r) => r.id !== Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  server.resetHandlers();
  useToastStore.getState().clear();
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

async function mount(editing: User | null, selfEdit = false) {
  const onClose = vi.fn();
  renderWithProviders(
    <ClassicUserForm
      editing={editing} selfEdit={selfEdit} onClose={onClose}
      onRefresh={() => {}} onEditRole={() => {}} onChangePassword={() => {}}
    />,
  );
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  return { onClose, user: userEvent.setup() };
}
const radio = (row: string, level: string) =>
  within(screen.getByRole('radiogroup', { name: row })).getByRole('radio', { name: level });
const effective = (name: string) => screen.getByRole('radiogroup', { name }).closest('tr')!.lastElementChild!.textContent;

describe('ClassicUserForm', () => {
  it('lays the whole account out on one page, in legacy order', async () => {
    await mount(OPS);
    expect(screen.getByRole('heading', { name: 'User - ops' })).toBeInTheDocument();
    expect([...document.querySelectorAll('legend')].map((l) => l.textContent)).toEqual([
      'Account Details', 'Preferences', 'zmNg Mobile App QR Code', 'Global Permissions', 'Groups Permissions', 'Monitor Permissions',
    ]);
    // Snapshots only shows while ZM_FEATURES_SNAPSHOTS is on.
    const global = screen.getByRole('group', { name: 'Global Permissions' });
    expect(within(global).getAllByRole('combobox').map((s) => s.id)).toEqual(
      ['user-stream', 'user-events', 'user-control', 'user-monitors', 'user-groups', 'user-system', 'user-devices'],
    );
    expect(screen.getByLabelText('Username')).toHaveAttribute('readonly');
    const enabled = screen.getByLabelText('Enabled') as HTMLSelectElement;
    expect([...enabled.options].map((o) => o.text)).toEqual(['No', 'Yes']);
    // Default first; a saved view the list does not offer stays.
    const home = screen.getByLabelText('Home View') as HTMLSelectElement;
    expect(home.options[0].text).toBe('Default');
    expect(home).toHaveValue('log');
    // The parent group lists its child group's monitor.
    expect(screen.getByText('1 Outside').closest('tr')).toHaveTextContent('Yard');
    // By Sequence.
    expect(within(screen.getByRole('group', { name: 'Monitor Permissions' })).getAllByRole('radiogroup')
      .map((r) => r.getAttribute('aria-label'))).toEqual(['Door', 'Yard']);
  });

  it('works the effective level out from the edits, before anything is saved', async () => {
    const { user } = await mount(OPS);
    expect(effective('Door')).toBe('Edit');
    expect(effective('Yard')).toBe('View');
    await user.click(radio('1 Outside', 'None'));
    expect(effective('Yard')).toBe('None');
    await user.click(radio('1 Outside', 'Inherit'));
    await user.selectOptions(screen.getByLabelText('Role'), 'Night');
    await waitFor(() => expect(effective('Yard')).toBe('Create'));
    expect(sent).toEqual([]);
  });

  it('one Save sends the account with its levels, then only the changed rows', async () => {
    const { user, onClose } = await mount(OPS);
    await user.selectOptions(screen.getByLabelText('Enabled'), 'No');
    await user.selectOptions(screen.getByLabelText('Events'), 'Edit');
    await user.click(radio('2 Back', 'Edit'));
    await user.click(radio('Door', 'Inherit'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(sent[0]).toEqual({ call: 'PUT users/7', body: { enabled: 0, events: 'Edit' } });
    // The rows go out together, so they arrive in any order.
    expect(sent).toHaveLength(3);
    expect(sent.slice(1)).toEqual(expect.arrayContaining([
      { call: 'POST groups', body: { group_id: 2, user_id: 7, permission: 'Edit' } },
      { call: 'DELETE monitors/51' },
    ]));
  });

  it('names what was saved and what was not, and Save again sends only the rest', async () => {
    failing = ['POST groups'];
    const { user, onClose } = await mount(OPS);
    await user.selectOptions(screen.getByLabelText('Events'), 'Edit');
    await user.click(radio('2 Back', 'Edit'));
    await user.click(radio('Yard', 'None'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Saved: the account and its global permissions, Yard. Not saved: 2 Back. Save again to retry what was not saved.',
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(radio('2 Back', 'Edit')).toBeChecked();

    failing = [];
    sent = [];
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(sent.map((s) => s.call)).toEqual(['POST groups']);
  });

  it('a new user whose rows fail is not created twice', async () => {
    failing = ['POST monitors'];
    const { user, onClose } = await mount(null);
    await user.type(screen.getByLabelText('Username'), 'new_op');
    await user.type(screen.getByLabelText('New Password'), 'secret12');
    await user.type(screen.getByLabelText('Confirm Password'), 'secret12');
    await user.click(radio('Yard', 'View'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved: Yard.');
    expect(sent[0]).toMatchObject({ call: 'POST users', body: { username: 'new_op', home_view: '', stream: 'None', monitors: 'None' } });
    expect(sent[1]).toEqual({ call: 'POST monitors', body: { monitor_id: 10, user_id: 8, permission: 'View' } });
    expect(screen.getByRole('heading', { name: 'User - new_op' })).toBeInTheDocument();

    failing = [];
    sent = [];
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(sent.map((s) => s.call)).toEqual(['POST monitors']);
  });

  it('when the account itself fails, no row is sent and the message says so', async () => {
    failing = ['PUT users'];
    const { user } = await mount(OPS);
    await user.selectOptions(screen.getByLabelText('Events'), 'Edit');
    await user.click(radio('Yard', 'None'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was saved: nope');
    expect(sent.map((s) => s.call)).toEqual(['PUT users/7']);
  });

  it('alerts what legacy validateForm() would, all at once', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const { user } = await mount(null);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(alert).toHaveBeenLastCalledWith('You must supply a username\nYou must supply a password');
    await user.type(screen.getByLabelText('Username'), 'x');
    await user.type(screen.getByLabelText('New Password'), 'one');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(alert).toHaveBeenLastCalledWith('You must confirm the password');
    await user.type(screen.getByLabelText('Confirm Password'), 'two');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(alert).toHaveBeenLastCalledWith('The new and confirm passwords are different');
    expect(sent).toEqual([]);
  });

  it('self-edit has the account part alone', async () => {
    signIn({ ...EDIT, system: 'None' });
    await mount(OPS, true);
    expect(screen.queryByLabelText('Username')).toBeNull();
    expect(screen.queryByLabelText('Enabled')).toBeNull();
    expect(screen.getByLabelText('Full Name')).toBeDisabled();
    expect(screen.queryByRole('group', { name: 'Global Permissions' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Monitor Permissions' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Change password' })).toBeInTheDocument();
  });
});
