/**
 * Settings → Scheduled Tasks (modern skin): the task table with a select
 * column, the add/edit dialog, and Delete for the selected rows.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';

vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const ADMIN = {
  iat: 0, exp: 4102444800, user: 'admin', uid: 1,
  perms: {
    stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
    groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
  },
};
const VIEWER = { ...ADMIN, user: 'viewer', uid: 2, perms: { ...ADMIN.perms, system: 'View' } };

function signIn(user: unknown = ADMIN) {
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', isAuthenticated: true, user: user as never });
}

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

const JOBS = [
  { id: 1, name: 'nightly audit', command: '/usr/bin/zmaudit.pl', schedule: '0 3 * * *', server_id: null, enabled: true },
  { id: 2, name: 'every five', command: '/bin/true', schedule: '*/5 * * * *', server_id: 4, enabled: false },
];

let sent: Array<{ method: string; path: string; body: unknown }> = [];

function seed(jobs: unknown[] = JOBS) {
  sent = [];
  server.use(
    http.get('/api/v3/cron-jobs', () => HttpResponse.json(jobs)),
    http.get('/api/v3/servers', () => HttpResponse.json({
      items: [{ id: 4, name: 'edge-01', status: 'Running' }], total: 1, per_page: 200, current_page: 1, last_page: 1,
    })),
    http.post('/api/v3/cron-jobs', async ({ request }) => {
      const body = await request.json();
      sent.push({ method: 'POST', path: '/cron-jobs', body });
      return HttpResponse.json({ job: { id: 9, ...(body as object) }, crontab: { state: 'installed', lines: [] } }, { status: 201 });
    }),
    http.patch('/api/v3/cron-jobs/:id', async ({ request, params }) => {
      const body = await request.json();
      sent.push({ method: 'PATCH', path: `/cron-jobs/${params.id}`, body });
      return HttpResponse.json({ job: { id: Number(params.id), ...(body as object) }, crontab: { state: 'installed', lines: [] } });
    }),
    http.delete('/api/v3/cron-jobs/:id', ({ params }) => {
      sent.push({ method: 'DELETE', path: `/cron-jobs/${params.id}`, body: null });
      return HttpResponse.json({ state: 'installed', lines: [] });
    }),
  );
}

async function mount() {
  const { default: Page } = await import('./settings.cron');
  return renderWithProviders(<Page />);
}

describe('SettingsCronPage (modern)', () => {
  it('lists the tasks, When read as the pickers say it and the spec on hover', async () => {
    signIn();
    seed();
    await mount();
    const first = (await screen.findByRole('button', { name: 'Edit nightly audit' })).closest('tr')!;
    expect(within(first).getByText('Every day at 03:00')).toHaveAttribute('title', '0 3 * * *');
    expect(within(first).getByText('Every server')).toBeInTheDocument();
    const second = screen.getByRole('button', { name: 'Edit every five' }).closest('tr')!;
    expect(within(second).getByText('*/5 * * * *')).toBeInTheDocument();
    expect(within(second).getByText('edge-01')).toBeInTheDocument();
    expect(within(second).getByText('No')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    signIn();
    seed([]);
    await mount();
    expect(await screen.findByText('No scheduled tasks yet.')).toBeInTheDocument();
  });

  it('adds a task from the dialog', async () => {
    signIn();
    seed([]);
    const user = userEvent.setup();
    await mount();
    await screen.findByText('No scheduled tasks yet.');
    await user.click(screen.getByRole('button', { name: 'Add a scheduled task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a scheduled task' });
    await user.type(within(dialog).getByLabelText('Command'), '/bin/true');
    await user.selectOptions(within(dialog).getByLabelText('Frequency'), 'sunday');
    await user.clear(within(dialog).getByLabelText('Time'));
    await user.type(within(dialog).getByLabelText('Time'), '04:30');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      method: 'POST', path: '/cron-jobs',
      body: { name: '/bin/true', command: '/bin/true', schedule: '30 4 * * 0', server_id: null, enabled: true },
    });
  });

  it('edits a task and shows the server refusal in the dialog', async () => {
    signIn();
    seed();
    server.use(http.patch('/api/v3/cron-jobs/:id', () =>
      HttpResponse.json({ kind: 'bad_request', error_message: 'That command is not permitted.' }, { status: 400 })));
    const user = userEvent.setup();
    await mount();
    await user.click(await screen.findByRole('button', { name: 'Edit nightly audit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit scheduled task - nightly audit' });
    expect(within(dialog).getByLabelText('Frequency')).toHaveValue('daily');
    expect(within(dialog).getByLabelText('Time')).toHaveValue('03:00');
    await user.click(within(dialog).getByText('Enter as cron'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That command is not permitted.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('deletes every selected task after confirmation', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    await screen.findByRole('button', { name: 'Edit nightly audit' });
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }));
    await user.click(screen.getByRole('button', { name: 'Delete 2 selected' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Confirmation' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(sent.map((s) => s.path)).toEqual(['/cron-jobs/1', '/cron-jobs/2']));
  });

  it('gives a System View user the list and no write controls', async () => {
    signIn(VIEWER);
    seed();
    await mount();
    expect(await screen.findByText('nightly audit')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a scheduled task' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit nightly audit' })).toBeNull();
  });

  it('selecting one row toggles it', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    const box = await screen.findByRole('checkbox', { name: 'Select every five' });
    await user.click(box);
    expect(screen.getByRole('button', { name: 'Delete 1 selected' })).toBeEnabled();
  });
});
