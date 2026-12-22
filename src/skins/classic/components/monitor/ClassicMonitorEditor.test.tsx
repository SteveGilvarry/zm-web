import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { chosenChips } from '@/test/chosen';
import { useAuthStore } from '@/stores/auth';
import type { Monitor } from '@/types';

const page = <T,>(items: T[]) => ({ items, total: items.length, per_page: 500, current_page: 1, last_page: 1 });

const AXIS = {
  id: 4, model_id: null, name: 'Axis IP, mpjpeg', type: 'Remote', device: null, channel: null, format: null,
  protocol: 'http', method: 'simple', host: 'NULL', port: '80', path: '/axis-cgi/mjpg/video.cgi', sub_path: null,
  width: 640, height: 480, palette: null, max_fps: null, controllable: 0, control_id: null, control_device: null,
  control_address: null, default_rate: 100, default_scale: '100',
};

const server = setupServer(
  http.get('/api/v3/controls', () => HttpResponse.json(page([]))),
  http.get('/api/v3/storage', () => HttpResponse.json(page([{ id: 1, name: 'Default', path: '/var/cache/zoneminder/events', type: 'local', enabled: 1 }]))),
  http.get('/api/v3/servers', () => HttpResponse.json(page([]))),
  http.get('/api/v3/manufacturers', () => HttpResponse.json(page([]))),
  http.get('/api/v3/models', () => HttpResponse.json(page([]))),
  http.get('/api/v3/control_presets', () => HttpResponse.json(page([]))),
  http.get('/api/v3/monitors', () => HttpResponse.json(page([{ id: 2, name: 'Driveway East' }]))),
  http.get('/api/v3/groups', () => HttpResponse.json(page([{ id: 1, name: 'Front Yard', parent_id: null }]))),
  http.get('/api/v3/groups-monitors', () => HttpResponse.json(page([]))),
  http.get('/api/v3/users', () => HttpResponse.json(page([{ id: 1, username: 'admin' }]))),
  http.get('/api/v3/monitor_presets', () => HttpResponse.json(page([AXIS, { ...AXIS, id: 9, name: 'Amcrest, rtsp' }]))),
);
beforeAll(() => {
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: { iat: 0, exp: 0, user: 'admin' }, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'bypass' });
});
afterEach(() => server.resetHandlers());
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  Link: ({ children, to, search, ...rest }: { children: React.ReactNode; to?: string; search?: Record<string, unknown> } & Record<string, unknown>) => (
    <a href={search ? `${to}?${new URLSearchParams(search as Record<string, string>)}` : to} {...rest}>{children}</a>
  ),
}));

const { ClassicMonitorEditor } = await import('./ClassicMonitorEditor');

const monitor = {
  id: 2, name: 'Driveway East', type: 'Ffmpeg', device_class: 'Camera', path: 'rtsp://10.0.0.2/main',
  method: 'rtpRtsp', width: 1920, height: 1080, colours: 4, capturing: 'Always', analysing: 'Always',
  recording: 'Always', video_writer: 2, image_buffer_count: 3, pre_event_count: 5, max_image_buffer_count: 0,
  section_length: 600, section_length_warn: 0, event_close_mode: 'system', janus_enabled: 0, deleted: false,
  storage_id: 1, output_codec: 0, encoder: 'auto',
} as unknown as Monitor;

const capturePatch = () => {
  let body: Record<string, unknown> | null = null;
  server.use(http.patch('/api/v3/monitors/2', async ({ request }) => {
    body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({ ...monitor, ...body });
  }));
  return () => body;
};

const tab = (name: string) => within(screen.getByRole('navigation', { name: 'Monitor tabs' })).getByRole('button', { name });

describe('ClassicMonitorEditor', () => {
  it('renders the legacy page: title, header buttons, rows and footer', async () => {
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Monitor - 2 - Driveway East' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    // The ONVIF tab, and the header's ONVIF probe button (legacy titles it ONVIF too).
    expect(screen.getAllByRole('button', { name: 'ONVIF' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Presets' })).toBeInTheDocument();
    expect(screen.getByText('Source Type')).toBeInTheDocument();
    expect(screen.getByText('None available')).toBeInTheDocument();
    // monitor.php's chosen Groups box: no data-placeholder, no clear-all.
    expect(screen.getByRole('combobox', { name: 'Groups' })).toHaveAttribute('placeholder', 'Select Some Options');
    expect(screen.queryByRole('button', { name: 'Clear groups' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save and close' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('picks groups in the chosen Groups box', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('combobox', { name: 'Groups' }));
    await user.click(await within(screen.getByRole('listbox', { name: 'Groups' })).findByRole('option', { name: 'Front Yard' }));
    expect(chosenChips('Groups')).toEqual(['Front Yard']);
    await user.click(screen.getByRole('button', { name: 'Remove Front Yard' }));
    expect(chosenChips('Groups')).toEqual([]);
  });

  it('Manufacturer is a Chosen select led by Unknown, with legacy\'s enter-new box', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/v3/manufacturers', () => HttpResponse.json(page([{ id: 7, name: 'hikvision' }, { id: 3, name: 'Axis' }]))),
    );
    let created: unknown = null;
    server.use(http.post('/api/v3/manufacturers', async ({ request }) => {
      created = await request.json();
      return HttpResponse.json({ id: 9, name: 'Reolink' }, { status: 201 });
    }));
    const getPatch = capturePatch();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    const box = screen.getByRole('combobox', { name: 'Manufacturer' });
    expect(box.tagName).toBe('BUTTON');
    expect(box).toHaveTextContent('Unknown');
    await user.click(box);
    // monitor.php:592: Unknown first, then by lower(Name).
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Manufacturer' })).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Unknown', 'Axis', 'hikvision']));
    await user.keyboard('{Escape}');

    // No manufacturer: the enter-new box shows beside the select.
    const entry = screen.getByPlaceholderText('enter new manufacturer name');
    await user.type(entry, 'Reolink{Enter}');
    await waitFor(() => expect(created).toEqual({ name: 'Reolink' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getPatch()).toMatchObject({ manufacturer_id: 9 }));
  });

  it('picking a manufacturer hides the enter-new box; Model has its own, led by Unknown', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/v3/manufacturers', () => HttpResponse.json(page([{ id: 3, name: 'Axis' }]))),
      http.get('/api/v3/models', () => HttpResponse.json(page([{ id: 5, name: 'P1375', manufacturer_id: 3 }]))),
    );
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('combobox', { name: 'Manufacturer' }));
    await user.click(await within(screen.getByRole('listbox', { name: 'Manufacturer' })).findByRole('option', { name: 'Axis' }));
    expect(screen.getByRole('combobox', { name: 'Manufacturer' })).toHaveTextContent('Axis');
    expect(screen.queryByPlaceholderText('enter new manufacturer name')).toBeNull();

    const model = screen.getByRole('combobox', { name: 'Model' });
    expect(model).toHaveTextContent('Unknown');
    expect(screen.getByPlaceholderText('enter new model name')).toBeInTheDocument();
    await user.click(model);
    await user.click(await within(screen.getByRole('listbox', { name: 'Model' })).findByRole('option', { name: 'P1375' }));
    expect(screen.queryByPlaceholderText('enter new model name')).toBeNull();
  });

  it('Save creates a typed manufacturer and model first, the model under the new manufacturer (actions/monitor.php)', async () => {
    const user = userEvent.setup();
    const posts: Array<[string, unknown]> = [];
    server.use(
      http.post('/api/v3/manufacturers', async ({ request }) => {
        posts.push(['manufacturer', await request.json()]);
        return HttpResponse.json({ id: 9, name: 'zz-r2-manufacturer' }, { status: 201 });
      }),
      http.post('/api/v3/models', async ({ request }) => {
        posts.push(['model', await request.json()]);
        return HttpResponse.json({ id: 21, name: 'zz-r2-model', manufacturer_id: 9 }, { status: 201 });
      }),
    );
    const getPatch = capturePatch();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.type(screen.getByPlaceholderText('enter new manufacturer name'), ' zz-r2-manufacturer ');
    await user.type(screen.getByPlaceholderText('enter new model name'), 'zz-r2-model');
    // Nothing is written while typing.
    expect(posts).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getPatch()).toEqual({ manufacturer_id: 9, model_id: 21 }));
    expect(posts).toEqual([
      ['manufacturer', { name: 'zz-r2-manufacturer' }],
      ['model', { name: 'zz-r2-model', manufacturer_id: 9 }],
    ]);
    // The saved names are now the chosen rows; the boxes are gone.
    expect(screen.queryByPlaceholderText('enter new manufacturer name')).toBeNull();
  });

  it('Save reuses a manufacturer that already has the typed name, as legacy find_one does', async () => {
    const user = userEvent.setup();
    let posted = false;
    server.use(
      http.get('/api/v3/manufacturers', () => HttpResponse.json(page([{ id: 3, name: 'Axis' }]))),
      http.post('/api/v3/manufacturers', () => { posted = true; return HttpResponse.json({ id: 99, name: 'Axis' }); }),
    );
    const getPatch = capturePatch();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.type(screen.getByPlaceholderText('enter new manufacturer name'), 'Axis');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getPatch()).toEqual({ manufacturer_id: 3 }));
    expect(posted).toBe(false);
  });

  it('a failed create stops the save and shows the error', async () => {
    const user = userEvent.setup();
    let patched = false;
    server.use(
      http.post('/api/v3/manufacturers', () => HttpResponse.json({ error: 'Name is too long' }, { status: 422 })),
      http.patch('/api/v3/monitors/2', () => { patched = true; return HttpResponse.json(monitor); }),
    );
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.type(screen.getByPlaceholderText('enter new manufacturer name'), 'zz-r2-manufacturer');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findAllByText(/Name is too long/)).length).toBeGreaterThan(0);
    expect(patched).toBe(false);
    // The typed name stays for another try.
    expect(screen.getByPlaceholderText('enter new manufacturer name')).toHaveValue('zz-r2-manufacturer');
  });

  it('ONVIF: Tag Events From ONVIF is a checkbox after the event listener, and Save sends it', async () => {
    const user = userEvent.setup();
    const getPatch = capturePatch();
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, onvif_event_tags: 0 } as Monitor} onClose={() => {}} />);
    await user.click(tab('ONVIF'));
    await user.click(screen.getByRole('checkbox', { name: 'Tag Events From ONVIF' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getPatch()).toEqual({ onvif_event_tags: 1 }));
  });

  it('Viewing: Disable Go2RTC audio backchannel shows once Go2RTC Live Stream is ticked, and Save sends it', async () => {
    const user = userEvent.setup();
    const getPatch = capturePatch();
    renderWithProviders(
      <ClassicMonitorEditor monitor={{ ...monitor, go2rtc_enabled: 0, go2rtc_disable_back_channel: 0 } as Monitor} onClose={() => {}} />,
    );
    await user.click(tab('Viewing'));
    expect(screen.queryByRole('checkbox', { name: 'Disable Go2RTC audio backchannel' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Go2RTC Live Stream' }));
    await user.click(screen.getByRole('checkbox', { name: 'Disable Go2RTC audio backchannel' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getPatch()).toEqual({ go2rtc_enabled: 1, go2rtc_disable_back_channel: 1 }));
  });

  it('Viewing: the back channel box is greyed out and clear unless Device Class is Camera (monitor.js manageGo2RTCDisableBackChannel)', async () => {
    const user = userEvent.setup();
    const getPatch = capturePatch();
    renderWithProviders(
      <ClassicMonitorEditor monitor={{ ...monitor, device_class: 'Speaker', go2rtc_enabled: 1, go2rtc_disable_back_channel: 1 } as Monitor} onClose={() => {}} />,
    );
    await user.click(tab('Viewing'));
    const box = screen.getByRole('checkbox', { name: 'Disable Go2RTC audio backchannel' });
    expect(box).toBeDisabled();
    expect(box).not.toBeChecked();
    // Legacy changeDeviceClass: picking Camera enables the box and ticks it.
    await user.click(tab('General'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Device Class' }), 'Camera');
    await user.click(tab('Viewing'));
    expect(screen.getByRole('checkbox', { name: 'Disable Go2RTC audio backchannel' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Disable Go2RTC audio backchannel' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getPatch()).toEqual({ device_class: 'Camera' }));
  });

  it('Viewing: a monitor that is not a camera saves the back channel as 0, as legacy posts the disabled box as unchecked', async () => {
    const user = userEvent.setup();
    const getPatch = capturePatch();
    renderWithProviders(
      <ClassicMonitorEditor monitor={{ ...monitor, device_class: 'Speaker', go2rtc_enabled: 1, go2rtc_disable_back_channel: 1 } as Monitor} onClose={() => {}} />,
    );
    await user.click(tab('Viewing'));
    await user.click(screen.getByRole('checkbox', { name: 'RTSP2Web Live Stream' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(getPatch()).toEqual({ rtsp2_web_enabled: 1, go2rtc_disable_back_channel: 0 }));
  });

  it('Analysis: Motion Detection None hides the analysis rows, and Save sends only Motion Detection', async () => {
    const user = userEvent.setup();
    const getPatch = capturePatch();
    renderWithProviders(
      <ClassicMonitorEditor monitor={{ ...monitor, audio_detection: 1, audio_threshold: 40, analysis_fps_limit: 5 } as Monitor} onClose={() => {}} />,
    );
    await user.click(tab('Analysis'));
    expect(screen.getByRole('combobox', { name: 'Analysis Image' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'Audio Threshold' })).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Motion Detection' }), 'None');
    expect(screen.queryByRole('combobox', { name: 'Analysis Image' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Analysis FPS' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Reference Image Blend %ge' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Audio Detection' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Audio Threshold' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    // Legacy hides the rows but still posts them, so their stored values stay.
    await waitFor(() => expect(getPatch()).toEqual({ analysing: 'None' }));
  });

  it('Analysis: Audio Threshold and Audio Alarm Score appear once Audio Detection is ticked', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, audio_detection: 0 } as Monitor} onClose={() => {}} />);
    await user.click(tab('Analysis'));
    expect(screen.queryByRole('spinbutton', { name: 'Audio Threshold' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Audio Alarm Score' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Audio Detection' }));
    expect(screen.getByRole('spinbutton', { name: 'Audio Threshold' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'Audio Alarm Score' })).toBeInTheDocument();
  });

  it('Viewing: Show is only the audioMotion notice, with no select (monitor.php:1432)', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, what_display: 'Video' } as Monitor} onClose={() => {}} />);
    await user.click(tab('Viewing'));
    expect(screen.getByText('Show')).toBeInTheDocument();
    expect(screen.getByText(/Requires installation of the file/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Show' })).toBeNull();
  });

  it('Viewing: Use RTSP Restream shows with RTSP Server and a streaming service on', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ClassicMonitorEditor monitor={{ ...monitor, rtsp_server: 0, go2rtc_enabled: 0, rtsp2_web_enabled: 0 } as Monitor} onClose={() => {}} />,
    );
    await user.click(tab('Viewing'));
    expect(screen.queryByRole('checkbox', { name: 'Use RTSP Restream' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'RTSP Server' }));
    expect(screen.queryByRole('checkbox', { name: 'Use RTSP Restream' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'RTSP2Web Live Stream' }));
    expect(screen.getByRole('checkbox', { name: 'Use RTSP Restream' })).toBeInTheDocument();
  });

  it('the header links to this monitor\'s events (calendar button, monitor.php:490)', () => {
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute('href', '/events?monitor_id=2');
  });

  it('the events button is blue and stands alone between the title and the right-hand buttons, as legacy\'s #eventsBtn', () => {
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    const events = screen.getByRole('link', { name: 'Events' });
    const heading = screen.getByRole('heading', { level: 1 });
    const onvif = screen.getByRole('button', { name: 'Presets' });
    // Legacy `btn-normal`: the same blue as Refresh and the right-hand group,
    // not the grey of a disabled Back.
    expect(events.className).toContain('bg-[#337ab7]');
    expect(events.className).not.toContain('bg-[#8a9299]');
    // Its own slot: not inside the right-hand group, after the title, before ONVIF.
    expect(onvif.parentElement?.contains(events)).toBe(false);
    expect(heading.compareDocumentPosition(events) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(events.compareDocumentPosition(onvif) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no events link on a new monitor or for a user without Events view', () => {
    const { unmount } = renderWithProviders(
      <ClassicMonitorEditor seed={{ values: { name: 'Monitor-9' } as never }} onClose={() => {}} />,
    );
    expect(screen.queryByRole('link', { name: 'Events' })).toBeNull();
    unmount();
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'op', perms: { monitors: 'Edit', events: 'None' } } });
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    expect(screen.queryByRole('link', { name: 'Events' })).toBeNull();
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin' } });
  });

  it('Control: Edit beside Control Type opens that control profile; greyed out with none chosen', async () => {
    const user = userEvent.setup();
    server.use(http.get('/api/v3/controls', () => HttpResponse.json(page([{ id: 5, name: 'ONVIF', type: 'Ffmpeg', protocol: 'onvif' }]))));
    const { unmount } = renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, control_id: 5 } as Monitor} onClose={() => {}} />);
    await user.click(tab('Control'));
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/settings/ptz-controls?id=5');
    expect(screen.getByRole('link', { name: 'List' })).toHaveAttribute('href', '/settings/ptz-controls');
    unmount();
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, control_id: null } as Monitor} onClose={() => {}} />);
    await user.click(tab('Control'));
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
  });

  it('Control: Edit and List need Control edit, as in monitor.php', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'op', perms: { monitors: 'Edit', control: 'View' } } });
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, control_id: 5 } as Monitor} onClose={() => {}} />);
    await user.click(tab('Control'));
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'List' })).toBeNull();
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin' } });
  });

  it('indents child groups in the Groups box, as monitor.php:661 does', async () => {
    const user = userEvent.setup();
    server.use(http.get('/api/v3/groups', () => HttpResponse.json(page([
      { id: 1, name: 'Outdoor', parent_id: null },
      { id: 2, name: 'Gate', parent_id: 1 },
      { id: 3, name: 'Indoor', parent_id: null },
    ]))));
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('combobox', { name: 'Groups' }));
    await waitFor(() => expect(within(screen.getByRole('listbox', { name: 'Groups' })).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Outdoor', '\u00a0\u00a0\u00a0Gate', 'Indoor']));
    await user.click(screen.getByRole('option', { name: 'Gate' }));
    // The chip drops the indent.
    expect(chosenChips('Groups')).toEqual(['Gate']);
  });

  it('opens on the ?tab= tab and reports tab changes', async () => {
    const onTabChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} initialTab="buffers" onTabChange={onTabChange} />);
    expect(tab('Buffers')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('estimated-ram')).toHaveTextContent('Min: 63.28MB Max: Unlimited');
    await user.click(tab('Misc'));
    expect(onTabChange).toHaveBeenCalledWith('misc');
  });

  it('Misc: section length in seconds with Warn if exceeded beside it; Event Close Mode as radios', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(tab('Misc'));
    const row = screen.getByText('Section length').closest('li')!;
    expect(within(row).getByText('seconds')).toBeInTheDocument();
    await user.click(within(row).getByRole('checkbox', { name: 'Warn if exceeded' }));
    const close = screen.getByRole('radiogroup', { name: 'Event Close Mode' });
    expect(within(close).getAllByRole('radio').map((r) => r.parentElement!.textContent)).toEqual(['System', 'Time', 'Duration', 'Idle', 'Alarm']);
    await user.click(within(close).getByRole('radio', { name: 'Idle' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toEqual({ section_length_warn: 1, event_close_mode: 'idle' }));
  });

  it('Max FPS shows the legacy caution once it has a value', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(tab('Source'));
    expect(screen.queryByText('CAUTION: See the help text')).not.toBeInTheDocument();
    await user.type(screen.getByRole('spinbutton', { name: 'Maximum FPS' }), '5');
    expect(screen.getByText('CAUTION: See the help text')).toBeInTheDocument();
    // (?) reveals the option help.
    await user.click(screen.getByRole('button', { name: 'Help for Maximum FPS' }));
    expect(screen.getByText(/set the frame rate in the camera instead/)).toBeInTheDocument();
  });

  it('Encode reveals Output Codec and Encoder, and the encoder list follows the codec', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(tab('Recording'));
    expect(screen.queryByRole('combobox', { name: 'Encoder' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Video Writer' }), '1');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Output Codec' }), '27');
    const encoder = screen.getByRole('combobox', { name: 'Encoder' }) as HTMLSelectElement;
    const option = (v: string) => Array.from(encoder.options).find((o) => o.value === v)!;
    expect(option('libx264').disabled).toBe(false);
    expect(option('hevc_vaapi').disabled).toBe(true);
    expect(option('auto').disabled).toBe(false);
  });

  it('Zones with unsaved edits asks first: Do not save leaves, Save saves then leaves', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    navigate.mockClear();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(tab('Zones'));
    // Nothing changed: straight to the zones page.
    expect(navigate).toHaveBeenCalledWith({ to: '/monitors/$monitorId/zones', params: { monitorId: '2' } });
    navigate.mockClear();

    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'porch');
    await user.click(tab('Zones'));
    const confirm = screen.getByRole('dialog', { name: 'Action Confirmation' });
    expect(within(confirm).getByText(/You are leaving the page/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toEqual({ notes: 'porch' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: '/monitors/$monitorId/zones', params: { monitorId: '2' } }));
  });

  it('a deleted monitor offers Undelete, which PATCHes deleted: false', async () => {
    const user = userEvent.setup();
    let body: Record<string, unknown> | null = null;
    server.use(http.patch('/api/v3/monitors/2', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...monitor, deleted: false });
    }));
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, deleted: true } as Monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('checkbox', { name: 'Monitor is Deleted, Undelete?' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(body).toEqual({ deleted: false }));
  });

  it('Presets in the header fills the Source of this monitor', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Presets' }));
    // A page in the editor's place, as `?view=monitorpreset` is.
    expect(screen.getByRole('heading', { name: 'Monitor Preset' })).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('monitor-editor')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await screen.findByRole('option', { name: 'Axis IP, mpjpeg' });
    // Sorted by name, whatever order the API gives (monitorpreset.php).
    expect(within(screen.getByRole('combobox', { name: 'Preset' })).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Choose Preset', 'Amcrest, rtsp', 'Axis IP, mpjpeg']);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Preset' }), '4');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(tab('Source'));
    expect(screen.getByDisplayValue('/axis-cgi/mjpg/video.cgi')).toBeInTheDocument();
    expect(screen.getByText('Host Name')).toBeInTheDocument();
  });

  it('greys Back when the page says there is nowhere to go (legacy: no referrer)', () => {
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} backDisabled />);
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  });

  it('Back goes back; Cancel leaves for wherever the page sends it (the console)', async () => {
    const onBack = vi.fn();
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={onClose} onBack={onBack} />);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the Options textarea grows with its entries, as monitor.php sizes it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, options: 'a=1,b=2,c=3' } as Monitor} onClose={() => {}} />);
    await user.click(tab('Source'));
    expect(screen.getByRole('textbox', { name: 'Options' })).toHaveAttribute('rows', '3');
  });

  it('a Web Site monitor gets General and Source only', () => {
    renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, type: 'WebSite' } as Monitor} onClose={() => {}} />);
    const rail = within(screen.getByRole('navigation', { name: 'Monitor tabs' }));
    expect(rail.getAllByRole('button').map((b) => b.textContent)).toEqual(['General', 'Source']);
  });

  it('hides the Control tab from a user without Control view', () => {
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'op', perms: { monitors: 'Edit', control: 'None' } } });
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    const rail = within(screen.getByRole('navigation', { name: 'Monitor tabs' }));
    expect(rail.queryByRole('button', { name: 'Control' })).not.toBeInTheDocument();
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'admin' } });
  });

  it('shows Please Wait while saving and hides the buttons', async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    server.use(http.patch('/api/v3/monitors/2', () => new Promise((resolve) => {
      release = () => resolve(HttpResponse.json(monitor));
    })));
    renderWithProviders(<ClassicMonitorEditor monitor={monitor} onClose={() => {}} />);
    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Monitor data is saved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save and close' })).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole('button', { name: 'Save and close' })).toBeInTheDocument();
  });

  it('a new monitor: titled by its name, Zones disabled, Save disabled, Save and close creates it', async () => {
    const { newMonitorSeed } = await import('@/features/monitors/editor/newMonitor');
    let body: Record<string, unknown> | null = null;
    server.use(http.post('/api/v3/monitors', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...body, id: 3 });
    }));
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor seed={newMonitorSeed([{ id: 2, name: 'Driveway East' } as Monitor])} onClose={onClose} />);
    expect(screen.getByRole('heading', { name: 'Monitor - Monitor-3' })).toBeInTheDocument();
    expect(tab('Zones')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    // Legacy validateForm: an Ffmpeg monitor needs a Source Path.
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Save and close' }));
    expect(alert).toHaveBeenCalledWith('Source -> Path must be set to a valid value');
    alert.mockRestore();
    expect(await screen.findByText('Source -> Path must be set to a valid value')).toBeInTheDocument();
    expect(tab('Source')).toHaveAttribute('aria-current', 'page');
    await user.type(screen.getByRole('textbox', { name: 'Source Path' }), 'rtsp://10.0.0.3/live');
    await user.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(body).toMatchObject({ name: 'Monitor-3', path: 'rtsp://10.0.0.3/live', pre_event_count: 5, max_image_buffer_count: 121 }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('a new monitor: Save and close finds a typed model under no manufacturer and posts its id', async () => {
    const { newMonitorSeed } = await import('@/features/monitors/editor/newMonitor');
    let body: Record<string, unknown> | null = null;
    let createdModel = false;
    server.use(
      // Unfiltered, the list has every model; only the one under no manufacturer counts.
      http.get('/api/v3/models', () => HttpResponse.json(page([
        { id: 5, name: 'P1375', manufacturer_id: 3 },
        { id: 6, name: 'p1375', manufacturer_id: null },
      ]))),
      http.post('/api/v3/models', () => { createdModel = true; return HttpResponse.json({ id: 99, name: 'P1375' }); }),
      http.post('/api/v3/monitors', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...body, id: 3 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<ClassicMonitorEditor seed={newMonitorSeed([])} onClose={() => {}} />);
    await user.type(screen.getByPlaceholderText('enter new model name'), 'P1375');
    await user.click(tab('Source'));
    await user.type(screen.getByRole('textbox', { name: 'Source Path' }), 'rtsp://10.0.0.3/live');
    await user.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(body).toMatchObject({ model_id: 6 }));
    expect(createdModel).toBe(false);
  });
});
