/**
 * Options → Storage (classic skin): the legacy storage table, its add/edit
 * modal, the enable toggle and the delete guard that counts events first.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { makeServer, makeStorage } from '@/test/fixtures/admin';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to?: string; search?: unknown }) => {
    delete rest.search;
    return <a href={to ?? '#'} {...rest}>{children}</a>;
  },
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));
vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const ALL_EDIT = {
  stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
  groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
};
const ADMIN = { iat: 0, exp: 4102444800, user: 'admin', uid: 1, perms: ALL_EDIT };
const VIEWER = { ...ADMIN, user: 'viewer', uid: 2, perms: { ...ALL_EDIT, system: 'View' } };

function signIn(user: unknown = ADMIN) {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', isAuthenticated: true, user: user as never,
  });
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

const paged = <T,>(items: T[], over: Record<string, number> = {}) => ({
  items, total: items.length, per_page: 25, current_page: 1, last_page: 1, ...over,
});

const GIB = 1024 ** 3;
const STORAGE = [
  makeStorage({ disk_space: 40 * GIB, server_id: 0, do_delete: 1 }),
  makeStorage({
    id: 2, name: 'Cold archive', path: '/mnt/cold', type: 's3fs', enabled: 0,
    scheme: 'Deep', server_id: 3, url: 's3://bucket/zm', disk_space: 10 * GIB, do_delete: 0,
  }),
];

let sent: Array<{ method: string; path: string; body: unknown }> = [];
/** Events reported by /filters/preview when the delete guard counts. */
let usageTotal = 0;

function seed(over: unknown[] = []) {
  sent = [];
  usageTotal = 0;
  server.use(
    ...(over as never[]),
    http.get('/api/v3/configs/categories', () => HttpResponse.json([{ category: 'system', count: 2 }])),
    http.get('/api/v3/configs/:name', ({ params }) =>
      HttpResponse.json({ id: 0, name: params.name, value: '', type: 'string', category: 'web', readonly: 0 })),
    http.get('/api/v3/storage', () => HttpResponse.json(paged(STORAGE))),
    http.get('/api/v3/servers', () => HttpResponse.json(paged([makeServer({ id: 3, name: 'edge-01', hostname: 'h' })]))),
    http.post('/api/v3/filters/preview', () => HttpResponse.json(paged([], { total: usageTotal }))),
    http.post('/api/v3/storage', async ({ request }) => {
      const body = await request.json();
      sent.push({ method: 'POST', path: '/storage', body });
      return HttpResponse.json({ id: 9, ...(body as object) });
    }),
    http.patch('/api/v3/storage/:id', async ({ request, params }) => {
      const body = await request.json();
      sent.push({ method: 'PATCH', path: `/storage/${params.id}`, body });
      return HttpResponse.json({ id: Number(params.id), ...(body as object) });
    }),
    http.delete('/api/v3/storage/:id', ({ params }) => {
      sent.push({ method: 'DELETE', path: `/storage/${params.id}`, body: null });
      return new HttpResponse(null, { status: 204 });
    }),
  );
}

async function mount() {
  const { default: Page } = await import('./settings.storage');
  return renderWithProviders(<Page />);
}

describe('ClassicSettingsStoragePage', () => {
  it('renders the legacy storage table', async () => {
    signIn();
    seed();
    await mount();

    const row = (await screen.findByRole('button', { name: 'Default' })).closest('tr')!;
    expect(within(row).getByText('/var/cache/zoneminder/events')).toBeInTheDocument();
    expect(within(row).getByText('local')).toBeInTheDocument();
    // "Default" is the install row: never deletable, so never markable.
    expect(within(row).getByRole('checkbox', { name: 'Mark Default' })).toBeDisabled();

    const cold = screen.getByRole('button', { name: 'Cold archive' }).closest('tr')!;
    const mark = within(cold).getByRole('checkbox', { name: 'Mark Cold archive' });
    expect(mark).toBeEnabled();
    expect(mark).not.toBeChecked();
    // Legacy has no Enabled column and no per-row verbs.
    expect(within(cold).queryByRole('button', { name: 'Edit Cold archive' })).toBeNull();
  });

  it('the Events cell links to the events list filtered by this area', async () => {
    signIn();
    seed();
    await mount();

    const cold = (await screen.findByRole('button', { name: 'Cold archive' })).closest('tr')!;
    // Legacy prints "N using X": the event count and the events' disk space.
    const link = await within(cold).findByRole('link', { name: '0 using 10.00GB' });
    expect(link).toHaveAttribute('href', '/events');
  });

  it('carries the legacy Id / Scheme / Server / Disk Space columns', async () => {
    signIn();
    seed();
    await mount();

    const row = (await screen.findByRole('button', { name: 'Default' })).closest('tr')!;
    expect(within(row).getByText('1')).toBeInTheDocument();
    expect(within(row).getByText('Medium')).toBeInTheDocument();
    // ServerId 0: no server. Legacy prints the empty Server()->Name().
    expect(within(row).getByTestId('storage-server')).toHaveTextContent(/^$/);
    expect(within(row).queryByText('Local')).toBeNull();
    // No filesystem figures: legacy prints the zeroes it gets for a missing path.
    expect(within(row).getByTestId('storage-disk-space')).toHaveTextContent('0.00B of 0.00B');
    // And no Free figure without a total (`_options_storage.php:56`).
    expect(within(row).getByTestId('storage-free')).toHaveTextContent(/^$/);

    const cold = screen.getByRole('button', { name: 'Cold archive' }).closest('tr')!;
    expect(within(cold).getByText('Deep')).toBeInTheDocument();
    await waitFor(() => expect(within(cold).getByText('edge-01')).toBeInTheDocument());
  });

  it('prints the Disk Space cell as legacy does: truncated percent, used of total', async () => {
    signIn();
    seed([http.get('/api/v3/storage', () => HttpResponse.json(paged([
      // The dev box's Default area on 2026-10-20.
      makeStorage({
        filesystem: {
          total_bytes: 253_052_891_136, used_bytes: 188_529_205_248,
          available_bytes: 52_910_870_528, usage_percent: 78.08529907143961,
        },
      }),
    ])))]);
    await mount();
    const row = (await screen.findByRole('button', { name: 'Default' })).closest('tr')!;
    expect(within(row).getByTestId('storage-disk-space')).toHaveTextContent('79% 186.40GB of 235.67GB');
    // The Free column (#8221): total minus used, legacy's two-decimal GB.
    expect(within(row).getByTestId('storage-free')).toHaveTextContent('49.28GB');
  });

  it('heads the columns as legacy 1.39.59 does, Free between Disk Space and Events', async () => {
    signIn();
    seed();
    await mount();
    await screen.findByRole('button', { name: 'Default' });
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Id', 'Name', 'Path', 'Type', 'Scheme', 'Server', 'Disk Space', 'Free', 'Events', 'Mark',
    ]);
  });

  it('the search box narrows the list by name or path', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    await screen.findByRole('button', { name: 'Default' });

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'cold');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Default' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Cold archive' })).toBeInTheDocument();

    // A path match counts too.
    await user.clear(screen.getByRole('searchbox', { name: 'Search' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), '/var/cache');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cold archive' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Default' })).toBeInTheDocument();

    // No match → the empty state.
    await user.clear(screen.getByRole('searchbox', { name: 'Search' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz');
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveAttribute('data-state', 'empty'));
    expect(screen.getByRole('status')).toHaveTextContent('No matching records found');
  });

  it('the toolbar Delete stays disabled until a row is marked', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();

    await screen.findByRole('button', { name: 'Cold archive' });
    const deleteBtn = screen.getByRole('button', { name: 'Delete' });
    expect(deleteBtn).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'Mark Cold archive' }));
    expect(deleteBtn).toBeEnabled();
  });

  it('Add New Storage POSTs the whole payload with blanks nulled out', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    await screen.findByRole('button', { name: 'Default' });

    await user.click(screen.getByRole('button', { name: 'Add New Storage' }));
    const dialog = await screen.findByRole('dialog');
    expect(screen.getByRole('dialog', { name: 'Storage - New Storage' })).toBe(dialog);

    // Create starts disabled until name + path are filled.
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Name'), 'Warm');
    await user.type(within(dialog).getByLabelText('Path'), '/mnt/warm');
    await user.selectOptions(within(dialog).getByLabelText('Type'), 's3fs');
    await user.selectOptions(within(dialog).getByLabelText('Scheme'), 'Deep');
    await user.selectOptions(within(dialog).getByLabelText('Server'), '3');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      method: 'POST',
      path: '/storage',
      body: {
        name: 'Warm', path: '/mnt/warm', type: 's3fs', enabled: 1,
        scheme: 'Deep', server_id: 3, url: null, do_delete: 1,
      },
    });
  });

  it('editing opens on the stored row and PATCHes all of it back', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();

    await user.click(await screen.findByRole('button', { name: 'Cold archive' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Cold archive');
    expect(within(dialog).getByLabelText('Path')).toHaveValue('/mnt/cold');
    expect(within(dialog).getByLabelText('Scheme')).toHaveValue('Deep');
    await waitFor(() => expect(within(dialog).getByLabelText('Server')).toHaveValue('3'));
    expect(within(dialog).getByLabelText('Url')).toHaveValue('s3://bucket/zm');
    // enabled 0 → No; pick Yes and save.
    const enabled = within(dialog).getByRole('radiogroup', { name: 'Enabled' });
    expect(within(enabled).getByRole('radio', { name: 'No' })).toBeChecked();
    await user.click(within(enabled).getByRole('radio', { name: 'Yes' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].method).toBe('PATCH');
    expect(sent[0].path).toBe('/storage/2');
    expect(sent[0].body).toEqual({
      name: 'Cold archive', path: '/mnt/cold', type: 's3fs', enabled: 1,
      scheme: 'Deep', server_id: 3, url: 's3://bucket/zm', do_delete: 0,
    });
  });

  it('shows DoDelete as stored and lets an edit change it (zm-api#185)', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();

    await user.click(await screen.findByRole('button', { name: 'Cold archive' }));
    const dialog = await screen.findByRole('dialog');
    const doDelete = within(dialog).getByRole('radiogroup', { name: 'Do Deletes' });
    expect(within(doDelete).getByRole('radio', { name: 'No' })).toBeChecked();
    expect(within(doDelete).getByRole('radio', { name: 'Yes' })).toBeEnabled();
    expect(within(dialog).queryByText(/Fixed at creation/)).toBeNull();
  });

  it('offers DoDelete on create, and sends it', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();

    await user.click(await screen.findByRole('button', { name: 'Add New Storage' }));
    const dialog = await screen.findByRole('dialog');
    const doDelete = within(dialog).getByRole('radiogroup', { name: 'Do Deletes' });
    // `CreateStorageRequest` defaults to 1.
    expect(within(doDelete).getByRole('radio', { name: 'Yes' })).toBeChecked();
    expect(within(doDelete).getByRole('radio', { name: 'Yes' })).toBeEnabled();
    await user.click(within(doDelete).getByRole('radio', { name: 'No' }));
    expect(within(doDelete).getByRole('radio', { name: 'No' })).toBeChecked();
    // The server picker reads as legacy's.
    expect(within(dialog).getByRole('option', { name: 'Remote / No Specific Server' })).toBeInTheDocument();
  });

  it('Cancel closes the modal without a request', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();
    await user.click(await screen.findByRole('button', { name: 'Default' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent).toHaveLength(0);
  });

  it('reports a failed save inside the modal', async () => {
    signIn();
    seed([
      http.post('/api/v3/storage', () =>
        HttpResponse.json({ kind: 'VALIDATION', error_message: 'path is not writable' }, { status: 422 })),
    ]);
    const user = userEvent.setup();
    await mount();
    await screen.findByRole('button', { name: 'Default' });

    await user.click(screen.getByRole('button', { name: 'Add New Storage' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Bad');
    await user.type(within(dialog).getByLabelText('Path'), '/nope');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Save failed: path is not writable');
  });

  it('delete counts events first, then DELETEs when none reference the area', async () => {
    signIn();
    seed();
    const user = userEvent.setup();
    await mount();

    await user.click(await screen.findByRole('checkbox', { name: 'Mark Cold archive' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(dialog).toHaveTextContent('No events reference "Cold archive". Delete it? This cannot be undone.'));
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(sent).toEqual([{ method: 'DELETE', path: '/storage/2', body: null }]));
  });

  it('deletes several marked areas, guarding each one in turn', async () => {
    signIn();
    seed([http.get('/api/v3/storage', () => HttpResponse.json(paged([
      makeStorage({ id: 2, name: 'Cold archive', path: '/mnt/cold' }),
      makeStorage({ id: 3, name: 'Warm', path: '/mnt/warm' }),
    ])))]);
    const user = userEvent.setup();
    await mount();

    await user.click(await screen.findByRole('checkbox', { name: 'Mark Cold archive' }));
    await user.click(screen.getByRole('checkbox', { name: 'Mark Warm' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    let dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveTextContent('No events reference "Cold archive".'));
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    // The queue advances to the second marked area rather than closing.
    dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveTextContent('No events reference "Warm".'));
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(sent).toEqual([
      { method: 'DELETE', path: '/storage/2', body: null },
      { method: 'DELETE', path: '/storage/3', body: null },
    ]));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a storage area that still holds events cannot be marked, as legacy', async () => {
    signIn();
    seed();
    usageTotal = 12;
    await mount();

    const mark = await screen.findByRole('checkbox', { name: 'Mark Cold archive' });
    await waitFor(() => expect(mark).toBeDisabled());
    expect(mark).toHaveAttribute('title', "Can't delete as long as there are events stored here.");
    // Legacy gives the Default area the same reason while it holds events.
    expect(screen.getByRole('checkbox', { name: 'Mark Default' }))
      .toHaveAttribute('title', "Can't delete as long as there are events stored here.");
    const cold = screen.getByRole('button', { name: 'Cold archive' }).closest('tr')!;
    expect(within(cold).getByRole('link', { name: '12 using 10.00GB' })).toBeInTheDocument();
  });

  it('offers a delete-anyway path when the count itself fails', async () => {
    signIn();
    seed([
      http.post('/api/v3/filters/preview', () =>
        HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'preview unavailable' }, { status: 500 })),
    ]);
    const user = userEvent.setup();
    await mount();

    await user.click(await screen.findByRole('checkbox', { name: 'Mark Cold archive' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(screen.getByRole('dialog')).toHaveTextContent(
        'Could not count events on "Cold archive" (preview unavailable). Delete anyway? This cannot be undone.'));
  });

  it('renders the 500 branch as an alert', async () => {
    signIn();
    seed([
      http.get('/api/v3/storage', () =>
        HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'Storage table locked' }, { status: 500 })),
    ]);
    await mount();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveAttribute('data-state', 'unreachable');
    expect(alert).toHaveTextContent('Cannot reach the server.');
  });

  it('renders a network failure as unreachable', async () => {
    signIn();
    seed([http.get('/api/v3/storage', () => HttpResponse.error())]);
    await mount();
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveAttribute('data-state', 'unreachable'));
  });

  it('renders the 403 branch as a permission notice', async () => {
    signIn();
    seed([
      http.get('/api/v3/storage', () =>
        HttpResponse.json({ kind: 'FORBIDDEN', error_message: 'nope' }, { status: 403 })),
    ]);
    await mount();
    await waitFor(() =>
      expect(screen.getByText('You do not have permission to view this.')).toBeInTheDocument());
  });

  it('pages when the backend reports more than one page', async () => {
    signIn();
    seed([
      http.get('/api/v3/storage', ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get('page'));
        return HttpResponse.json({
          items: page === 1 ? [STORAGE[0]] : [STORAGE[1]],
          total: 2, per_page: 1, current_page: page, last_page: 2,
        });
      }),
    ]);
    const user = userEvent.setup();
    await mount();

    await screen.findByRole('button', { name: 'Default' });
    expect(screen.getByText('Page 1 of 2 (2 total)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prev' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('button', { name: 'Cold archive' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Prev' }));
    expect(await screen.findByRole('button', { name: 'Default' })).toBeInTheDocument();
  });

  it('read-only without system Edit: plain names, frozen marks, verbs disabled', async () => {
    signIn(VIEWER);
    seed();
    await mount();

    await waitFor(() => expect(screen.getByText('Cold archive')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Cold archive' })).toBeNull();
    // _options_storage.php:9-10: both buttons shown, disabled.
    for (const name of ['Add New Storage', 'Delete']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('title', `${name}: disabled because cannot edit System`);
    }
    expect(screen.getByRole('checkbox', { name: 'Mark Cold archive' })).toBeDisabled();
  });

  it('renders nothing when signed out', async () => {
    useAuthStore.setState({ accessToken: null, refreshToken: null, isAuthenticated: false, user: null });
    const { container } = await mount();
    expect(container).toBeEmptyDOMElement();
  });
});
