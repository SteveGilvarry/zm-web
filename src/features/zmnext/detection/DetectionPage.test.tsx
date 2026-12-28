/** The Detection page through its route, in both skins. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute, type RenderRouteOptions } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeEvent, makeMonitor, makeZone } from '@/test/fixtures';
import type { SkinId } from '@/skins/types';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/hooks/useRefreshingSnapshot', () => ({ useRefreshingSnapshot: () => null }));
const live = vi.hoisted(() => ({ boxes: { detection: [] as object[], motion: [] as object[], refused: false }, asked: [] as boolean[] }));
vi.mock('../useLiveDetections', () => ({
  useLiveDetections: (_id: number, enabled: boolean) => { live.asked.push(enabled); return live.boxes; },
}));
setupMockServer();

const SKINS: SkinId[] = ['modern', 'classic'];
const DEFAULTS = { model_path: 'yolo26n.onnx', conf_threshold: 0.35, roi_motion: true, max_fps: 0 };
const SCHEMA = {
  type: 'object',
  properties: {
    model_path: { type: 'string', title: 'Model', 'x-choices': 'models' },
    conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1 },
    roi_motion: { type: 'boolean', title: 'Only look when something moves' },
    motion_events: { type: 'boolean', title: 'Record movement too', default: false },
    max_fps: { type: 'number', minimum: 0, 'x-unit': 'fps' },
    motion: { type: 'object', title: 'Motion sensitivity', properties: { min_cells: { type: 'integer', title: 'Changed cells needed', minimum: 0, default: 0, 'x-auto': 0 } } },
    class_filter: { type: 'array', items: { type: 'integer' }, title: 'Objects to look for', 'x-choices': 'classes' },
    hw: { type: 'string', title: 'Hardware', enum: ['auto', 'cpu'], default: 'auto', 'x-advanced': true },
    input_size: { type: 'integer', title: 'Model input size', exclusiveMinimum: 0, default: 640 },
    stream_filter: { type: 'array', maxItems: 1, items: { type: 'integer', minimum: 0 }, default: [], title: 'Stream' },
    codec: { type: 'string', title: 'Video codec' },
    gpu_id: { type: 'integer', title: 'GPU', 'x-server': true },
  },
};
const RUNNING = { state: 'running', failure_reason: null, restart_count: 0 };

let stored: { settings: Record<string, unknown>; in_use: boolean; applies?: string[] };
/** False for a zm-api or zm-next without plugin schemas. */
let described: boolean;
/** Every question about zm-next, and every write. */
let calls: unknown[];
let zones: ReturnType<typeof makeZone>[];
let status: { supervised: boolean; worker: object | null; live: object | null } | null;
let events: ReturnType<typeof makeEvent>[];

const answer = () => ({ ...stored, defaults: DEFAULTS, effective: { ...DEFAULTS, ...stored.settings } });
const list = (items: unknown[]) => HttpResponse.json({ items, total: items.length, per_page: 100, current_page: 1, last_page: 1 });

beforeEach(() => {
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  live.boxes = { detection: [], motion: [], refused: false };
  live.asked = [];
  stored = { settings: {}, in_use: true };
  described = true;
  calls = [];
  zones = [];
  status = { supervised: true, worker: RUNNING, live: { state: 'running', streams: { 0: { state: 'streaming' } }, degraded: {} } };
  events = [];
  const gone = () => HttpResponse.json({ error: 'no' }, { status: 404 });
  server.use(
    http.get('/api/v3/zmnext/plugins', () => {
      calls.push('plugins');
      return described ? HttpResponse.json({ plugins: [{ kind: 'decode_detect', schema: SCHEMA }] }) : gone();
    }),
    http.get('/api/v3/zmnext/models', () => HttpResponse.json({ models: [
      { name: 'yolo26n.onnx', class_names: ['person', 'bicycle', 'car'] }, { name: 'plates.onnx', class_names: ['plate'], input_size: 320 },
    ] })),
    http.get('/api/v3/monitors/:id/pipeline', () => {
      calls.push('pipeline');
      return HttpResponse.json({
        monitor_id: 1, version: 1, stored: !stored.in_use,
        graph: { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: { model_path: '/m/yolo26n.onnx', hw: 'auto', input_size: 640, conf_threshold: 0.35 } }] },
      });
    }),
    http.get('/api/v3/monitors/:id/zmnext', () => {
      calls.push('status');
      return status ? HttpResponse.json({ monitor_id: 1, ...status }) : HttpResponse.json({}, { status: 500 });
    }),
    http.get('/api/v3/monitors/:id/events', gone),
    http.get('/api/v3/monitors/:id/zones', () => list(zones)),
    http.get('/api/v3/events', () => list(events)),
    http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json(answer())),
    http.put('/api/v3/monitors/:id/detection', async ({ request }) => {
      const settings = await request.json() as Record<string, unknown>;
      calls.push(settings);
      if (settings.max_fps === 99) {
        return HttpResponse.json({ error_message: 'zm-next refused it', details: [['max_fps', 'faster than the camera']] }, { status: 400 });
      }
      stored.settings = settings;
      return HttpResponse.json(answer());
    }),
    http.delete('/api/v3/monitors/:id/detection', () => {
      calls.push('clear');
      stored.settings = {};
      return HttpResponse.json(answer());
    }),
  );
});

const writes = () => calls.filter((c) => typeof c === 'object' || c === 'clear');
function open(fields: object = {}, options: RenderRouteOptions = {}) {
  db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next', capturing: 'Always', analysing: 'Always', recording: 'OnMotion', ...fields });
  return renderRoute('/monitors/1/detection', options);
}
const part = async (name: string) => within(await screen.findByRole('region', { name }, { timeout: 5_000 }));
const looksFor = () => part('Looks for');
const working = () => screen.findByTestId('detection-working', {}, { timeout: 5_000 });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));
const more = async () => userEvent.click(await (await looksFor()).findByText('More settings'));

describe.each(SKINS)('the Detection page, %s', (skin) => {
  it.each([
    ['an older zm-api', { capture_engine: undefined }],
    ['a monitor on zmc', { capture_engine: 'zmc', zmnext_available: true }],
  ])('points %s to its zones and asks zm-next nothing', async (_name, fields) => {
    open(fields, { skin });
    expect(await screen.findByText(/This monitor runs on zmc/, {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zones' })).toHaveAttribute('href', '/monitors/1/zones');
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(calls).toEqual([]);
    expect(live.asked).not.toContain(true);
  });

  it('asks what to look for first, and keeps the rest behind More settings', async () => {
    open({}, { skin });
    const form = await looksFor();
    expect(await form.findByLabelText('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.35)');
    expect(form.getByRole('combobox', { name: 'Objects to look for' })).toBeVisible();
    expect(form.getByLabelText('Model')).not.toBeVisible();
    await more();
    expect(form.getByLabelText('Model')).toBeVisible();
    expect(form.getByLabelText('Model')).toHaveDisplayValue('Default (yolo26n.onnx)');
    expect(form.getByLabelText('Only look when something moves')).toHaveDisplayValue('Default (On)');
    expect(form.getByLabelText('Changed cells needed')).toHaveAttribute('placeholder', 'Default (Automatic)');
    // No title: the key in words, with its unit.
    expect(form.getByLabelText('Max fps (fps)')).toHaveValue(null);
    for (const gone of ['GPU', 'Video codec']) expect(form.queryByLabelText(gone)).not.toBeInTheDocument();
  });

  it('saves only what is set', async () => {
    stored.settings = { conf_threshold: 0.6 };
    open({}, { skin });
    const form = await looksFor();
    expect(await form.findByLabelText('Minimum confidence')).toHaveValue(0.6);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Objects to look for' }), 'car');
    await save();
    expect(await screen.findByText('Detection settings saved.')).toBeInTheDocument();
    expect(writes()).toEqual([{ conf_threshold: 0.6, class_filter: [2] }]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  });

  it('is read only without Monitors edit', async () => {
    zones = [makeZone({ id: 7, monitor_id: 1, name: 'Driveway', type: 'Active' })];
    open({}, { skin, perms: { monitors: 'View' } });
    expect(await (await looksFor()).findByLabelText('Minimum confidence')).toBeDisabled();
    expect(await (await part('Looks in')).findByText('Driveway')).toBeInTheDocument();
    for (const name of ['Driveway', 'Add zone', 'Change when it records']) expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('leads to the stages where this server can show them', async () => {
    open({}, { skin });
    expect(await screen.findByRole('link', { name: 'Advanced: the stages' }, { timeout: 5_000 })).toHaveAttribute('href', '/monitors/1/pipeline');
    expect(screen.queryByRole('button', { name: 'Back to default' })).not.toBeInTheDocument();
  });

  it('leaves a stored pipeline alone', async () => {
    stored.in_use = false;
    open({}, { skin });
    expect(await (await looksFor()).findByText(/This monitor runs its own stages/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Minimum confidence')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows what runs where the settings cannot be changed', async () => {
    described = false;
    open({}, { skin });
    expect(await (await looksFor()).findByText('yolo26n.onnx')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Advanced: the stages' })).not.toBeInTheDocument();
  });
});

describe('a monitor with stages of its own', () => {
  beforeEach(() => { stored.in_use = false; });

  it('goes back to the default, after asking', async () => {
    server.use(http.delete('/api/v3/monitors/:id/pipeline', () => {
      calls.push('clear');
      stored.in_use = true;
      return HttpResponse.json(null);
    }));
    open();
    await userEvent.click(await (await looksFor()).findByRole('button', { name: 'Back to default' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Back to default' }));
    expect(writes()).toEqual([]);
    await userEvent.click(dialog.getByRole('button', { name: 'Back to default' }));
    expect(await (await looksFor()).findByLabelText('Minimum confidence')).toBeInTheDocument();
    expect(writes()).toEqual(['clear']);
  });

  it('keeps its stages when going back is refused', async () => {
    server.use(http.delete('/api/v3/monitors/:id/pipeline', () => HttpResponse.json({ error_message: 'not now' }, { status: 409 })));
    open();
    await userEvent.click(await (await looksFor()).findByRole('button', { name: 'Back to default' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Back to default' }));
    expect(await screen.findByText('not now')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to default' })).toBeEnabled();
  });

  it('does not offer it without Monitors edit', async () => {
    open({}, { perms: { monitors: 'View' } });
    expect(await (await looksFor()).findByText(/This monitor runs its own stages/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to default' })).not.toBeInTheDocument();
  });

  it('never says a privacy zone is blacked out', async () => {
    zones = [makeZone({ id: 1, monitor_id: 1, name: 'Drive', type: 'Active' }), makeZone({ id: 4, monitor_id: 1, name: 'Neighbour', type: 'Privacy' })];
    open();
    const where = await part('Looks in');
    expect(await where.findByText(/^Not blacked out/)).toHaveTextContent('Neighbour');
    expect(where.getByText('Drive')).toBeInTheDocument();
    expect(where.queryByText('Blacked out:')).not.toBeInTheDocument();
  });
});

describe('what it looks for', () => {
  it('goes back to the defaults', async () => {
    stored.settings = { conf_threshold: 0.6 };
    open();
    const form = await looksFor();
    await userEvent.click(await form.findByRole('button', { name: 'Use the default for Minimum confidence' }));
    expect(form.getByLabelText('Minimum confidence')).toHaveValue(null);
    await save();
    await waitFor(() => expect(writes()).toEqual(['clear']));
  });

  it('puts everything back on Reset', async () => {
    stored.settings = { conf_threshold: 0.6 };
    open();
    const box = await (await looksFor()).findByLabelText('Minimum confidence');
    await userEvent.clear(box);
    await userEvent.type(box, '0.9');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(box).toHaveValue(0.6);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('checks before it asks', async () => {
    open();
    await userEvent.type(await (await looksFor()).findByLabelText('Minimum confidence'), '2');
    await save();
    expect(await (await looksFor()).findByRole('alert')).toHaveTextContent('Must be 1 or less.');
    expect(writes()).toEqual([]);
  });

  it('opens More settings on a refusal in there, and keeps what was typed', async () => {
    open();
    const form = await looksFor();
    await more();
    await userEvent.type(form.getByLabelText('Max fps (fps)'), '99');
    await more();
    expect(form.getByLabelText('Max fps (fps)')).not.toBeVisible();
    await save();
    expect(await form.findByRole('alert')).toHaveTextContent('faster than the camera');
    expect(form.getByLabelText('Max fps (fps)')).toBeVisible();
    expect(form.getByLabelText('Max fps (fps)')).toHaveValue(99);
    expect(screen.getAllByText('zm-next refused it').length).toBeGreaterThan(0);
  });

  it('takes the picture size a model is built for', async () => {
    stored.settings = { input_size: 960 };
    open();
    const form = await looksFor();
    await more();
    expect(form.getByLabelText('Model input size')).toHaveValue(960);
    await userEvent.selectOptions(form.getByLabelText('Model'), 'plates.onnx');
    expect(form.getByLabelText('Model input size')).toHaveValue(null);
    expect(form.getByLabelText('Model input size')).toHaveAttribute('placeholder', 'Default (320)');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ model_path: 'plates.onnx' }]));
  });

  it('opens More settings on a refusal inside a list', async () => {
    server.use(http.put('/api/v3/monitors/:id/detection', () =>
      HttpResponse.json({ error_message: 'no', details: [['stream_filter[0]', 'no such stream']] }, { status: 400 })));
    open();
    const form = await looksFor();
    await userEvent.type(await form.findByLabelText('Minimum confidence'), '0.5');
    await save();
    expect(await form.findByText('no such stream')).toBeVisible();
  });

  it('builds the next save on the last one, even when it cannot be read again', async () => {
    open();
    const form = await looksFor();
    await userEvent.type(await form.findByLabelText('Minimum confidence'), '0.6');
    server.use(http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json({}, { status: 500 })));
    await save();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
    expect(form.getByLabelText('Minimum confidence')).toHaveValue(0.6);
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Objects to look for' }), 'car');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ conf_threshold: 0.6 }, { conf_threshold: 0.6, class_filter: [2] }]));
  });

  it('says so when the settings cannot be read, and tries again', async () => {
    server.use(http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json({}, { status: 403 }), { once: true }));
    open();
    const form = await looksFor();
    expect(await form.findByText(/Could not read the detection settings/)).toBeInTheDocument();
    expect(form.queryByText(/zm-api's configuration/)).not.toBeInTheDocument();
    await userEvent.click(form.getByRole('button', { name: 'Retry' }));
    expect(await form.findByLabelText('Minimum confidence')).toBeInTheDocument();
  });

  it('chooses a stream by name', async () => {
    open();
    const form = await looksFor();
    await more();
    expect(form.getByLabelText('Stream')).toHaveDisplayValue('Default');
    await userEvent.selectOptions(form.getByLabelText('Stream'), 'Secondary stream');
    await save();
    await waitFor(() => expect(writes()).toEqual([{ stream_filter: [1] }]));
  });

  it('leaves out what the detector of a monitor with privacy zones ignores, and keeps it', async () => {
    stored = { settings: { max_fps: 5 }, in_use: true, applies: ['model_path', 'conf_threshold'] };
    open();
    const form = await looksFor();
    await userEvent.type(await form.findByLabelText('Minimum confidence'), '0.5');
    await more();
    expect(form.getByLabelText('Model')).toBeVisible();
    for (const gone of ['Max fps (fps)', 'Stream', 'Changed cells needed']) expect(form.queryByLabelText(gone)).not.toBeInTheDocument();
    await save();
    await waitFor(() => expect(writes()).toEqual([{ max_fps: 5, conf_threshold: 0.5 }]));
  });

  it('asks before leaving with changes', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { router } = open();
    await userEvent.type(await (await looksFor()).findByLabelText('Minimum confidence'), '0.5');
    // Not awaited: a blocked navigation never settles.
    await act(async () => { void router.navigate({ to: '/monitors' }); });
    await waitFor(() => expect(ask).toHaveBeenCalledWith('Leave without saving the detection settings?'));
    expect(router.state.location.pathname).toBe('/monitors/1/detection');
    expect(screen.getByLabelText('Minimum confidence')).toHaveValue(0.5);
    ask.mockReturnValue(true);
    await act(async () => { void router.navigate({ to: '/monitors' }); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors'));
  });
});

describe('leaving', () => {
  const go = (router: ReturnType<typeof open>['router'], to: string) => act(async () => { void router.navigate({ to }); });
  const change = async () => userEvent.type(await (await looksFor()).findByLabelText('Minimum confidence'), '0.5');

  it('does not ask once the changes are saved', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    ask.mockClear();
    const { router } = open();
    await change();
    await save();
    await screen.findByText('Detection settings saved.');
    await go(router, '/monitors');
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors'));
    expect(ask).not.toHaveBeenCalled();
  });

  it('does not ask someone who is signed out', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    ask.mockClear();
    const { router } = open();
    await change();
    act(() => useAuthStore.setState({ isAuthenticated: false }));
    await go(router, '/login');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(ask).not.toHaveBeenCalled();
  });

  it('takes no changes along to another monitor', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { router } = open();
    db.monitors[1] = makeMonitor({ id: 2, name: 'Back Door', capture_engine: 'zm-next', capturing: 'Always', analysing: 'Always' });
    await change();
    await go(router, '/monitors/2/detection');
    await screen.findByRole('link', { name: /Back Door/ });
    expect(await (await looksFor()).findByLabelText('Minimum confidence')).toHaveValue(null);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('where it looks', () => {
  it('says the whole picture without zones, and offers to add one', async () => {
    open();
    const where = await part('Looks in');
    expect(await where.findByText('The whole picture')).toBeInTheDocument();
    expect(where.getByRole('link', { name: 'Add zone' })).toHaveAttribute('href', '/monitors/1/zones?zid=new');
  });

  it('names each zone by what it does', async () => {
    zones = [
      makeZone({ id: 1, monitor_id: 1, name: 'Drive', type: 'Active' }),
      makeZone({ id: 2, monitor_id: 1, name: 'Tree', type: 'Inactive' }),
      makeZone({ id: 3, monitor_id: 1, name: 'Lamp', type: 'Preclusive' }),
    ];
    open();
    const where = await part('Looks in');
    expect(await where.findByRole('link', { name: 'Drive' })).toHaveAttribute('href', '/monitors/1/zones?zid=1');
    expect(where.queryByText('The whole picture')).not.toBeInTheDocument();
    expect(where.getByText('Ignores:').parentElement).toHaveTextContent('Ignores: Tree');
    expect(where.getByText('Movement here cancels the alarm:').parentElement).toHaveTextContent('Lamp');
  });

  it('says the other zones are not used beside a privacy zone', async () => {
    zones = [
      makeZone({ id: 1, monitor_id: 1, name: 'Drive', type: 'Active' }),
      makeZone({ id: 4, monitor_id: 1, name: 'Neighbour', type: 'Privacy' }),
    ];
    open();
    const where = await part('Looks in');
    expect(await where.findByText('The whole picture')).toBeInTheDocument();
    expect(where.getByText('Blacked out:').parentElement).toHaveTextContent('Neighbour');
    expect(where.getByText('Not used while part of the picture is blacked out:').parentElement).toHaveTextContent('Drive');
  });

  it('says so when the zones cannot be read', async () => {
    server.use(http.get('/api/v3/monitors/:id/zones', () => HttpResponse.json({}, { status: 500 })));
    open();
    expect(await (await part('Looks in')).findByText('Could not read the zones.')).toBeInTheDocument();
  });
});

describe('when it records', () => {
  it.each([
    ['Always', {}, 'All the time'],
    ['None', {}, 'Never. Nothing it finds is kept.'],
    ['OnMotion', {}, 'When it finds something'],
    ['OnMotion', { motion_events: true }, 'When it finds something, or anything moves'],
    ['OnMotion', { motion_events: true, roi_motion: false }, 'When it finds something'],
  ])('%s with %o', async (recording, settings, text) => {
    stored.settings = settings;
    open({ recording });
    await (await looksFor()).findByLabelText('Minimum confidence');
    const records = await part('Records');
    expect(records.getByText(text)).toBeInTheDocument();
    expect(records.getByRole('link', { name: 'Change when it records' })).toHaveAttribute('href', '/monitors/1?edit=true&tab=recording');
  });
});

it.each([
  [{ recording: 'Always', capturing: 'None' }, 'Nothing while Capturing is None.'],
  [{ recording: 'OnMotion', analysing: 'None' }, 'Nothing while Analysing is None.'],
])('records nothing that is off: %o', async (fields, text) => {
  open(fields);
  expect(await (await part('Records')).findByText(text)).toBeInTheDocument();
});

describe('whether it works', () => {
  it('names what is in view, and links the last event', async () => {
    live.boxes = { detection: [{ label: 'person', confidence: 0.6 }, { label: 'person', confidence: 0.91 }, { label: 'car' }], motion: [], refused: false };
    events = [makeEvent({ id: 42, monitor_id: 1, start_date_time: new Date(Date.now() - 2 * 3_600_000 - 60_000).toISOString() })];
    open();
    await waitFor(async () => expect(await working()).toHaveTextContent('Working. Sees: person 91%, car'));
    expect(await screen.findByRole('link', { name: '2 hours ago' })).toHaveAttribute('href', '/events/42');
  });

  it.each<[string, object, () => void, string]>([
    ['nothing in view', {}, () => {}, 'Working. Nothing in view.'],
    ['only movement', {}, () => { live.boxes.motion = [{}]; }, 'Working. Sees: movement'],
    ['capturing off', { capturing: 'None' }, () => {}, 'Off, because Capturing is None. Change'],
    ['analysing off', { analysing: 'None' }, () => {}, 'Off, because Analysing is None. Change'],
    ['nobody watching', { capturing: 'Ondemand' }, () => { status!.worker = { ...RUNNING, state: 'stopped' }; }, 'Not running. It starts when someone watches.'],
    ['a dead worker', {}, () => { status!.worker = { ...RUNNING, state: 'stopped', failure_reason: 'out of memory' }; }, 'Not working: out of memory Open watch page'],
    ['a server zm-api does not run', {}, () => { status!.supervised = false; }, 'Not working: zm-api does not control capture on this server.'],
    ['a camera that refuses it', {}, () => { status!.live = { state: 'running', streams: { 0: { state: 'auth_failed', error: '401' } } }; }, 'Not working: Sign-in refused. 401'],
    ['a camera it cannot reach', {}, () => { status!.live = { state: 'running', streams: { 0: { state: 'connection_failed' } } }; }, 'Not working: Cannot connect'],
    ['a part missing', {}, () => { status!.live = { state: 'running', degraded: { 'zm-infer': 'detections_dropped' } }; }, 'Detections are being dropped (zm-infer)'],
    ['a step skipped', {}, () => { status!.live = { state: 'running', degraded: { faces: 'stage_skipped' } }; }, 'A step is being skipped (faces)'],
    ['a worker that starts', {}, () => { status!.worker = { ...RUNNING, state: 'starting' }; }, 'Starting'],
    ['no status', {}, () => { status = null; }, 'Could not read the worker status.'],
  ])('says so with %s', async (_name, fields, arrange, text) => {
    arrange();
    open(fields);
    await waitFor(async () => expect(await working()).toHaveTextContent(text));
  });

  it('claims nothing about what is in view when it may not see the boxes', async () => {
    live.boxes.refused = true;
    open();
    await waitFor(async () => expect((await working()).textContent).toBe('Working.'));
  });

  it('asks for no boxes while nothing is detected', async () => {
    open({ analysing: 'None' });
    await working();
    expect(live.asked).not.toContain(true);
  });
});
