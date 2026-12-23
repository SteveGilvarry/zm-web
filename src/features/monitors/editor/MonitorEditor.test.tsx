import { describe, expect, it, vi } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import type { Monitor } from '@/types';

const page = <T,>(items: T[]) => ({ items, total: items.length, per_page: 500, current_page: 1, last_page: 1 });

/** Lookup tables every render of the editor fetches. */
const server = setupServer(
  http.get('/api/v3/controls', () => HttpResponse.json(page([]))),
  http.get('/api/v3/storage', () => HttpResponse.json(page([
    { id: 1, name: 'Default', path: '/var/cache/zoneminder/events', type: 'local', enabled: 1 },
    { id: 2, name: 'NAS', path: '/mnt/nas', type: 'local', enabled: 1 },
  ]))),
  http.get('/api/v3/servers', () => HttpResponse.json(page([]))),
  http.get('/api/v3/manufacturers', () => HttpResponse.json(page([{ id: 12, name: 'HikVision' }]))),
  http.get('/api/v3/models', () => HttpResponse.json(page([{ id: 7, name: 'DS-2CD2087', manufacturer_id: 12 }]))),
  http.get('/api/v3/control_presets', () => HttpResponse.json(page([{ monitor_id: 1, preset: 3, label: 'Gate' }]))),
  http.get('/api/v3/monitors', () => HttpResponse.json(page([{ id: 1, name: 'Front Door' }, { id: 2, name: 'Driveway' }]))),
  http.get('/api/v3/groups', () => HttpResponse.json(page([{ id: 1, name: 'Front Yard', parent_id: null }, { id: 2, name: 'Back', parent_id: null }]))),
  http.get('/api/v3/groups-monitors', () => HttpResponse.json(page([{ id: 55, group_id: 1, monitor_id: 1 }]))),
);
beforeAll(() => {
  // A token without a `perms` claim reads as Edit everywhere, so the Save /
  // Delete controls (behind <RequirePerm monitors Edit>) render.
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: { iat: 0, exp: 0, user: 'admin' }, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'bypass' });
});
afterEach(() => server.resetHandlers());
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

// Mock TanStack Router's Link for the same reason as MonitorThumbnail tests.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search }: { children: React.ReactNode; to?: string; params?: Record<string, string>; search?: Record<string, unknown> }) => {
    let href = to ?? '#';
    for (const [k, v] of Object.entries(params ?? {})) href = href.replace(`$${k}`, v);
    if (search) href += '?' + new URLSearchParams(search as Record<string, string>).toString();
    return <a href={href}>{children}</a>;
  },
}));

const { MonitorEditor } = await import('./MonitorEditor');

const monitor: Monitor = {
  id: 1,
  name: 'Front Door',
  notes: 'driveway-facing',
  width: 1920,
  height: 1080,
  orientation: 'ROTATE_0',
  capturing: 'Always',
  analysing: 'Always',
  recording: 'OnMotion',
  function: 'Modect',
  type: 'Ffmpeg',
  host: '192.168.1.10',
  port: '554',
  path: '/Streaming/Channels/101',
  storage_id: 1,
} as unknown as Monitor;

const patchSpy = () => {
  let captured: Record<string, unknown> | null = null;
  server.use(
    http.patch('/api/v3/monitors/1', async ({ request }) => {
      captured = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...monitor, ...captured });
    }),
  );
  return () => captured;
};

describe('MonitorEditor — diff tracking', () => {
  it('shows "No pending changes" on initial mount', () => {
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    expect(screen.getByText(/no pending changes/i)).toBeInTheDocument();
  });

  it('flips to an "unsaved changes" badge as soon as a field edits', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);

    const nameInput = screen.getByDisplayValue('Front Door');
    await user.tripleClick(nameInput);
    await user.keyboard('Front Door (renamed)');

    expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument();
    // Save button label echoes the count.
    expect(screen.getByRole('button', { name: /^save 1$/i })).toBeInTheDocument();
  });

  it('shows a per-tab badge for changes in that tab', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);

    const nameInput = screen.getByDisplayValue('Front Door');
    await user.tripleClick(nameInput);
    await user.keyboard('Updated');

    // General tab gets a "1" badge on its left-rail entry.
    const generalTab = screen.getByRole('button', { name: /general/i });
    expect(generalTab.textContent).toContain('1');
  });

  it('Reset clears all pending changes back to baseline', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);

    const nameInput = screen.getByDisplayValue('Front Door');
    await user.tripleClick(nameInput);
    await user.keyboard('Renamed');

    expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /reset/i }));
    expect(screen.getByText(/no pending changes/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Front Door')).toBeInTheDocument();
  });
});

describe('MonitorEditor — save', () => {
  it('PATCHes only changed keys, not the whole monitor', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    const nameInput = screen.getByDisplayValue('Front Door');
    await user.tripleClick(nameInput);
    await user.keyboard('New Name');

    await user.click(screen.getByRole('button', { name: /^save 1$/i }));

    // PATCH body must contain ONLY the changed field, not the rest.
    await waitFor(() => expect(captured()).toEqual({ name: 'New Name' }));
  });

  it('"Save and close" PATCHes and then calls onClose', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const captured = patchSpy();

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={onClose} />);
    await user.tripleClick(screen.getByDisplayValue('Front Door'));
    await user.keyboard('Renamed');
    await user.click(screen.getByRole('button', { name: /save and close/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(captured()).toEqual({ name: 'Renamed' });
  });

  it('refuses to save an empty name and points at the field instead of PATCHing', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.clear(screen.getByDisplayValue('Front Door'));
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/required/i);
    expect(screen.getByText(/fix the highlighted fields/i)).toBeInTheDocument();
    expect(captured()).toBeNull();
  });

  it('flags a zero width on the Source tab and blocks the save', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    const width = screen.getByLabelText('Width (px)');
    await user.clear(width);
    await user.type(width, '0');
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/at least 1/i);
    expect(captured()).toBeNull();
    // The rail shows the error count on the tab.
    expect(screen.getByLabelText(/1 invalid field in source/i)).toBeInTheDocument();
  });

  it('maps a backend 422 `details: [[field, message]]` onto the field and jumps to its tab', async () => {
    const user = userEvent.setup();
    server.use(
      http.patch('/api/v3/monitors/1', () => HttpResponse.json({
        kind: 'validation', error_message: 'validation failed', code: 422,
        details: [['name', 'a monitor with this name already exists']],
      }, { status: 422 })),
    );

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.tripleClick(screen.getByDisplayValue('Front Door'));
    await user.keyboard('Gatehouse');
    // Leave General so the jump-back is observable.
    await user.click(screen.getByRole('button', { name: /^mqtt$/i }));
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));

    await waitFor(() => expect(screen.getByRole('heading', { name: /^general$/i })).toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(/already exists/i);
  });
});

describe('MonitorEditor — legacy validateForm', () => {
  it('refuses another monitor’s name before it reaches the API', async () => {
    let patched = false;
    server.use(http.patch('/api/v3/monitors/1', () => { patched = true; return HttpResponse.json(monitor); }));
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.tripleClick(screen.getByDisplayValue('Front Door'));
    await user.keyboard('Driveway');
    await user.click(screen.getByRole('button', { name: /^mqtt$/i }));
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Duplicate Monitor Name');
    expect(screen.getByRole('heading', { name: /^general$/i })).toBeInTheDocument();
    expect(patched).toBe(false);
  });

  it('moves credentials typed into the FFmpeg URL into Username and Password', async () => {
    const captured = patchSpy();
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, path: '' } as Monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    const path = screen.getByRole('textbox', { name: 'Source path' });
    fireEvent.change(path, { target: { value: 'rtsp://admin:p%40ss@10.0.0.9/live' } });
    expect(path).toHaveValue('rtsp://10.0.0.9/live');
    expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('admin');
    await user.click(screen.getByRole('button', { name: /^save \d+$/i }));
    await waitFor(() => expect(captured()).toMatchObject({ path: 'rtsp://10.0.0.9/live', user: 'admin', pass: 'p@ss' }));
  });

  it('asks before saving a recording monitor that stores neither JPEGs nor video', async () => {
    const captured = patchSpy();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, save_jpe_gs: 0, video_writer: 1 } as Monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^recording$/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Video writer' }), '0');
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    expect(confirmSpy).toHaveBeenCalledWith('SaveJPEGs and VideoWriter are both set to disabled.  Nothing will be recorded!');
    expect(captured()).toBeNull();
    confirmSpy.mockRestore();
  });

  it('keeps Pre Event Count within a set Maximum Image Buffer Size', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, pre_event_count: 5, max_image_buffer_count: 10 } as Monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^buffers$/i }));
    const pre = screen.getByRole('spinbutton', { name: 'Pre-event frames' });
    fireEvent.change(pre, { target: { value: '20' } });
    expect(screen.getByRole('spinbutton', { name: 'Max image buffer (frames)' })).toHaveValue(20);
  });
});

describe('MonitorEditor — rows legacy has that modern lacked', () => {
  it('restores a deleted monitor with deleted: false', async () => {
    const captured = patchSpy();
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, deleted: true } as unknown as Monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('checkbox', { name: 'Restore this deleted monitor' }));
    // Still offered after ticking, until the save lands.
    expect(screen.getByRole('checkbox', { name: 'Restore this deleted monitor' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ deleted: false }));
  });

  it('is not offered on a live monitor; Triggers reads None available', () => {
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    expect(screen.queryByRole('checkbox', { name: 'Restore this deleted monitor' })).not.toBeInTheDocument();
    expect(screen.getByText('None available')).toBeInTheDocument();
  });

  it('Buffers shows the estimated RAM and follows the buffer sizes', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MonitorEditor monitor={{ ...monitor, colours: 4, image_buffer_count: 3, pre_event_count: 5, max_image_buffer_count: 0 } as Monitor} onClose={() => {}} />,
    );
    await user.click(screen.getByRole('button', { name: /^buffers$/i }));
    expect(screen.getByTestId('estimated-ram')).toHaveTextContent('Min: 63.28MB Max: Unlimited');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Max image buffer (frames)' }), { target: { value: '121' } });
    expect(screen.getByTestId('estimated-ram')).toHaveTextContent('Max: 1GB');
  });
});

describe('MonitorEditor — header actions', () => {
  it('links to Watch, Cycle (with monitor_id) and Zones', () => {
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    const nav = screen.getByRole('navigation', { name: /monitor shortcuts/i });
    expect(within(nav).getByRole('link', { name: /watch/i })).toHaveAttribute('href', '/monitors/1');
    expect(within(nav).getByRole('link', { name: /cycle/i })).toHaveAttribute('href', '/cycle?monitor_id=1');
    expect(within(nav).getByRole('link', { name: /zones/i })).toHaveAttribute('href', '/monitors/1/zones');
  });

  it('Delete asks first, then DELETEs and calls onDeleted', async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    const onClose = vi.fn();
    let deleted = false;
    server.use(http.delete('/api/v3/monitors/1', () => { deleted = true; return new HttpResponse(null, { status: 204 }); }));
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={onClose} onDeleted={onDeleted} />);
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Front Door'));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(deleted).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('Delete does nothing when the confirm is declined', async () => {
    const user = userEvent.setup();
    let deleted = false;
    server.use(http.delete('/api/v3/monitors/1', () => { deleted = true; return new HttpResponse(null, { status: 204 }); }));
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    expect(deleted).toBe(false);
    confirmSpy.mockRestore();
  });

  it('hides Save and Delete from a viewer without Monitors edit', async () => {
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'viewer', perms: { monitors: 'View' } } });
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: /^delete$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^save/i })).not.toBeInTheDocument();
    expect(screen.getByText(/read-only/i)).toBeInTheDocument();
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin' } });
  });
});

describe('MonitorEditor — discard confirmation', () => {
  it('prompts before cancelling with unsaved changes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={onClose} />);
    const nameInput = screen.getByDisplayValue('Front Door');
    await user.tripleClick(nameInput);
    await user.keyboard('Renamed');

    await user.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(confirmSpy).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled(); // user declined the discard
    confirmSpy.mockRestore();
  });

  it('cancels without prompt when there are no changes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const confirmSpy = vi.spyOn(window, 'confirm');

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
    confirmSpy.mockRestore();
  });
});

describe('MonitorEditor — tab navigation', () => {
  it('switches the form pane to the clicked tab', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);

    // Initially on General — title says "General".
    expect(screen.getByRole('heading', { name: /^general$/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^source$/i }));
    expect(screen.getByRole('heading', { name: /^source$/i })).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------------ */
/*  Source tab swaps widgets on the source type                             */
/* ------------------------------------------------------------------------ */

describe('MonitorEditor — type-dependent Source tab', () => {
  it('FFmpeg shows path / method / decoder and no V4L device fields', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));

    expect(screen.getByText('Source path')).toBeInTheDocument();
    expect(screen.getByText('Decoder')).toBeInTheDocument();
    expect(screen.getByText('Decoder hardware acceleration')).toBeInTheDocument();
    expect(screen.getByText('Target colourspace')).toBeInTheDocument();
    expect(screen.queryByText('Device path')).not.toBeInTheDocument();
    expect(screen.queryByText('Protocol')).not.toBeInTheDocument();
    // The FFmpeg method list is the legacy TCP/UDP one.
    expect(screen.getByRole('option', { name: 'UDP multicast' })).toBeInTheDocument();
  });

  it('Local shows the V4L fields and the V4L2 deinterlace modes', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, type: 'Local', device: '/dev/video0' }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));

    expect(screen.getByText('Device path')).toBeInTheDocument();
    expect(screen.getByText('Device channel')).toBeInTheDocument();
    expect(screen.getByText('Capture palette')).toBeInTheDocument();
    expect(screen.getByText('V4L multi-buffer')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /V4L2: progressive/i })).toBeInTheDocument();
    expect(screen.queryByText('Decoder')).not.toBeInTheDocument();
    expect(screen.queryByText('Source path')).not.toBeInTheDocument();
  });

  it('WebSite shows only the URL, size and refresh — no image adjustments', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, type: 'WebSite' }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));

    expect(screen.getByText('Website URL')).toBeInTheDocument();
    expect(screen.getByText('Width (px)')).toBeInTheDocument();
    expect(screen.queryByText('Brightness')).not.toBeInTheDocument();
    expect(screen.queryByText('Orientation')).not.toBeInTheDocument();
  });

  it('changing the type on General swaps the Source widgets', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    fireEvent.change(screen.getByDisplayValue('FFmpeg'), { target: { value: 'VNC' } });
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    expect(screen.getByText('Host')).toBeInTheDocument();
    expect(screen.queryByText('Decoder')).not.toBeInTheDocument();
  });

  it('resolution preset fills width and height; the aspect lock follows width edits', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));

    fireEvent.change(screen.getByLabelText('Resolution preset'), { target: { value: '1280x720' } });
    expect(screen.getByLabelText('Width (px)')).toHaveValue(1280);
    expect(screen.getByLabelText('Height (px)')).toHaveValue(720);

    await user.click(screen.getByLabelText(/preserve aspect ratio/i));
    fireEvent.change(screen.getByLabelText('Width (px)'), { target: { value: '640' } });
    expect(screen.getByLabelText('Height (px)')).toHaveValue(360);

    await user.click(screen.getByRole('button', { name: /^save 2$/i }));
    await waitFor(() => expect(captured()).toEqual({ width: 640, height: 360 }));
  });

  it('image adjustments accept -1 (camera default) but not -2', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, brightness: 50 }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));

    const brightness = screen.getByDisplayValue('50');
    fireEvent.change(brightness, { target: { value: '-2' } });
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/at least -1/i);

    fireEvent.change(brightness, { target: { value: '-1' } });
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ brightness: -1 }));
  });
});

/* ------------------------------------------------------------------------ */
/*  Relationship fields                                                     */
/* ------------------------------------------------------------------------ */

describe('MonitorEditor — General relationships', () => {
  it('lists manufacturers and creates a new one through "Enter new…"', async () => {
    const user = userEvent.setup();
    let posted: Record<string, unknown> | null = null;
    server.use(http.post('/api/v3/manufacturers', async ({ request }) => {
      posted = await request.json() as Record<string, unknown>;
      return HttpResponse.json({ id: 99, name: posted.name });
    }));
    const captured = patchSpy();

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    const manufacturer = await screen.findByRole('option', { name: 'HikVision' });
    const select = manufacturer.closest('select')!;
    fireEvent.change(select, { target: { value: '__new__' } });
    await user.type(screen.getByLabelText(/new entry name/i), 'Reolink');
    await user.click(screen.getByRole('button', { name: /^add$/i }));

    await waitFor(() => expect(posted).toEqual({ name: 'Reolink' }));
    await waitFor(() => expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ manufacturer_id: 99 }));
  });

  it('Storage area is a select from /storage and PATCHes the numeric id', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^recording$/i }));

    const nas = await screen.findByRole('option', { name: /NAS/ });
    fireEvent.change(nas.closest('select')!, { target: { value: '2' } });
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ storage_id: 2 }));
  });

  it('clears Server with 0, since zm-api skips a null', async () => {
    const user = userEvent.setup();
    server.use(http.get('/api/v3/servers', () => HttpResponse.json(page([{ id: 4, name: 'node-b' }]))));
    const captured = patchSpy();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, server_id: 4 }} onClose={() => {}} />);
    const nodeB = await screen.findByRole('option', { name: 'node-b' });
    fireEvent.change(nodeB.closest('select')!, { target: { value: '0' } });
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ server_id: 0 }));
  });

  it('Linked monitors writes a comma-separated id list and never lists the monitor itself', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);

    const driveway = await screen.findByLabelText(/Driveway/);
    expect(screen.queryByLabelText(/^1\s*Front Door$/)).not.toBeInTheDocument();
    await user.click(driveway);
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ linked_monitors: '2' }));
  });

  it('keeps a Linked Monitors expression as typed instead of replacing it with an id list', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, linked_monitors: '2&(3|4)' }} onClose={() => {}} />);

    const box = await screen.findByRole('textbox', { name: 'Linked monitors expression' });
    expect(box).toHaveValue('2&(3|4)');
    // The checkbox helper stands down for an expression.
    expect(screen.queryByLabelText(/Driveway/)).not.toBeInTheDocument();
    await user.clear(box);
    await user.type(box, '2|4');
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ linked_monitors: '2|4' }));
  });

  it('Return location lists saved PTZ presets after None / Home', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, return_location: 3 }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^control$/i }));
    const preset = await screen.findByRole('option', { name: /Preset 3: Gate/ });
    expect((preset.closest('select') as HTMLSelectElement).value).toBe('3');
    expect(screen.getByRole('link', { name: /list/i })).toHaveAttribute('href', '/settings/ptz-controls');
  });

  it('Control type has a direct Edit link to the chosen control profile beside List', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, control_id: 7 }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^control$/i }));
    expect(screen.getByRole('link', { name: /^edit/i })).toHaveAttribute('href', '/settings/ptz-controls?id=7');
  });

  it('Control type offers no Edit link while no profile is chosen', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, control_id: null }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^control$/i }));
    expect(screen.getByRole('link', { name: /list/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^edit/i })).toBeNull();
  });

  it('group membership diffs into attach + detach calls on save', async () => {
    const user = userEvent.setup();
    const attached: unknown[] = [];
    const detached: string[] = [];
    server.use(
      http.post('/api/v3/groups-monitors', async ({ request }) => {
        attached.push(await request.json());
        return HttpResponse.json({ id: 77, group_id: 2, monitor_id: 1 });
      }),
      http.delete('/api/v3/groups-monitors/:id', ({ params }) => {
        detached.push(String(params.id));
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderWithProviders(<MonitorEditor monitor={monitor} onClose={() => {}} />);
    const frontYard = await screen.findByLabelText('Front Yard');
    expect(frontYard).toBeChecked();
    await user.click(frontYard);
    await user.click(screen.getByLabelText('Back'));
    expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(attached).toEqual([{ group_id: 2, monitor_id: 1 }]));
    expect(detached).toEqual(['55']);
    await waitFor(() => expect(screen.getByText(/no pending changes/i)).toBeInTheDocument());
  });
});

/* ------------------------------------------------------------------------ */
/*  Live-shaped record, as GET /monitors/{id} returns it                    */
/* ------------------------------------------------------------------------ */

describe('MonitorEditor — record as the API returns it', () => {
  // Copied from GET /monitors/1 on the dev box (zm-api#59): enums are the raw
  // ZoneMinder DB strings, and `pass` / `onvif_password` are absent — they are
  // write-only, so no read ever reveals them.
  const live = {
    ...monitor,
    orientation: 'ROTATE_90',
    event_close_mode: 'system',
    default_codec: 'auto',
    rtsp2_web_type: 'WebRTC',
    output_container: null,
    method: 'rtpRtsp',
    save_jpe_gs: 3,
    restream: 0,
    video_writer: 2,
    label_size: 2,
    default_rate: 100,
    default_scale: '0',
    web_colour: '#6f5873',
  } as unknown as Monitor;

  it('starts clean and shows the stored Orientation, Method, Save JPEGs, Video writer and Default scale', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={live} onClose={() => {}} />);
    expect(screen.getByText(/no pending changes/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^source$/i }));
    expect((screen.getByDisplayValue('Rotate right (90°)') as HTMLSelectElement).value).toBe('ROTATE_90');
    expect((screen.getByDisplayValue('TCP') as HTMLSelectElement).value).toBe('rtpRtsp');

    await user.click(screen.getByRole('button', { name: /^recording$/i }));
    expect((screen.getByDisplayValue('System') as HTMLSelectElement).value).toBe('system');
    expect((screen.getByDisplayValue('Frames + Analysis images') as HTMLSelectElement).value).toBe('3');
    expect((screen.getByDisplayValue('Camera passthrough') as HTMLSelectElement).value).toBe('2');

    await user.click(screen.getByRole('button', { name: /^viewing$/i }));
    expect((screen.getByDisplayValue('WebRTC') as HTMLSelectElement).value).toBe('WebRTC');
    expect((screen.getByDisplayValue('1x') as HTMLSelectElement).value).toBe('100');
    // Default scale "Auto" is stored as '0'; Default event view "Auto" is the enum member.
    const autos = screen.getAllByDisplayValue('Auto') as HTMLSelectElement[];
    // Plus Default player, whose Auto is legacy's ''.
    expect(autos.map((s) => s.value).sort()).toEqual(['', '0', 'auto']);

    await user.click(screen.getByRole('button', { name: /^timestamp$/i }));
    expect((screen.getByDisplayValue('Default') as HTMLSelectElement).value).toBe('2');
  });

  it('PATCHes only the changed key', async () => {
    const captured = patchSpy();
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={live} onClose={() => {}} />);

    await user.click(screen.getByRole('button', { name: /^source$/i }));
    fireEvent.change(screen.getByDisplayValue('Rotate right (90°)'), { target: { value: 'ROTATE_180' } });
    await user.click(screen.getByRole('button', { name: /^recording$/i }));
    fireEvent.change(screen.getByDisplayValue('Frames + Analysis images'), { target: { value: '1' } });
    await user.click(screen.getByRole('button', { name: /^save 2$/i }));

    await waitFor(() => expect(captured()).toEqual({ orientation: 'ROTATE_180', save_jpe_gs: 1 }));
  });

  it('shows the write-only passwords as "unchanged" rather than empty boxes', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={live} onClose={() => {}} />);

    await user.click(screen.getByRole('button', { name: /^source$/i }));
    const pass = screen.getByLabelText('Password') as HTMLInputElement;
    expect(pass.type).toBe('password');
    expect(pass.value).toBe('');
    expect(pass.placeholder).toMatch(/unchanged/i);
    expect(screen.getByText(/no pending changes/i)).toBeInTheDocument();
  });

  it('saving an unrelated field does not send a password, so the stored one survives', async () => {
    const captured = patchSpy();
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={live} onClose={() => {}} />);

    const nameInput = screen.getByDisplayValue('Front Door');
    await user.tripleClick(nameInput);
    await user.keyboard('Back Door');
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));

    await waitFor(() => expect(captured()).toEqual({ name: 'Back Door' }));
  });

  it('typing a password sends it; clearing the box again sends nothing', async () => {
    const captured = patchSpy();
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={live} onClose={() => {}} />);

    await user.click(screen.getByRole('button', { name: /^source$/i }));
    const pass = screen.getByLabelText('Password') as HTMLInputElement;
    await user.type(pass, 'hunter2');
    expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument();

    // Emptying it must not count as an edit — blank means "keep the stored one".
    await user.clear(pass);
    expect(screen.getByText(/no pending changes/i)).toBeInTheDocument();

    await user.type(pass, 'hunter2');
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ pass: 'hunter2' }));
  });

  it('keeps a stored value that is not in the legacy list selectable', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={{ ...live, default_scale: '75' }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^viewing$/i }));
    expect((screen.getByDisplayValue('75') as HTMLSelectElement).value).toBe('75');
    expect(screen.getByText(/no pending changes/i)).toBeInTheDocument();
  });

  it('Web colour shows a picker and the random button writes a hex colour', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={live} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^misc$/i }));
    // Picker + text box both carry the stored colour.
    expect(screen.getAllByDisplayValue('#6f5873')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /random colour/i }));
    expect(screen.getByText(/1 unsaved change/i)).toBeInTheDocument();
    const text = screen.getAllByRole('textbox').find((el) => /^#[0-9a-f]{6}$/i.test((el as HTMLInputElement).value));
    expect(text).toBeDefined();
  });
});

describe('MonitorEditor — Remote protocol after the RTSP removal', () => {
  const remote = (protocol: string) =>
    ({ ...monitor, type: 'Remote', protocol, method: protocol === 'rtsp' ? 'rtpRtsp' : 'simple' }) as unknown as Monitor;

  it('offers only HTTP to an http monitor', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={remote('http')} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    const protocol = screen.getByRole('combobox', { name: /^protocol$/i }) as HTMLSelectElement;
    expect(Array.from(protocol.options).map((o) => o.value)).toEqual(['http']);
    expect(screen.queryByText(/RTSP support has been removed/)).not.toBeInTheDocument();
  });

  it('keeps rtsp, marked removed, with the warning, on a monitor stored as rtsp', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={remote('rtsp')} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    const protocol = screen.getByRole('combobox', { name: /^protocol$/i }) as HTMLSelectElement;
    expect(protocol.value).toBe('rtsp');
    expect(Array.from(protocol.options).map((o) => o.textContent)).toEqual(['HTTP', 'RTSP (removed)']);
    expect(screen.getByText(/RTSP support has been removed/)).toBeInTheDocument();
    // Switching to http keeps the old option until the save lands.
    await user.selectOptions(protocol, 'http');
    expect(Array.from(protocol.options).map((o) => o.value)).toEqual(['http', 'rtsp']);
  });
});

describe('MonitorEditor — create mode (Add / Clone)', () => {
  it('posts the whole draft over the seed, then attaches the chosen groups', async () => {
    const { newMonitorSeed } = await import('./newMonitor');
    let body: Record<string, unknown> | null = null;
    const attached: unknown[] = [];
    server.use(
      http.post('/api/v3/monitors', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...body, id: 70 });
      }),
      http.post('/api/v3/groups-monitors', async ({ request }) => {
        attached.push(await request.json());
        return HttpResponse.json({ id: 1 });
      }),
    );
    const onCreated = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <MonitorEditor seed={newMonitorSeed([{ id: 69, name: 'X' } as Monitor])} onClose={onClose} onCreated={onCreated} />,
    );
    expect(screen.getByRole('dialog', { name: 'Add monitor' })).toBeInTheDocument();
    // No Watch / Zones / Delete for a monitor that does not exist yet.
    expect(screen.queryByRole('button', { name: /^delete$/i })).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Monitor-70')).toBeInTheDocument();
    await user.click(await screen.findByRole('checkbox', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: /^buffers$/i }));
    expect(screen.getByRole('spinbutton', { name: /^max image buffer/i })).toHaveValue(121);
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    await user.type(screen.getByRole('textbox', { name: 'Source path' }), 'rtsp://10.0.0.70/live');

    await user.click(screen.getByRole('button', { name: /^create monitor$/i }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 70 })));
    expect(body).toMatchObject({ name: 'Monitor-70', max_image_buffer_count: 121, deleted: false });
    // Untyped secrets fall back to the seed's blanks rather than null.
    expect(body!.pass).toBe('');
    expect(attached).toEqual([{ group_id: 2, monitor_id: 70 }]);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('MonitorEditor — event commands need System edit', () => {
  const withCommands = { ...monitor, event_start_command: '/usr/bin/notify start' } as unknown as Monitor;

  it('renders them read-only with the reason for a user without System edit', async () => {
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'op', perms: { monitors: 'Edit', system: 'View' } } });
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={withCommands} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^recording$/i }));
    const start = screen.getByRole('textbox', { name: /event start command/i }) as HTMLInputElement;
    expect(start.readOnly).toBe(true);
    expect(start).toHaveAttribute('title', 'Requires System edit permission');
    expect(start.value).toBe('/usr/bin/notify start');
    expect((screen.getByRole('textbox', { name: /event end command/i }) as HTMLInputElement).readOnly).toBe(true);
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin' } });
  });

  it('stays editable for a System editor', async () => {
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin', perms: { monitors: 'Edit', system: 'Edit' } } });
    const captured = patchSpy();
    const user = userEvent.setup();
    renderWithProviders(<MonitorEditor monitor={withCommands} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^recording$/i }));
    const end = screen.getByRole('textbox', { name: /event end command/i }) as HTMLInputElement;
    expect(end.readOnly).toBe(false);
    await user.type(end, '/bin/true');
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ event_end_command: '/bin/true' }));
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin' } });
  });
});

describe('MonitorEditor — ONVIF event tags and the Go2RTC back channel', () => {
  it('saves Tag events from ONVIF from the ONVIF tab', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, onvif_event_tags: 0 }} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^onvif$/i }));
    const row = screen.getByText('Tag events from ONVIF').closest('div')!;
    await user.click(within(row).getByRole('switch'));
    await user.click(screen.getByRole('button', { name: /^save 1$/i }));
    await waitFor(() => expect(captured()).toEqual({ onvif_event_tags: 1 }));
  });

  it('offers Disable Go2RTC audio backchannel only with Go2RTC on, and saves it', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(
      <MonitorEditor monitor={{ ...monitor, go2rtc_enabled: 0, go2rtc_disable_back_channel: 0 }} onClose={() => {}} />,
    );
    await user.click(screen.getByRole('button', { name: /^viewing$/i }));
    expect(screen.queryByText('Disable Go2RTC audio backchannel')).not.toBeInTheDocument();
    await user.click(within(screen.getByText('Go2RTC').closest('div')!).getByRole('switch'));
    const row = screen.getByText('Disable Go2RTC audio backchannel').closest('div')!;
    await user.click(within(row).getByRole('switch'));
    await user.click(screen.getByRole('button', { name: /^save 2$/i }));
    await waitFor(() => expect(captured()).toEqual({ go2rtc_enabled: 1, go2rtc_disable_back_channel: 1 }));
  });
});

describe('MonitorEditor — frame-rate caution, V4L2 lists and Return location', () => {
  it('Max FPS and Alarm max FPS warn once set, except on a Local or File source (monitor.js)', async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(
      <MonitorEditor monitor={{ ...monitor, type: 'Ffmpeg', max_fps: null, alarm_max_fps: null } as Monitor} onClose={() => {}} />,
    );
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    expect(screen.queryByText(/^CAUTION/)).not.toBeInTheDocument();
    for (const label of ['Max FPS', 'Alarm max FPS']) {
      const row = screen.getByText(label).closest<HTMLElement>('div.col-span-2')!;
      await user.type(within(row).getByRole('spinbutton'), '5');
      expect(within(row).getByText(/^CAUTION/)).toBeInTheDocument();
    }
    unmount();
    renderWithProviders(<MonitorEditor monitor={{ ...monitor, type: 'File', path: '/srv/a.mp4', max_fps: 5 } as unknown as Monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    expect(screen.queryByText(/^CAUTION/)).not.toBeInTheDocument();
  });

  it('a Local source picks its channel, format and palette from lists', async () => {
    const user = userEvent.setup();
    const captured = patchSpy();
    renderWithProviders(
      <MonitorEditor monitor={{ ...monitor, type: 'Local', device: '/dev/video0', channel: 0, format: 0, palette: 0 } as unknown as Monitor} onClose={() => {}} />,
    );
    await user.click(screen.getByRole('button', { name: /^source$/i }));
    const pick = async (label: string, option: string) => {
      const row = screen.getByText(label).closest<HTMLElement>('div.col-span-2')!;
      await user.selectOptions(within(row).getByRole('combobox'), option);
    };
    await pick('Device channel', '3');
    await pick('Device format', 'PAL');
    await pick('Capture palette', '*YUYV');
    await user.click(screen.getByRole('button', { name: /^save 3$/i }));
    await waitFor(() => expect(captured()).toEqual({ channel: 3, format: 255, palette: 0x56595559 }));
  });

  it('Return location offers Home and the control’s presets, with saved labels', async () => {
    const user = userEvent.setup();
    server.use(http.get('/api/v3/controls', () => HttpResponse.json(page([
      { id: 5, name: 'Pelco-D', type: 'Local', protocol: 'PelcoD', num_presets: 4, has_home_preset: 1 },
    ]))));
    renderWithProviders(
      <MonitorEditor monitor={{ ...monitor, controllable: 1, control_id: 5, return_location: -1 } as unknown as Monitor} onClose={() => {}} />,
    );
    await user.click(screen.getByRole('button', { name: /^control$/i }));
    const row = screen.getByText('Return location').closest<HTMLElement>('div.col-span-2')!;
    await waitFor(() => expect(within(row).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'None (no return)', 'Home preset', 'Preset 1', 'Preset 2', 'Preset 3: Gate', 'Preset 4',
    ]));
  });
});
