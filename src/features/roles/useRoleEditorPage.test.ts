/**
 * `useRoleEditorPage` with the per-group and per-monitor tables
 * (`useRolePermissions`, zm-api#196): load, edit, and a save that sends
 * exactly the rows that changed, as legacy `actions/role.php` does.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import { configListHandler } from '@/test/msw/handlers';
import { makeRole } from '@/test/fixtures/optionsAdmin';
import { useRoleEditorPage } from './useRoleEditorPage';

const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => mockNavigate }));

const ALL_EDIT = {
  stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
  groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
};
const ADMIN = { iat: 0, exp: 4102444800, user: 'admin', uid: 1, perms: ALL_EDIT };

function signIn(perms: Record<string, string> = ALL_EDIT) {
  useAuthStore.setState({
    accessToken: 't', refreshToken: 't', isAuthenticated: true, user: { ...ADMIN, perms } as never,
  });
}

const paged = <T,>(items: T[]) => HttpResponse.json({ items, total: items.length, per_page: 1000, current_page: 1, last_page: 1 });
const mon = (id: number, name: string, sequence: number, deleted = 0) => ({ id, name, sequence, deleted });
const row = (id: number, target_id: number, permission: string, role_id = 3) => ({ id, role_id, target_id, permission });

const OPS = makeRole({ id: 3, name: 'Operators' });
/** What `POST /roles` answers for the new-role tests: the form's levels are all None. */
const NIGHT = makeRole({ id: 9, name: 'Night', stream: 'None', events: 'None' });

interface Sent { method: string; path: string; body?: unknown }
let sent: Sent[] = [];
const writes = () => sent.filter((s) => s.method !== 'GET');

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  sent = [];
  useToastStore.getState().clear();
  mockNavigate.mockClear();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

/**
 * Groups: Outside(1) → Perimeter(2); Inside(3). Monitors in sequence order:
 * Driveway(11), Front Door(10), Yard(12); Old(13) is deleted.
 * Stored: monitor 10 View, monitor 11 Edit; group 2 Edit.
 */
type Row = ReturnType<typeof row>;
/** `"3/monitors-permissions"` → target id → row: the server's tables, so a refetch after Save reads what Save wrote. */
let tables = new Map<string, Map<number, Row>>();
let failPut: string[] = [];
function tableFor(params: Record<string, string | readonly string[] | undefined>) {
  const key = `${params.id}/${params.table}`;
  if (!tables.has(key)) tables.set(key, new Map());
  return tables.get(key)!;
}

function seed(over: { failPut?: Array<string>; deleteStatus?: number; listStatus?: number } = {}) {
  failPut = over.failPut ?? [];
  tables = new Map([
    ['3/monitors-permissions', new Map([[10, row(1, 10, 'View')], [11, row(2, 11, 'Edit')]])],
    ['3/groups-permissions', new Map([[2, row(5, 2, 'Edit')]])],
  ]);
  const record = async (request: Request, method: string) => {
    const path = new URL(request.url).pathname.replace('/api/v3', '');
    const body = method === 'PUT' || method === 'POST' ? await request.json() : undefined;
    sent.push({ method, path, ...(body !== undefined ? { body } : {}) });
    return path;
  };
  server.use(
    http.get('/api/v3/me', () => HttpResponse.json({}, { status: 404 })),
    configListHandler({}),
    http.get('/api/v3/roles', () => paged([OPS])),
    http.get('/api/v3/roles/:id', ({ params }) => HttpResponse.json(Number(params.id) === 9 ? NIGHT : OPS)),
    http.get('/api/v3/users', () => paged([])),
    http.get('/api/v3/monitors', () => paged([
      mon(10, 'Front Door', 2), mon(11, 'Driveway', 1), mon(12, 'Yard', 3), mon(13, 'Old', 0, 1),
    ])),
    http.get('/api/v3/groups', ({ request }) => { void record(request, 'GET'); return paged([
      { id: 1, name: 'Outside', parent_id: null },
      { id: 2, name: 'Perimeter', parent_id: 1 },
      { id: 3, name: 'Inside', parent_id: null },
    ]); }),
    http.get('/api/v3/groups-monitors', () => paged([
      { id: 1, group_id: 1, monitor_id: 10 },
      { id: 2, group_id: 1, monitor_id: 11 },
      { id: 3, group_id: 2, monitor_id: 99 },
      { id: 4, group_id: 2, monitor_id: 12 },
    ])),
    http.get('/api/v3/roles/:id/:table', ({ params }) =>
      over.listStatus
        ? HttpResponse.json({ error: 'boom' }, { status: over.listStatus })
        : HttpResponse.json([...tableFor(params).values()])),
    http.put('/api/v3/roles/:id/:table/:target', async ({ request, params }) => {
      const path = await record(request, 'PUT');
      if (failPut.includes(path)) return HttpResponse.json({ error: 'nope' }, { status: 500 });
      const body = sent[sent.length - 1].body as { permission: string };
      const saved = row(100 + Number(params.target), Number(params.target), body.permission, Number(params.id));
      tableFor(params).set(saved.target_id, saved);
      return HttpResponse.json(saved);
    }),
    http.delete('/api/v3/roles/:id/:table/:target', async ({ request, params }) => {
      await record(request, 'DELETE');
      if (over.deleteStatus) return HttpResponse.json({ error: 'no row' }, { status: over.deleteStatus });
      tableFor(params).delete(Number(params.target));
      return new HttpResponse(null, { status: 204 });
    }),
    http.put('/api/v3/roles/:id', async ({ request }) => {
      await record(request, 'PUT');
      return HttpResponse.json(OPS);
    }),
    http.post('/api/v3/roles', async ({ request }) => {
      await record(request, 'POST');
      return HttpResponse.json(NIGHT, { status: 201 });
    }),
  );
}

function mount(roleId: number) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 0 }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  return renderHook(() => useRoleEditorPage(roleId), { wrapper });
}

async function loaded(roleId = 3) {
  const h = mount(roleId);
  await waitFor(() => expect(h.result.current.perms.isLoading).toBe(false));
  await waitFor(() => expect(h.result.current.perms.monitorRows).toHaveLength(3));
  if (roleId) await waitFor(() => expect(h.result.current.form.name).toBe('Operators'));
  return h;
}

describe('useRoleEditorPage permission tables', () => {
  it('loads monitors by Sequence without deleted ones, groups as a tree, with stored levels', async () => {
    signIn();
    seed();
    const { result } = await loaded();
    expect(result.current.perms.monitorRows).toEqual([
      { id: 11, name: 'Driveway', value: 'Edit' },
      { id: 10, name: 'Front Door', value: 'View' },
      { id: 12, name: 'Yard', value: 'Inherit' },
    ]);
    await waitFor(() => expect(result.current.perms.groupRows).toHaveLength(3));
    expect(result.current.perms.groupRows).toEqual([
      { id: 1, name: 'Outside', depth: 0, monitorNames: 'Front Door, Driveway, Yard', value: 'Inherit' },
      { id: 2, name: 'Perimeter', depth: 1, monitorNames: 'Yard', value: 'Edit' },
      { id: 3, name: 'Inside', depth: 0, monitorNames: '', value: 'Inherit' },
    ]);
    expect(result.current.perms.showGroups).toBe(true);
    expect(result.current.perms.levels).toEqual(['Inherit', 'None', 'View', 'Edit']);
  });

  it('Save PUTs changed rows, DELETEs rows set to Inherit, and sends nothing else', async () => {
    signIn();
    seed();
    const { result } = await loaded();
    await waitFor(() => expect(result.current.perms.groupRows).toHaveLength(3));
    act(() => {
      result.current.perms.setMonitorLevel(10, 'Edit'); // View → Edit: PUT
      result.current.perms.setMonitorLevel(11, 'Inherit'); // Edit → Inherit: DELETE
      result.current.perms.setMonitorLevel(12, 'None'); // changed, then back: nothing
      result.current.perms.setGroupLevel(2, 'Edit'); // same as stored: nothing
      result.current.perms.setGroupLevel(3, 'None'); // Inherit → None: PUT
    });
    act(() => result.current.perms.setMonitorLevel(12, 'Inherit'));
    expect(result.current.perms.monitorRows.map((m) => m.value)).toEqual(['Inherit', 'Edit', 'Inherit']);
    expect(result.current.perms.hasChanges).toBe(true);

    act(() => result.current.save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/settings/roles' }));
    expect(writes()).toEqual(expect.arrayContaining([
      { method: 'PUT', path: '/roles/3/groups-permissions/3', body: { permission: 'None' } },
      { method: 'PUT', path: '/roles/3/monitors-permissions/10', body: { permission: 'Edit' } },
      { method: 'DELETE', path: '/roles/3/monitors-permissions/11' },
    ]));
    // No PUT /roles/3: the role itself did not change.
    expect(writes()).toHaveLength(3);
  });

  it('an untouched editor saves without any permission requests', async () => {
    signIn();
    seed();
    const { result } = await loaded();
    expect(result.current.perms.hasChanges).toBe(false);
    act(() => result.current.save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(writes()).toEqual([]);
  });

  it('a new role is created first, then its rows are written against the new id', async () => {
    signIn();
    seed();
    const { result } = await loaded(0);
    expect(result.current.perms.monitorRows.every((m) => m.value === 'Inherit')).toBe(true);
    await waitFor(() => expect(result.current.perms.groupRows).toHaveLength(3));
    expect(result.current.perms.groupRows.every((g) => g.value === 'Inherit')).toBe(true);
    act(() => {
      result.current.setField('name', 'Night');
      result.current.perms.setMonitorLevel(12, 'View');
      result.current.perms.setGroupLevel(1, 'Edit');
      result.current.perms.setMonitorLevel(10, 'Inherit'); // still Inherit: nothing
    });
    act(() => result.current.save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith({ to: '/settings/roles' }));
    const w = writes();
    expect(w[0]).toMatchObject({ method: 'POST', path: '/roles' });
    expect(w.slice(1)).toEqual(expect.arrayContaining([
      { method: 'PUT', path: '/roles/9/monitors-permissions/12', body: { permission: 'View' } },
      { method: 'PUT', path: '/roles/9/groups-permissions/1', body: { permission: 'Edit' } },
    ]));
    expect(w).toHaveLength(3);
  });

  it('a partial failure names the rows, keeps their edits, stays open, and Save retries only those', async () => {
    signIn();
    seed({ failPut: ['/roles/3/monitors-permissions/12'] });
    const { result } = await loaded();
    act(() => {
      result.current.perms.setMonitorLevel(12, 'View'); // fails
      result.current.perms.setMonitorLevel(10, 'None'); // goes through
    });
    act(() => result.current.save());
    await waitFor(() => expect(result.current.saveError).toBe('The role was saved, but these permissions were not: Yard'));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ tone: 'error' });
    expect(result.current.perms.monitorRows.find((m) => m.id === 12)?.value).toBe('View');
    expect(result.current.perms.monitorRows.find((m) => m.id === 10)?.value).toBe('None');

    sent = [];
    failPut = [];
    act(() => result.current.save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(writes()).toEqual([{ method: 'PUT', path: '/roles/3/monitors-permissions/12', body: { permission: 'View' } }]);
  });

  it('a new role whose rows partly fail becomes that role: Save again does not create a second one', async () => {
    signIn();
    seed({ failPut: ['/roles/9/groups-permissions/3'] });
    const { result } = await loaded(0);
    await waitFor(() => expect(result.current.perms.groupRows).toHaveLength(3));
    act(() => {
      result.current.setField('name', 'Night');
      result.current.perms.setGroupLevel(3, 'View');
      result.current.perms.setMonitorLevel(11, 'Edit');
    });
    act(() => result.current.save());
    await waitFor(() => expect(result.current.saveError).toBe('The role was saved, but these permissions were not: 3 Inside'));
    expect(result.current.isNew).toBe(false);
    expect(result.current.perms.groupRows.find((g) => g.id === 3)?.value).toBe('View');
    await waitFor(() => expect(result.current.perms.monitorRows.find((m) => m.id === 11)?.value).toBe('Edit'));

    sent = [];
    failPut = [];
    act(() => result.current.save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toEqual({ method: 'PUT', path: '/roles/9/groups-permissions/3', body: { permission: 'View' } });
  });

  it('a stored Inherit row, as legacy writes them, shows Inherit and is left alone', async () => {
    signIn();
    seed();
    tables.get('3/monitors-permissions')!.set(12, row(3, 12, 'Inherit'));
    const { result } = await loaded();
    expect(result.current.perms.monitorRows.find((r) => r.id === 12)?.value).toBe('Inherit');
    act(() => result.current.perms.setMonitorLevel(12, 'Inherit'));
    expect(result.current.perms.hasChanges).toBe(false);
    act(() => result.current.save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(writes()).toEqual([]);
  });

  it('a DELETE that finds no row counts as done', async () => {
    signIn();
    seed({ deleteStatus: 404 });
    const { result } = await loaded();
    act(() => result.current.perms.setMonitorLevel(10, 'Inherit'));
    act(() => result.current.save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(writes()).toEqual([{ method: 'DELETE', path: '/roles/3/monitors-permissions/10' }]);
  });

  it('without Groups Edit there is no groups table and no groups request, as in role.php', async () => {
    signIn({ ...ALL_EDIT, groups: 'View' });
    seed();
    const { result } = await loaded();
    expect(result.current.perms.showGroups).toBe(false);
    expect(result.current.perms.groupRows).toEqual([]);
    expect(sent.some((s) => s.path === '/groups')).toBe(false);
  });

  it('a failed list load marks the tables in error', async () => {
    signIn();
    seed({ listStatus: 500 });
    const h = mount(3);
    await waitFor(() => expect(h.result.current.perms.isError).toBe(true));
  });

  it('refetch drops the edits', async () => {
    signIn();
    seed();
    const { result } = await loaded();
    act(() => result.current.perms.setMonitorLevel(12, 'Edit'));
    expect(result.current.perms.hasChanges).toBe(true);
    act(() => result.current.refetch());
    expect(result.current.perms.hasChanges).toBe(false);
  });
});
