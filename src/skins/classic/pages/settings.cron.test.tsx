/**
 * Options → Scheduled Tasks (classic skin): legacy `views/cron.php` with its
 * Mark column, the add/edit modal from `ajax/modals/cronjob.php`, and Delete
 * on the marked rows.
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

describe('ClassicSettingsCronPage', () => {
  it('lists the tasks in legacy columns, When read as the pickers say it', async () => {
    signIn();
    seed();
    await mount();
    const first = (await screen.findByRole('button', { name: 'nightly audit' })).closest('tr')!;
    expect(within(first).getByRole('button', { name: 'Every day at 03:00' }).closest('td')).toHaveAttribute('title', '0 3 * * *');
    expect(within(first).getByText('/usr/bin/zmaudit.pl')).toBeInTheDocument();
    expect(within(first).getByText('Every server')).toBeInTheDocument();
    expect(within(first).getByText('Yes')).toBeInTheDocument();
    const second = screen.getByRole('button', { name: 'every five' }).closest('tr')!;
    expect(within(second).getByRole('button', { name: '*/5 * * * *' })).toBeInTheDocument();
    expect(within(second).getByText('edge-01')).toBeInTheDocument();
    expect(within(second).getByText('No')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(
      ['Mark', 'Name', 'When', 'Command', 'Server', 'Enabled'],
    );
  });

  it('says so when there are no tasks', async () => {
    signIn();
    seed([]);
    await mount();
    expect(await screen.findByText('No scheduled tasks yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('adds a task from the modal, the pickers filling the cron field', async () => {
    signIn();
    seed([]);
    const user = userEvent.setup();
    await mount();
    await screen.findByText('No scheduled tasks yet.');
    await user.click(screen.getByRole('button', { name: 'Add a scheduled task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a scheduled task' });
    await user.type(within(dialog).getByLabelText('Name'), 'zz-probe');
    await user.type(within(dialog).getByLabelText('Command'), '/bin/true');
    await user.selectOptions(within(dialog).getByLabelText('Frequency'), 'weekdays');
    await user.click(within(dialog).getByText('Enter as cron'));
    expect(within(dialog).getByLabelText('Cron schedule')).toHaveValue('0 3 * * 1-5');
    await user.selectOptions(within(dialog).getByLabelText('Server'), 'edge-01');
    await user.click(within(dialog).getByLabelText('Enabled'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      method: 'POST', path: '/cron-jobs',
      body: { name: 'zz-probe', command: '/bin/true', schedule: '0 3 * * 1-5', server_id: 4, enabled: false },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edits a cron-only task with Enter as cron open and saves the typed spec', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    await user.click(await screen.findByRole('button', { name: '*/5 * * * *' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit scheduled task - every five' });
    expect(within(dialog).getByLabelText('Frequency')).toHaveValue('');
    expect(within(dialog).getByRole('option', { name: '(as the cron field below)' })).toBeInTheDocument();
    const spec = within(dialog).getByLabelText('Cron schedule');
    expect(spec).toBeVisible();
    await user.clear(spec);
    await user.type(spec, '*/10 * * * *');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: 'PATCH', path: '/cron-jobs/2', body: { schedule: '*/10 * * * *', server_id: 4 } });
  });

  it('shows the form error and keeps the modal open for a bad schedule', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    await user.click(await screen.findByRole('button', { name: 'nightly audit' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByText('Enter as cron'));
    await user.clear(within(dialog).getByLabelText('Cron schedule'));
    await user.type(within(dialog).getByLabelText('Cron schedule'), '0 3 * *');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/not a schedule this can run/);
    expect(sent).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('deletes the marked tasks after legacy confirmation', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    await user.click(await screen.findByRole('checkbox', { name: 'Mark every five' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete Confirmation' });
    expect(confirm).toHaveTextContent('Delete the selected scheduled tasks?');
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(sent).toEqual([{ method: 'DELETE', path: '/cron-jobs/2', body: null }]));
  });

  it('leaves a System View user the list with every write disabled', async () => {
    signIn(VIEWER);
    seed();
    await mount();
    expect(await screen.findByText('nightly audit')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'nightly audit' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a scheduled task' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Mark nightly audit' })).toBeDisabled();
  });
});
