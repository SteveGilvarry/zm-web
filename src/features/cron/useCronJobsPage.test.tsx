/**
 * Scheduled Tasks page state: the pickers write the cron field, a schedule
 * they cannot draw opens "Enter as cron", the form refuses what legacy
 * refuses, and the crontab outcome reaches the operator.
 */
import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import { useCronJobsPage } from './useCronJobsPage';

const ADMIN = {
  iat: 0, exp: 4102444800, user: 'admin', uid: 1,
  perms: {
    stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
    groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
  },
};

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: ADMIN as never, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  useToastStore.getState().clear();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const JOBS = [
  { id: 7, name: 'every five', command: '/bin/true', schedule: '*/5 * * * *', server_id: 9, enabled: false },
  { id: 2, name: 'nightly', command: '/usr/bin/zmaudit.pl', schedule: '30 2 * * *', server_id: null, enabled: true },
];

function stub(jobs: unknown[] = JOBS) {
  server.use(
    http.get('/api/v3/cron-jobs', () => HttpResponse.json(jobs)),
    http.get('/api/v3/servers', () => HttpResponse.json({
      items: [{ id: 1, name: 'primary', status: 'Running' }], total: 1, per_page: 200, current_page: 1, last_page: 1,
    })),
  );
}

async function setup() {
  stub();
  const r = renderHook(() => useCronJobsPage(), { wrapper: wrapper() });
  await waitFor(() => expect(r.result.current.jobs).toHaveLength(2));
  await waitFor(() => expect(r.result.current.servers).toHaveLength(1));
  return r;
}

const toasts = () => useToastStore.getState().toasts.map((t) => `${t.tone}: ${t.message}`);

describe('useCronJobsPage', () => {
  it('orders by id and reads When and Server as legacy does', async () => {
    const { result } = await setup();
    expect(result.current.jobs.map((j) => j.id)).toEqual([2, 7]);
    expect(result.current.when(result.current.jobs[0])).toBe('Every day at 02:30');
    expect(result.current.when(result.current.jobs[1])).toBe('*/5 * * * *');
    expect(result.current.serverName(null)).toBe('Every server');
    expect(result.current.serverName(1)).toBe('primary');
    expect(result.current.serverName(9)).toBe('9');
  });

  it('starts a new task at every day 03:00 and keeps the cron field in step with the pickers', async () => {
    const { result } = await setup();
    act(() => result.current.openNew());
    expect(result.current.editor?.draft).toMatchObject({ frequency: 'daily', time: '03:00', spec: '0 3 * * *', enabled: true });
    act(() => result.current.setFrequency('weekdays'));
    act(() => result.current.setTime('22:15'));
    expect(result.current.editor?.draft.spec).toBe('15 22 * * 1-5');
    // A half-typed time leaves the field alone.
    act(() => result.current.setTime(''));
    expect(result.current.editor?.draft.spec).toBe('15 22 * * 1-5');
  });

  it('opens Enter as cron for a schedule the pickers cannot draw', async () => {
    const { result } = await setup();
    act(() => result.current.openEdit(result.current.jobs[1]));
    expect(result.current.editor?.draft).toMatchObject({ frequency: '', time: '', spec: '*/5 * * * *', advancedOpen: true, serverId: '9' });
    act(() => result.current.openEdit(result.current.jobs[0]));
    expect(result.current.editor?.draft).toMatchObject({ frequency: 'daily', time: '02:30', advancedOpen: false, serverId: '' });
  });

  it('refuses a bad schedule or command before sending anything', async () => {
    const { result } = await setup();
    act(() => result.current.openNew());
    act(() => result.current.setSpec('0 3 * *'));
    act(() => result.current.save());
    expect(result.current.editorError).toMatch(/not a schedule this can run/);
    act(() => result.current.setSpec('0 3 * * *'));
    act(() => result.current.setCommand('date +%F'));
    act(() => result.current.save());
    expect(result.current.editorError).toMatch(/not a command this can run/);
  });

  it('adds a task named after its command when the name is blank', async () => {
    let body: unknown;
    server.use(http.post('/api/v3/cron-jobs', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ job: { ...JOBS[0], id: 11 }, crontab: { state: 'installed', lines: [] } }, { status: 201 });
    }));
    const { result } = await setup();
    act(() => result.current.openNew());
    act(() => result.current.setCommand(' /bin/true '));
    act(() => result.current.setServerId('1'));
    act(() => result.current.setEnabled(false));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.editor).toBeNull());
    expect(body).toEqual({ name: '/bin/true', command: '/bin/true', schedule: '0 3 * * *', server_id: 1, enabled: false });
    expect(toasts()).toContain('success: Scheduled task saved');
  });

  it('says a saved task will not run when the crontab could not be written', async () => {
    server.use(http.patch('/api/v3/cron-jobs/2', () => HttpResponse.json({
      job: JOBS[1], crontab: { state: 'failed', lines: [], message: 'crontab: not found' },
    })));
    const { result } = await setup();
    act(() => result.current.openEdit(result.current.jobs[0]));
    act(() => result.current.setName('renamed'));
    act(() => result.current.setAdvancedOpen(true));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.editor).toBeNull());
    expect(toasts()).toEqual([
      'error: Saved, but the crontab could not be written, so this will not run. See the log for why. crontab: not found',
    ]);
  });

  it('keeps the modal open with the server refusal', async () => {
    server.use(http.post('/api/v3/cron-jobs', () => HttpResponse.json(
      { kind: 'bad_request', error_message: 'That command is not permitted.' }, { status: 400 },
    )));
    const { result } = await setup();
    act(() => result.current.openNew());
    act(() => result.current.setCommand('/bin/rm'));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.editorError).toMatch(/not permitted/));
    expect(result.current.editor).not.toBeNull();
    act(() => result.current.closeEditor());
    expect(result.current.editor).toBeNull();
  });

  it('deletes the marked tasks, one call each', async () => {
    const deleted: string[] = [];
    server.use(http.delete('/api/v3/cron-jobs/:id', ({ params }) => {
      deleted.push(String(params.id));
      return HttpResponse.json({ state: 'installed', lines: [] });
    }));
    const { result } = await setup();
    act(() => result.current.toggleAll());
    expect([...result.current.selectedIds]).toEqual([2, 7]);
    act(() => result.current.toggleMarked(2));
    act(() => result.current.toggleMarked(2));
    act(() => result.current.requestDelete());
    expect(result.current.confirmingDelete).toBe(true);
    act(() => result.current.confirmDelete());
    await waitFor(() => expect(result.current.confirmingDelete).toBe(false));
    expect(deleted).toEqual(['2', '7']);
    expect(toasts()).toContain('success: Scheduled tasks deleted');
    act(() => result.current.toggleAll());
    act(() => result.current.toggleAll());
    act(() => result.current.cancelDelete());
  });

  it('reports a failed delete', async () => {
    server.use(http.delete('/api/v3/cron-jobs/:id', () =>
      HttpResponse.json({ kind: 'not_found', error_message: 'gone' }, { status: 404 })));
    const { result } = await setup();
    act(() => result.current.toggleMarked(7));
    act(() => result.current.confirmDelete());
    await waitFor(() => expect(toasts()).toEqual(['error: gone']));
  });
});
