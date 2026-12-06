/**
 * Filters page (classic skin) — the single legacy `?view=filter` form: the
 * "Use Filter" chooser, the term rows, the Actions / Options checkbox
 * columns and the button bar (Save, Save As, Delete, Debug, Reset) plus the
 * matches preview.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { chosenChips, pickChosen, pickChosenSingle } from '@/test/chosen';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import {
  PURGE_WHEN_FULL_QUERY_JSON, PURGE_WHEN_FULL_ROW, UPDATE_DISK_SPACE_ROW,
} from '@/features/filters/liveFixtures';
import type { UserClaims } from '@/types';

let mockSearch: Record<string, unknown> = {};
const mockNavigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => mockSearch,
  useNavigate: () => mockNavigate,
  Link: ({ children, to, params, search, ...rest }: {
    children: React.ReactNode; to?: string; params?: Record<string, string>;
    search?: Record<string, unknown>; [k: string]: unknown;
  }) => {
    const path = to && params
      ? Object.entries(params).reduce((acc, [k, v]) => acc.replace(`$${k}`, String(v)), to)
      : (to ?? '#');
    const qs = search
      ? `?${new URLSearchParams(Object.entries(search).reduce((acc, [k, v]) => {
        if (v != null) acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)).toString()}`
      : '';
    return <a href={`${path}${qs}`} {...rest}>{children}</a>;
  },
}));

vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const perms = (over: Record<string, string> = {}) => ({
  iat: 0, exp: 0, uid: 1, user: 'admin',
  perms: {
    stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
    groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit', ...over,
  },
} as unknown as UserClaims);

function signIn(user: UserClaims = perms()) {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user, isAuthenticated: true });
}

const server = setupServer();
beforeAll(() => { server.listen({ onUnhandledFrame: 'error' }); });
beforeEach(() => { signIn(); });
afterEach(() => {
  server.resetHandlers();
  mockSearch = {};
  mockNavigate.mockReset();
  useToastStore.getState().clear();
});
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function paged<T>(items: T[]) {
  return { items, total: items.length, per_page: 200, current_page: 1, last_page: 1 };
}

/** A filter whose `query_json` the editor cannot read (and must not overwrite). */
const UNREADABLE_ROW = {
  ...UPDATE_DISK_SPACE_ROW,
  id: 9,
  name: 'Old dashboard filter',
  query_json: JSON.stringify({ rules: [{ field: 'cause', operator: 'contains', value: 'x' }] }),
  filter: undefined,
};

/** Concurrent + background, so the chooser decorates it with `*` and `&`. */
const DECORATED_ROW = {
  ...UPDATE_DISK_SPACE_ROW,
  id: 4,
  name: 'Nightly',
  background: 1,
  concurrent: 1,
};

const MONITORS = [
  { id: 1, name: 'Front Door', width: 1920, height: 1080, orientation: 'ROTATE_0', type: 'Ffmpeg', capturing: 'Always', analysing: 'Always', recording: 'OnMotion', enabled: 1 },
];
const STORAGE = [{ id: 1, name: 'Default', path: '/var/cache/zm', type: 'local', enabled: 1 }];
const USERS = [{ id: 1, username: 'admin' }, { id: 2, username: 'operator' }];

function stub({
  filters = [PURGE_WHEN_FULL_ROW, UPDATE_DISK_SPACE_ROW, UNREADABLE_ROW, DECORATED_ROW],
  users = USERS,
}: { filters?: unknown[]; users?: unknown[] } = {}) {
  server.use(
    http.get('/api/v3/filters', () => HttpResponse.json(paged(filters))),
    http.get('/api/v3/monitors', () => HttpResponse.json(paged(MONITORS))),
    http.get('/api/v3/storage', () => HttpResponse.json(paged(STORAGE))),
    http.get('/api/v3/users', () => HttpResponse.json(paged(users))),
    // `useFiltersPage` reads the ZM_OPT_* rows (option gating) and /me (who
    // owns the filter). Everything on, so the whole form is exercised.
    http.get('/api/v3/configs', () => HttpResponse.json({
      items: [
        { name: 'ZM_WEB_ID_ON_FILTER', value: '0' },
        { name: 'ZM_OPT_FFMPEG', value: '1' },
        { name: 'ZM_OPT_UPLOAD', value: '1' },
        { name: 'ZM_OPT_EMAIL', value: '1' },
        { name: 'ZM_OPT_MESSAGE', value: '1' },
      ],
      total: 5, per_page: 1000, current_page: 1, last_page: 1,
    })),
    // `/me` outranks the token claim, so mirror whoever `signIn()` set.
    http.get('/api/v3/me', () => HttpResponse.json({
      user: { id: 1, username: 'admin', ...(useAuthStore.getState().user?.perms ?? {}) },
    })),
  );
}

async function mount() {
  const { default: Page } = await import('./filters');
  return renderWithProviders(<Page />);
}

/**
 * Wait for the saved-filter list to land in the chooser (a Chosen single
 * select, as legacy's `select.chosen`) and return the drop's options.
 */
async function chooser() {
  const box = await screen.findByRole('combobox', { name: 'Use Filter' });
  await waitFor(async () => {
    if (box.getAttribute('aria-expanded') !== 'true') await userEvent.click(box);
    // Legacy decorates the label: `*` = runs in background, `&` = concurrent.
    expect(within(screen.getByRole('listbox', { name: 'Use Filter' })).getByRole('option', { name: /PurgeWhenFull\*$/ })).toBeInTheDocument();
  });
  const labels = within(screen.getByRole('listbox', { name: 'Use Filter' })).getAllByRole('option').map((o) => o.textContent ?? '');
  await userEvent.keyboard('{Escape}');
  return labels;
}

/** Pick a saved filter by id in the Use Filter box. */
async function chooseFilter(user: ReturnType<typeof userEvent.setup>, id: string) {
  await chooser();
  await user.click(screen.getByRole('combobox', { name: 'Use Filter' }));
  const option = screen.getByRole('listbox', { name: 'Use Filter' }).querySelector(`[data-value="${id}"]`);
  await user.click(option as HTMLElement);
}

/** Load filter 1 so the Query fieldset (sort row) is on screen. */
async function chosenFilterLoaded(user: ReturnType<typeof userEvent.setup>) {
  await chooseFilter(user, '1');
  await screen.findByLabelText('Sort by');
}

describe('ClassicFiltersPage', () => {
  it('renders the legacy form: chooser, name, run-as, actions and options', async () => {
    stub();
    await mount();

    const labels = await chooser();
    // Background `*` and concurrent `&` decorate the option label, as legacy does.
    expect(labels).toContain('Nightly*&');
    expect(labels).toContain('Choose Filter');
    expect(screen.getByRole('combobox', { name: 'Use Filter' })).toHaveTextContent('Choose Filter');

    expect(screen.getByLabelText('Name')).toHaveValue('');
    expect(screen.getByLabelText('User to run filter as')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Actions' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Options' })).toBeInTheDocument();
    for (const label of [
      'Archive all matches', 'Unarchive all matches', 'Update used disk space',
      'Create video for all matches', 'Upload all matches', 'Email details of all matches',
      'Message details of all matches', 'Execute command on all matches',
      'Delete all matches', 'Copy all matches', 'Move all matches',
      'Run filter in background', 'Run filter concurrently', 'Lock Rows',
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    expect(screen.getByLabelText(/^Execute Interval/)).toHaveValue(60);

    for (const name of ['Save', 'Save As', 'Delete', 'Debug', 'Reset']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    // Nothing selected yet: Save needs a name, Delete needs a row.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('draws Use Filter, User, Sort and Skip Locked as Chosen single selects, as legacy does', async () => {
    const user = userEvent.setup();
    stub();
    await mount();
    await chosenFilterLoaded(user);
    for (const name of ['Use Filter', 'User to run filter as', 'Sort by', 'Sort direction', 'Skip Locked']) {
      const box = screen.getByLabelText(name);
      expect(box).toHaveAttribute('role', 'combobox');
      expect(box.tagName).toBe('BUTTON');
    }
    expect(screen.getByLabelText('User to run filter as')).toHaveTextContent('admin');
    await pickChosenSingle(user, 'User to run filter as', 'operator');
    expect(screen.getByLabelText('User to run filter as')).toHaveTextContent('operator');
  });

  it('draws a Tags term as a Chosen box of chips, No Tag and Any Tag first', async () => {
    const user = userEvent.setup();
    stub();
    server.use(http.get('/api/v3/tags', () => HttpResponse.json(paged([
      { id: 3, name: 'test' }, { id: 4, name: 'delivery' },
    ]))));
    await mount();
    await chooser();
    await user.click(screen.getByRole('button', { name: 'Add condition' }));
    await user.selectOptions(within(screen.getByTestId('filter-term')).getByLabelText('Attribute'), 'Tags');
    const value = await within(screen.getByTestId('filter-term')).findByRole('combobox', { name: 'Value' });
    await user.click(value);
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Value' })).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['No Tag', 'Any Tag', 'delivery', 'test']));
    await user.keyboard('{Escape}');
    await pickChosen(user, 'Value', 'test', 'delivery');
    expect(chosenChips('Value')).toEqual(['test', 'delivery']);
    // No Tag only works as the whole value, so picking it drops the tags.
    await pickChosen(user, 'Value', 'No Tag');
    expect(chosenChips('Value')).toEqual(['No Tag']);
    // The filter form's term boxes have no clear-all button, unlike the events filter bar.
    expect(screen.queryByRole('button', { name: 'Clear value' })).toBeNull();
  });

  it('loads a chosen filter: terms into the builder, columns into the checkboxes', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooseFilter(user, '1');

    expect(screen.getByLabelText('Name')).toHaveValue('PurgeWhenFull');
    expect(screen.getAllByTestId('filter-term')).toHaveLength(3);
    expect(screen.getByLabelText('Delete all matches')).toBeChecked();
    expect(screen.getByLabelText('Run filter in background')).toBeChecked();
    expect(screen.getByLabelText('Archive all matches')).not.toBeChecked();
    expect(screen.getByLabelText('Sort by')).toHaveTextContent('Id');
    expect(screen.getByLabelText('Sort direction')).toHaveTextContent('Asc');
    expect(screen.getByLabelText('Limit to first')).toHaveValue(100);
    expect(screen.getByLabelText('Skip Locked')).toHaveTextContent('No');

    // Selection is pushed to the URL so the form is linkable.
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({ replace: true }));
  });

  it('shows the chosen filter\'s own log under the form (new in 1.39.41)', async () => {
    const user = userEvent.setup();
    stub();
    const asked: string[] = [];
    server.use(http.get('/api/v3/logs', ({ request }) => {
      asked.push(new URL(request.url).searchParams.get('component') ?? '');
      return HttpResponse.json({
        items: [{ id: 5, time_key: '1760000000', level: 0, code: 'INF', component: 'zmfilter_1', message: 'Purged 3 events', pid: 9, file: 'zmfilter.pl', line: 1 }],
        total: 1, per_page: 10, current_page: 1, last_page: 1,
      });
    }));
    await mount();
    expect(screen.queryByTestId('filter-log')).toBeNull();

    await chooseFilter(user, '1');
    const panel = await screen.findByTestId('filter-log');
    expect(within(panel).getByText('Filter log')).toBeInTheDocument();
    expect(await within(panel).findByText('Purged 3 events')).toBeInTheDocument();
    expect(asked).toContain('zmfilter_1');
  });

  it('PUTs the name, query_json and every column on Save', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> | undefined;
    server.use(http.put('/api/v3/filters/1', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(PURGE_WHEN_FULL_ROW);
    }));
    await mount();

    await chooseFilter(user, '1');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body!.name).toBe('PurgeWhenFull');
    // An untouched filter round-trips its query byte-for-byte.
    expect(body!.query_json).toBe(PURGE_WHEN_FULL_QUERY_JSON);
    expect(body).toMatchObject({
      auto_delete: 1, background: 1, auto_archive: 0, concurrent: 0,
      execute_interval: 60, user_id: 1, email_format: 'Individual',
    });
  });

  it('puts a newly ticked action into the saved body', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> | undefined;
    server.use(http.put('/api/v3/filters/2', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(UPDATE_DISK_SPACE_ROW);
    }));
    await mount();

    await chooseFilter(user, '2');
    await user.click(screen.getByLabelText('Archive all matches'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({ auto_archive: 1, update_disk_space: 1 });
  });

  it('POSTs a brand-new filter built in the rule builder', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> | undefined;
    server.use(http.post('/api/v3/filters', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...PURGE_WHEN_FULL_ROW, id: 77, name: 'Front door only' });
    }));
    await mount();

    await chooser();
    await user.type(screen.getByLabelText('Name'), 'Front door only');
    await user.click(screen.getByRole('button', { name: 'Add condition' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body!.name).toBe('Front door only');
    const q = JSON.parse(String(body!.query_json)) as { terms: Array<Record<string, string>> };
    expect(q.terms).toEqual([
      { obr: '0', attr: 'MonitorId', op: '=', val: '1', cbr: '0' },
    ]);
    expect(body).toMatchObject({ execute_interval: 60, auto_delete: 0 });
  });

  it('Save As POSTs a copy under the name in the Name field, as legacy does', async () => {
    const user = userEvent.setup();
    stub();
    const prompt = vi.spyOn(window, 'prompt');
    let body: Record<string, unknown> | undefined;
    server.use(http.post('/api/v3/filters', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...PURGE_WHEN_FULL_ROW, id: 78, name: 'PurgeWhenFull spare' });
    }));
    await mount();

    await chooseFilter(user, '1');
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'PurgeWhenFull spare');
    await user.click(screen.getByRole('button', { name: 'Save As' }));

    expect(prompt).not.toHaveBeenCalled();
    await waitFor(() => expect(body).toBeDefined());
    expect(body!.name).toBe('PurgeWhenFull spare');
    expect(body!.query_json).toBe(PURGE_WHEN_FULL_QUERY_JSON);
  });

  it('groups the terms and sort in a Query fieldset, with legacy\'s limits and titles', async () => {
    const user = userEvent.setup();
    stub();
    await mount();
    await chooseFilter(user, '1');
    const query = screen.getByRole('group', { name: 'Query' });
    expect(within(query).getAllByTestId('filter-term')).toHaveLength(3);
    expect(within(query).getByLabelText('Sort by')).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '64');
    expect(screen.getByLabelText('Skip Locked')).toHaveAttribute(
      'title', 'Leave out events another filter is already working on. Requires Lock Rows.',
    );
    expect(screen.getByLabelText('Command')).toHaveAttribute('maxlength', '255');
  });

  it('Save As needs a name, like Save', async () => {
    const user = userEvent.setup();
    stub();
    await mount();
    await chooseFilter(user, '1');
    await user.clear(screen.getByLabelText('Name'));
    expect(screen.getByRole('button', { name: 'Save As' })).toBeDisabled();
  });

  it('Delete confirms by name, then DELETEs and clears the form', async () => {
    const user = userEvent.setup();
    stub();
    const deleted: string[] = [];
    server.use(http.delete('/api/v3/filters/:id', ({ params }) => {
      deleted.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }));
    await mount();

    await chooseFilter(user, '1');
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/Delete the filter "PurgeWhenFull"\?/)).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(deleted).toEqual(['1']));
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue(''));
  });

  it('Delete does nothing when the dialog is dismissed', async () => {
    const user = userEvent.setup();
    stub();
    const deleted: string[] = [];
    server.use(http.delete('/api/v3/filters/:id', ({ params }) => {
      deleted.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }));
    await mount();

    await chooseFilter(user, '1');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    await new Promise((r) => setTimeout(r, 20));
    expect(deleted).toEqual([]);
  });

  it('warns, and asks again, when a condition-less filter would delete everything', async () => {
    const user = userEvent.setup();
    stub();
    const posts: unknown[] = [];
    server.use(http.post('/api/v3/filters', async ({ request }) => {
      posts.push(await request.json());
      return HttpResponse.json(PURGE_WHEN_FULL_ROW);
    }));
    await mount();

    await chooser();
    await user.type(screen.getByLabelText('Name'), 'Reaper');
    await user.click(screen.getByLabelText('Delete all matches'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No conditions + Delete all matches = every event will be deleted when this filter runs.',
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/can delete archived events/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(posts).toEqual([]);
  });

  it('shows an unreadable query raw and refuses to save over it', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooseFilter(user, '9');

    const box = await screen.findByTestId('unreadable-query');
    expect(box).toHaveTextContent('no "terms" array');
    expect(box).toHaveTextContent('"field":"cause"');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save As' })).toBeDisabled();
    // The rule builder is not offered at all — nothing to edit safely.
    expect(screen.queryByRole('button', { name: 'Add condition' })).toBeNull();
    // Delete still works: the row itself is fine.
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it('round-trips Sort by / direction / Skip Locked / Limit into query_json', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> | undefined;
    server.use(http.put('/api/v3/filters/2', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(UPDATE_DISK_SPACE_ROW);
    }));
    await mount();

    await chooseFilter(user, '2');
    await pickChosenSingle(user, 'Sort by', 'Max. Score');
    await pickChosenSingle(user, 'Sort direction', 'Asc');
    await pickChosenSingle(user, 'Skip Locked', 'Yes');
    const limit = screen.getByLabelText('Limit to first');
    await user.clear(limit);
    await user.type(limit, '25');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(JSON.parse(String(body!.query_json))).toMatchObject({
      sort_field: 'MaxScore', sort_asc: '1', skip_locked: '1', limit: '25',
    });
  });

  it('reveals the command box, email fields and storage pickers with their actions', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooser();
    // Legacy shows the command box beside its checkbox, ticked or not.
    expect(screen.getByLabelText('Command')).toBeInTheDocument();
    expect(screen.queryByLabelText('Copy to')).toBeNull();

    await user.click(screen.getByLabelText('Execute command on all matches'));
    await user.type(await screen.findByLabelText('Command'), '/usr/bin/notify %EI%');

    await user.click(screen.getByLabelText('Email details of all matches'));
    await user.type(await screen.findByLabelText('Email To'), 'ops@example.net');
    expect(screen.getByLabelText('Email Subject')).toBeInTheDocument();
    expect(screen.getByLabelText('Email Body')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Individual' })).toBeChecked();
    expect(screen.getByLabelText('Email Server')).toHaveAttribute('placeholder', 'localhost');

    await user.click(screen.getByLabelText('Copy all matches'));
    const copyTo = await screen.findByLabelText('Copy to');
    expect(within(copyTo).getByRole('option', { name: 'Default' })).toBeInTheDocument();

    await user.click(screen.getByLabelText('Move all matches'));
    expect(await screen.findByLabelText('Move to')).toBeInTheDocument();
  });

  it('sends the command, email and copy-target columns on save', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> | undefined;
    server.use(http.put('/api/v3/filters/2', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(UPDATE_DISK_SPACE_ROW);
    }));
    await mount();

    await chooseFilter(user, '2');
    await user.click(screen.getByLabelText('Execute command on all matches'));
    await user.type(await screen.findByLabelText('Command'), '/bin/true');
    await user.click(screen.getByLabelText('Copy all matches'));
    await user.selectOptions(await screen.findByLabelText('Copy to'), '1');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({
      auto_execute: 1, auto_execute_cmd: '/bin/true', auto_copy: 1, auto_copy_to: 1,
    });
  });

  it('sends the whole email block, the move target and the execute interval', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> | undefined;
    server.use(http.put('/api/v3/filters/2', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(UPDATE_DISK_SPACE_ROW);
    }));
    await mount();

    await chooseFilter(user, '2');

    await user.click(screen.getByLabelText('Email details of all matches'));
    await user.type(await screen.findByLabelText('Email To'), 'ops@example.net');
    await user.type(screen.getByLabelText('Email Subject'), 'ZM alarm');
    await user.type(screen.getByLabelText('Email Body'), 'Event %EI% fired');
    await user.click(screen.getByRole('radio', { name: 'Summary' }));

    await user.click(screen.getByLabelText('Move all matches'));
    await user.selectOptions(await screen.findByLabelText('Move to'), '1');

    const interval = screen.getByLabelText(/^Execute Interval/);
    await user.clear(interval);
    await user.type(interval, '300');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({
      auto_email: 1,
      email_to: 'ops@example.net',
      email_subject: 'ZM alarm',
      email_body: 'Event %EI% fired',
      email_format: 'Summary',
      auto_move: 1,
      auto_move_to: 1,
      execute_interval: 300,
    });
  });

  it('floors a nonsense execute interval at zero', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooser();
    const interval = screen.getByLabelText(/^Execute Interval/);
    await user.clear(interval);
    expect(interval).toHaveValue(0);
  });

  it('Reset drops unsaved edits back to the stored row', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooseFilter(user, '1');
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Scribbled over');
    await user.click(screen.getByLabelText('Archive all matches'));

    await user.click(screen.getByRole('button', { name: 'Reset' }));

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('PurgeWhenFull'));
    expect(screen.getByLabelText('Archive all matches')).not.toBeChecked();
  });

  it('Debug shows the backend AST for a saved row and our own for a draft', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooser();
    await user.click(screen.getByRole('button', { name: 'Debug' }));
    expect(await screen.findByTestId('filter-debug')).toBeInTheDocument();

    // `Update DiskSpace` carries the backend's own parse in `filter`.
    await chooseFilter(user, '2');
    await waitFor(() => expect(screen.getByTestId('filter-debug')).toHaveTextContent('"disk_space"'));

    await user.click(screen.getByRole('button', { name: 'Debug' }));
    expect(screen.queryByTestId('filter-debug')).toBeNull();
  });

  it('lists matches through the server preview', async () => {
    const user = userEvent.setup();
    stub();
    let ast: unknown;
    server.use(http.post('/api/v3/filters/preview', async ({ request }) => {
      ast = await request.json();
      return HttpResponse.json({
        items: [{
          id: 5150, monitor_id: 1, name: 'Event-5150', cause: 'Motion',
          start_date_time: '2026-08-21T06:40:00Z', end_date_time: '2026-08-21T06:41:00Z',
          length: '60.00', archived: 0,
        }],
        total: 1, per_page: 50, current_page: 1, last_page: 1,
      });
    }));
    await mount();

    // `Update DiskSpace` maps cleanly onto the backend AST.
    await chooseFilter(user, '2');
    await user.click(screen.getByRole('button', { name: 'Preview matches' }));

    expect(await screen.findByText('Event-5150')).toBeInTheDocument();
    expect(screen.getByText('1 match (server preview)')).toBeInTheDocument();
    expect(ast).toMatchObject({ where: { match: 'all' } });
    expect(screen.getByRole('button', { name: 'Hide matches' })).toBeInTheDocument();
  });

  it('links View matches to Montage Review framed by the terms', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooseFilter(user, '2');
    expect(screen.getByRole('link', { name: 'View matches' })).toHaveAttribute(
      'href', expect.stringContaining('/montagereview'),
    );
  });

  it('draws Save / Save As / Delete disabled with a reason for an events-View user', async () => {
    signIn(perms({ events: 'View' }));
    stub();
    await mount();

    await chooser();
    // filter.php:437-439 renders all three, disabled without Events edit.
    for (const name of ['Save', 'Save As', 'Delete']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('title', `${name}: disabled because cannot edit Events`);
    }
    // Read-only inspection still works.
    expect(screen.getByRole('button', { name: 'Debug' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
  });

  it('disables the run-as select when the caller may not list users', async () => {
    signIn(perms({ system: 'None' }));
    stub({ users: [] });
    await mount();

    const runAs = await screen.findByLabelText('User to run filter as');
    expect(runAs).toBeDisabled();
    expect(runAs).toHaveAttribute('title', 'Listing users needs System view permission.');
  });

  it('picks the run-as user when the list is available', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> | undefined;
    server.use(http.put('/api/v3/filters/2', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(UPDATE_DISK_SPACE_ROW);
    }));
    await mount();

    await chooseFilter(user, '2');
    await pickChosenSingle(user, 'User to run filter as', 'operator');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body!.user_id).toBe(2);
  });

  it('renders the backend error instead of the form', async () => {
    server.use(
      http.get('/api/v3/filters', () =>
        HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'filters table locked' }, { status: 500 })),
      http.get('/api/v3/monitors', () => HttpResponse.json(paged([]))),
      http.get('/api/v3/storage', () => HttpResponse.json(paged([]))),
      http.get('/api/v3/users', () => HttpResponse.json(paged([]))),
    );
    await mount();

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
    expect(screen.queryByLabelText('Use Filter')).toBeNull();
  });

  it('reports a dead backend as unreachable', async () => {
    server.use(
      http.get('/api/v3/filters', () => HttpResponse.error()),
      http.get('/api/v3/monitors', () => HttpResponse.json(paged([]))),
      http.get('/api/v3/storage', () => HttpResponse.json(paged([]))),
      http.get('/api/v3/users', () => HttpResponse.json(paged([]))),
    );
    await mount();

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
  });

  it('opens the filter named by ?id=', async () => {
    mockSearch = { id: 2 };
    stub();
    await mount();

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Update DiskSpace'));
    expect(screen.getByLabelText('Update used disk space')).toBeChecked();
  });

  it('seeds a new draft from ?terms= (the Events list hand-off)', async () => {
    mockSearch = {
      terms: JSON.stringify([{ attr: 'MonitorId', op: '=', val: '1' }]),
    };
    stub();
    await mount();

    await chooser();
    expect(screen.getAllByTestId('filter-term')).toHaveLength(1);
    expect(screen.getByLabelText('Name')).toHaveValue('');
    expect(screen.getByLabelText('Use Filter')).toHaveValue('');
  });

  it('removes a condition from the builder', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooseFilter(user, '1');
    expect(screen.getAllByTestId('filter-term')).toHaveLength(3);

    await user.click(screen.getAllByRole('button', { name: 'Remove condition' })[0]);
    expect(screen.getAllByTestId('filter-term')).toHaveLength(2);
  });
});

describe('ClassicFiltersPage — legacy header details', () => {
  /** A config table with the named rows overridden. */
  const configs = (over: Record<string, string>) => http.get('/api/v3/configs', () => HttpResponse.json(paged(
    Object.entries({
      ZM_WEB_ID_ON_FILTER: '0', ZM_OPT_FFMPEG: '1', ZM_OPT_UPLOAD: '1',
      ZM_OPT_EMAIL: '1', ZM_OPT_MESSAGE: '1', ...over,
    }).map(([name, value]) => ({ name, value })),
  )));

  it('sorts the chooser by name, case-insensitively', async () => {
    stub();
    await mount();
    const names = await chooser();
    expect(names).toEqual(['Choose Filter', 'Nightly*&', 'Old dashboard filter*', 'PurgeWhenFull*', 'Update DiskSpace*']);
  });

  it('prefixes the options with the id when ZM_WEB_ID_ON_FILTER is set', async () => {
    stub();
    server.use(configs({ ZM_WEB_ID_ON_FILTER: '1' }));
    await mount();
    await waitFor(async () => expect(await chooser()).toContain('1 PurgeWhenFull*'));
  });

  it('shows the loaded filter\u2019s id and its [background] / [concurrent] tags', async () => {
    const user = userEvent.setup();
    stub();
    await mount();

    await chooseFilter(user, '4');
    expect(await screen.findByText('[background] [concurrent]')).toBeInTheDocument();
    // The read-only Id row legacy shows for a stored filter.
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('defaults the run-as select to the signed-in operator, with no blank option', async () => {
    stub();
    await mount();
    const runAs = await screen.findByLabelText('User to run filter as');
    await waitFor(() => expect(runAs).toHaveTextContent('admin'));
    const user = userEvent.setup();
    await user.click(runAs);
    expect(within(screen.getByRole('listbox', { name: 'User to run filter as' })).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['admin', 'operator']);
  });

  it('hides the actions their ZM_OPT_* row switches off', async () => {
    stub();
    server.use(configs({ ZM_OPT_FFMPEG: '0', ZM_OPT_UPLOAD: '0', ZM_OPT_EMAIL: '0', ZM_OPT_MESSAGE: '0' }));
    await mount();

    await chooser();
    await waitFor(() => expect(screen.queryByLabelText('Create video for all matches')).toBeNull());
    expect(screen.queryByLabelText('Upload all matches')).toBeNull();
    expect(screen.queryByLabelText('Email details of all matches')).toBeNull();
    expect(screen.queryByLabelText('Message details of all matches')).toBeNull();
    // Not optional: these are always on the form.
    expect(screen.getByLabelText('Archive all matches')).toBeInTheDocument();
    expect(screen.getByLabelText('Delete all matches')).toBeInTheDocument();
  });

  it('hides the Execute command action from an operator without System edit', async () => {
    signIn(perms({ system: 'View' }));
    stub();
    await mount();
    await chooser();
    await waitFor(() => expect(screen.queryByLabelText('Execute command on all matches')).toBeNull());
  });

  it('sends the email server and a NULL move target', async () => {
    const user = userEvent.setup();
    stub();
    let body: Record<string, unknown> = {};
    server.use(http.put('/api/v3/filters/2', async ({ request }) => {
      body = await request.json() as Record<string, unknown>;
      return HttpResponse.json(UPDATE_DISK_SPACE_ROW);
    }));
    await mount();

    await chooseFilter(user, '2');
    await user.click(screen.getByLabelText('Email details of all matches'));
    await user.type(await screen.findByLabelText('Email Server'), 'smtp.example.com');
    await user.click(screen.getByLabelText('Move all matches'));
    await user.selectOptions(screen.getByDisplayValue('Zero'), '');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(body.email_server).toBe('smtp.example.com'));
    expect(body.auto_move_to).toBeNull();
  });

  it('will not let a filter be saved with an empty condition value', async () => {
    const user = userEvent.setup();
    stub();
    const posts: unknown[] = [];
    server.use(http.post('/api/v3/filters', async ({ request }) => {
      posts.push(await request.json());
      return HttpResponse.json(PURGE_WHEN_FULL_ROW);
    }));
    await mount();

    await chooser();
    await user.type(screen.getByLabelText('Name'), 'Broken');
    await user.click(screen.getByRole('button', { name: 'Add condition' }));
    // Switching the attribute clears the value, as legacy does.
    await user.selectOptions(screen.getByLabelText('Attribute'), 'Cause');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(useToastStore.getState().toasts.some((x) => /needs a value/.test(x.message))).toBe(true));
    expect(posts).toEqual([]);
  });
});

describe('ClassicFiltersPage: legacy wording and Execute (EV-3)', () => {
  it('draws Execute disabled until an action is ticked, as filter.js updateButtons does', async () => {
    const user = userEvent.setup();
    stub();
    await mount();
    await chooser();
    const execute = screen.getByRole('button', { name: 'Execute' });
    expect(execute).toBeDisabled();
    expect(execute).toHaveAttribute('title', 'Execute: disabled because Archive, Unarchive or Delete is not ticked');
    await user.click(screen.getByLabelText('Archive all matches'));
    expect(screen.getByRole('button', { name: 'Execute' })).toBeEnabled();
    // Never pressed: Execute acts on real events.
  });

  it('draws Execute disabled for an operator without Events edit, even with an action ticked', async () => {
    const user = userEvent.setup();
    signIn(perms({ events: 'View' }));
    stub();
    await mount();
    await chooser();
    await user.click(screen.getByLabelText('Archive all matches'));
    const execute = screen.getByRole('button', { name: 'Execute' });
    expect(execute).toBeDisabled();
    expect(execute).toHaveAttribute('title', 'Execute: disabled because cannot edit Events');
  });

  it('names the Archived values Unarchived Only / Archived Only', async () => {
    const user = userEvent.setup();
    stub();
    await mount();
    await chooser();
    await user.click(screen.getByRole('button', { name: 'Add condition' }));
    const term = screen.getByTestId('filter-term');
    await user.selectOptions(within(term).getByLabelText('Attribute'), 'Archived');
    const values = within(within(term).getByLabelText('Value')).getAllByRole('option').map((o) => o.textContent);
    expect(values).toEqual(['Unarchived Only', 'Archived Only']);
  });

  it('starts a new filter sorted Asc, from ZM_WEB_EVENT_SORT_ORDER\'s shipped value', async () => {
    stub();
    await mount();
    await chooser();
    expect(screen.getByLabelText('Sort direction')).toHaveTextContent(/^Asc$/);
  });

  it('follows ZM_WEB_EVENT_SORT_ORDER and _FIELD for a new filter, as Filter::sort_asc does', async () => {
    stub();
    server.use(http.get('/api/v3/configs', () => HttpResponse.json({
      items: [
        { name: 'ZM_WEB_EVENT_SORT_ORDER', value: 'desc' },
        { name: 'ZM_WEB_EVENT_SORT_FIELD', value: 'Id' },
      ],
      total: 2, per_page: 1000, current_page: 1, last_page: 1,
    })));
    await mount();
    await chooser();
    await waitFor(() => expect(screen.getByLabelText('Sort direction')).toHaveTextContent(/^Desc$/));
    expect(screen.getByLabelText('Sort by')).toHaveTextContent(/^Id$/);
  });

  it('labels the DiskSpace sort "File System Disk Space"', async () => {
    const user = userEvent.setup();
    stub();
    await mount();
    await chooser();
    await user.click(screen.getByRole('combobox', { name: 'Sort by' }));
    expect(within(screen.getByRole('listbox', { name: 'Sort by' })).getByRole('option', { name: 'File System Disk Space' }))
      .toBeInTheDocument();
    await user.keyboard('{Escape}');
  });
});
