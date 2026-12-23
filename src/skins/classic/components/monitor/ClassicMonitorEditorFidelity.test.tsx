/**
 * What monitor.php 1.39.59 shows and says that the shared field catalogue
 * does not settle on its own: alignment, alerts, Option Help, the aspect lock
 * row, the MonitorLink builder, names-only lists, swatches and the ONVIF probe.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { pickChosenSingle } from '@/test/chosen';
import { useAuthStore } from '@/stores/auth';
import type { Monitor } from '@/types';

const page = <T,>(items: T[]) => ({ items, total: items.length, per_page: 500, current_page: 1, last_page: 1 });

const server = setupServer(
  http.get('/api/v3/controls', () => HttpResponse.json(page([
    { id: 5, name: 'Pelco-D', type: 'Local', protocol: 'PelcoD', num_presets: 3, has_home_preset: 1 },
    { id: 6, name: 'Axis API v2', type: 'Remote', protocol: 'AxisV2', num_presets: 0, has_home_preset: 0 },
  ]))),
  http.get('/api/v3/storage', () => HttpResponse.json(page([
    { id: 2, name: 'NAS', path: '/mnt/nas', type: 'local', enabled: 1 },
    { id: 1, name: 'Default', path: '/var/cache/zoneminder/events', type: 'local', enabled: 1 },
    { id: 3, name: 'Old disk', path: '/mnt/old', type: 'local', enabled: 0 },
  ]))),
  http.get('/api/v3/servers', () => HttpResponse.json(page([]))),
  http.get('/api/v3/manufacturers', () => HttpResponse.json(page([]))),
  http.get('/api/v3/models', () => HttpResponse.json(page([]))),
  http.get('/api/v3/monitors', () => HttpResponse.json(page([
    { id: 2, name: 'Driveway East' }, { id: 3, name: 'Gate' }, { id: 4, name: 'Porch' },
  ]))),
  http.get('/api/v3/groups', () => HttpResponse.json(page([]))),
  http.get('/api/v3/groups-monitors', () => HttpResponse.json(page([]))),
  http.get('/api/v3/users', () => HttpResponse.json(page([]))),
  http.get('/api/v3/encoder-templates', () => HttpResponse.json([])),
);
const alerted = vi.fn();
beforeAll(() => {
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: { iat: 0, exp: 0, user: 'admin' }, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'bypass' });
});
beforeEach(() => { alerted.mockClear(); vi.spyOn(window, 'alert').mockImplementation(alerted); });
afterEach(() => { server.resetHandlers(); vi.restoreAllMocks(); });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) => <a href={to}>{children}</a>,
}));

const { ClassicMonitorEditor } = await import('./ClassicMonitorEditor');

const monitor = {
  id: 2, name: 'Driveway East', type: 'Ffmpeg', device_class: 'Camera', path: 'rtsp://10.0.0.2/main',
  width: 1920, height: 1080, capturing: 'Always', analysing: 'Always', recording: 'Always', video_writer: 2,
  image_buffer_count: 3, pre_event_count: 5, max_image_buffer_count: 0, section_length: 600, event_close_mode: 'system',
  deleted: false, storage_id: 1, encoder: 'auto', importance: 'Normal', web_colour: 'red', signal_check_colour: '#0000be',
  protocol: null, output_container: null, linked_monitors: null, control_id: 5, return_location: -1,
} as unknown as Monitor;

const capturePatch = () => {
  let body: Record<string, unknown> | null = null;
  server.use(http.patch('/api/v3/monitors/2', async ({ request }) => {
    body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({ ...monitor, ...body });
  }));
  return () => body;
};
const open = (over: Record<string, unknown> = {}) =>
  renderWithProviders(<ClassicMonitorEditor monitor={{ ...monitor, ...over } as Monitor} onClose={() => {}} />);
const tab = (name: string) => within(screen.getByRole('navigation', { name: 'Monitor tabs' })).getByRole('button', { name });
const options = (name: string) =>
  within(screen.getByRole('combobox', { name })).getAllByRole('option').map((o) => o.textContent);

describe('layout', () => {
  it('right-aligns the labels and the button bar', () => {
    open();
    expect(screen.getByText('Source Type').className).toContain('text-end');
    expect(screen.getByRole('button', { name: 'Save and close' }).parentElement!.className).toContain('justify-end');
  });

  it('gives Preserve Aspect Ratio a row of its own, and the lock still works', async () => {
    const user = userEvent.setup();
    open();
    await user.click(tab('Source'));
    const lock = screen.getByRole('checkbox', { name: 'Preserve Aspect Ratio' });
    expect(lock.closest('li')).not.toBe(screen.getByText('Capture Resolution (pixels)').closest('li'));
    await user.click(lock);
    fireEvent.change(screen.getByDisplayValue('1920'), { target: { value: '1280' } });
    expect(screen.getByDisplayValue('720')).toBeInTheDocument();
  });
});

describe('alerts (monitor.js validateForm)', () => {
  it('alerts a bad name on its own, marks the field and sends nothing', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    open({ path: '' });
    await user.type(screen.getByRole('textbox', { name: 'Name' }), '#');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(alerted).toHaveBeenCalledTimes(1);
    expect(alerted.mock.calls[0][0]).toMatch(/^The monitor name contains invalid characters, such as: "#"/);
    expect(alerted.mock.calls[0][0]).not.toContain('\n');
    expect(screen.getByRole('alert')).toHaveTextContent(/invalid characters/);
    expect(patched()).toBeNull();
  });

  it('alerts every other problem at once, one a line', async () => {
    const user = userEvent.setup();
    open({ path: '10.0.0.2/main', image_buffer_count: 1 });
    await user.click(screen.getByRole('button', { name: 'Save and close' }));
    const lines = String(alerted.mock.calls[0][0]).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines).toContain('Source -> Path must start with a protocol such as rtsp://, or be an absolute file path.');
  });
});

describe('Option Help', () => {
  it('opens a dialog headed by the option key, with the help and Close', async () => {
    const user = userEvent.setup();
    open();
    await user.click(tab('Misc'));
    await user.click(screen.getByRole('button', { name: 'Help for Event Close Mode' }));
    const dialog = screen.getByRole('dialog', { name: 'Option Help' });
    expect(within(dialog).getByRole('heading', { name: 'EVENT_CLOSE_MODE' })).toBeInTheDocument();
    expect(within(dialog).getByText(/even multiple of the section length/)).toBeInTheDocument();
    // Modal's own corner button is also called Close.
    await user.click(within(dialog).getByText('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Legacy hangs this one on the note, not the label.
    expect(screen.getByText('When continuous events are closed.')).toContainElement(screen.getByRole('button', { name: 'Help for Event Close Mode' }));

    await user.click(screen.getByRole('button', { name: 'Help for Importance' }));
    expect(screen.getByRole('heading', { name: 'OPTIONS_IMPORTANCE' })).toBeInTheDocument();
  });
});

describe('values the list does not show as "Not set"', () => {
  it('Output Container shows Auto for a stored null, and an unrelated save leaves it out', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    open();
    await user.click(tab('Recording'));
    expect(options('Output Container')).toEqual(['Auto', 'mp4', 'mkv', 'webm']);
    expect(screen.getByRole('combobox', { name: 'Output Container' })).toHaveValue('auto');
    await user.click(tab('General'));
    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toEqual({ notes: 'x' }));
  });

  it('Protocol is HTTP only; picking Remote stores it', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    open();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Source Type' }), 'Remote');
    await user.click(tab('Source'));
    expect(options('Protocol')).toEqual(['HTTP']);
    fireEvent.change(screen.getByRole('textbox', { name: 'Host Name' }), { target: { value: '10.0.0.2' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Port' }), { target: { value: '80' } });
    await user.click(tab('Recording'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Video Writer' }), '0');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toMatchObject({ type: 'Remote', protocol: 'http' }));
    // Recording's null was on show before and after, so it stays out of the body.
    expect(patched()).not.toHaveProperty('output_container');
  });

  it('a Remote monitor stored without a protocol keeps the null on an unrelated save', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    open({ type: 'Remote', host: '10.0.0.2', port: '80', video_writer: 0 });
    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toEqual({ notes: 'x' }));
  });
});

describe('lists and labels', () => {
  it('Storage Area lists enabled areas by name alone', async () => {
    const user = userEvent.setup();
    open();
    await user.click(tab('Recording'));
    await waitFor(() => expect(options('Storage Area')).toEqual(['Unspecified', 'Default', 'NAS']));
  });

  it('Control Type lists names alone, and Return Location follows the control', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    open();
    await user.click(tab('Control'));
    await waitFor(() => expect(options('Control Type')).toEqual(['None', 'Axis API v2', 'Pelco-D']));
    expect(options('Return Location')).toEqual(['None', 'Home', 'Preset 1', 'Preset 2', 'Preset 3']);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Return Location' }), 'Preset 2');
    // This control has no home and no presets: only the chosen slot stays.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Control Type' }), 'Axis API v2');
    expect(options('Return Location')).toEqual(['None', 'Preset 2']);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toEqual({ control_id: 6, return_location: 2 }));
  });

  it('Record Audio is a checkbox for Ffmpeg and a sentence for the rest', async () => {
    const user = userEvent.setup();
    const label = 'Whether to store the audio stream when saving an event.';
    const { unmount } = open();
    await user.click(tab('Recording'));
    expect(screen.getByRole('checkbox', { name: label })).toBeInTheDocument();
    unmount();
    open({ type: 'File', path: '/srv/a.mp4' });
    await user.click(tab('Recording'));
    expect(screen.queryByRole('checkbox', { name: label })).toBeNull();
    expect(screen.getByText('Audio recording only available with FFMPEG')).toBeInTheDocument();
  });

  it('the colours are a picker and a swatch, with no text box', async () => {
    const user = userEvent.setup();
    open();
    await user.click(tab('Misc'));
    for (const [name, colour] of [['Signal Check Colour', 'rgb(0, 0, 190)'], ['Web Colour', 'red']]) {
      expect(screen.getByLabelText(name)).toHaveAttribute('type', 'color');
      const row = screen.getByText(name).closest('li')!;
      expect(within(row).getByTestId('colour-swatch').style.backgroundColor).toBe(colour);
      expect(within(row).queryByRole('textbox')).toBeNull();
    }
  });
});

describe('Linked Monitors builder (MonitorLinkExpression.js)', () => {
  it('adds links, joins them and saves the expression', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    open();
    await user.click(tab('Analysis'));
    const box = screen.getByRole('textbox', { name: 'Linked Monitors' });
    // Never itself.
    await waitFor(() => expect(options('Add MonitorLink')).toEqual(['Add MonitorLink', 'Gate : All Zones', 'Porch : All Zones']));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add MonitorLink' }), '3');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add MonitorLink' }), '4');
    expect(box).toHaveValue('3|4');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Link part 2: operator' }), '&');
    expect(box).toHaveValue('3&4');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toEqual({ linked_monitors: '3&4' }));
  });

  it('draws a stored expression, its brackets and a zone link it cannot name', async () => {
    const user = userEvent.setup();
    open({ linked_monitors: '(3|4:7)&4' });
    await user.click(tab('Analysis'));
    expect(screen.getByRole('textbox', { name: 'Linked Monitors' })).toHaveValue('(3|4:7)&4');
    expect(screen.getByRole('combobox', { name: 'Link part 1: bracket' })).toHaveValue('(');
    expect(screen.getAllByRole('combobox', { name: /: monitor$/ }).map((s) => (s as HTMLSelectElement).value)).toEqual(['3', '4:7', '4']);
  });
});

describe('ONVIF probe (onvifprobe.php)', () => {
  const CAMERAS = [
    { endpoint_reference: 'b', xaddrs: ['http://192.168.1.20/onvif/device_service'], types: [], name: null, hardware: 'DS-2CD', location: null, monitor_id: 7 },
    { endpoint_reference: 'a', xaddrs: ['http://192.168.1.3/onvif/device_service'], types: [], name: null, hardware: null, location: null, monitor_id: null },
  ];
  const RESULT = {
    device_service: 'http://192.168.1.20/onvif/device_service', manufacturer: 'HIKVISION', model: 'DS-2CD', ptz_service: null,
    profiles: [{ token: 'P1', name: 'mainStream', encoding: 'H264', width: 3840, height: 2160, stream_uri: 'rtsp://192.168.1.20:554/101' }],
  };
  let probes = 0;
  let inspected: unknown = null;
  beforeEach(() => {
    probes = 0;
    inspected = null;
    server.use(
      http.post('/api/v3/discovery/probe', () => { probes += 1; return HttpResponse.json(CAMERAS); }),
      http.post('/api/v3/discovery/inspect', async ({ request }) => { inspected = await request.json(); return HttpResponse.json(RESULT); }),
    );
  });
  const openProbe = async (user: ReturnType<typeof userEvent.setup>) => {
    open();
    await user.click(screen.getAllByRole('button', { name: 'ONVIF' }).at(-1)!);
    expect(screen.getByRole('heading', { name: 'Monitor Probe' })).toBeInTheDocument();
  };

  it('scans as it opens, takes a detected camera and one profile, and keeps the name and the draft', async () => {
    const user = userEvent.setup();
    const patched = capturePatch();
    open();
    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'x');
    await user.click(screen.getAllByRole('button', { name: 'ONVIF' }).at(-1)!);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Detected Cameras' })).toHaveTextContent('Choose Detected Camera'));
    expect(probes).toBe(1);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(screen.getByRole('combobox', { name: 'Detected Cameras' }));
    // By address, 3 before 20.
    expect(within(screen.getByRole('listbox', { name: 'Detected Cameras' })).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Choose Detected Camera', 'Unknown ONVIF Camera @ 192.168.1.3', 'DS-2CD @ 192.168.1.20 (Already added)',
    ]);
    await user.click(screen.getByRole('option', { name: /DS-2CD/ }));
    await user.type(screen.getByRole('textbox', { name: 'Username' }), 'op');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('heading', { name: 'Stream Probe' })).toBeInTheDocument();
    expect(inspected).toEqual({ xaddr: 'http://192.168.1.20/onvif/device_service', username: 'op', password: 'pw' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await pickChosenSingle(user, 'Detected Profiles', 'mainStream : H264 (3840x2160)');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('heading', { name: 'Monitor - 2 - Driveway East' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toMatchObject({
      notes: 'x', path: 'rtsp://192.168.1.20:554/101', width: 3840, height: 2160, onvif_username: 'op',
      onvif_url: 'http://192.168.1.20/onvif/device_service',
    }));
    expect(patched()).not.toHaveProperty('name');
  });

  it('a typed address wins over the list and may be a bare IP; a bad one is refused', async () => {
    const user = userEvent.setup();
    await openProbe(user);
    const address = screen.getByRole('textbox', { name: 'Camera IP / URL' });
    await user.type(address, 'rtsp://192.168.1.9/');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an address');
    expect(inspected).toBeNull();
    await user.clear(address);
    await user.type(address, '192.168.1.9');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { name: 'Stream Probe' });
    expect(inspected).toMatchObject({ xaddr: 'http://192.168.1.9/onvif/device_service' });
    await user.click(screen.getByRole('button', { name: 'Prev' }));
    expect(screen.getByRole('heading', { name: 'Monitor Probe' })).toBeInTheDocument();
  });

  it('says when nothing answered, and Cancel goes back to the editor', async () => {
    const user = userEvent.setup();
    server.use(http.post('/api/v3/discovery/probe', () => HttpResponse.json([])));
    await openProbe(user);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Detected Cameras' })).toHaveTextContent('No Detected Cameras'));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Monitor - 2 - Driveway East' })).toBeInTheDocument();
  });
});
