/**
 * The monitor editor for a monitor on zm-next: what it leaves out, and that
 * leaving a setting out never writes it.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeMonitor } from '@/test/fixtures';

setupMockServer();

const DETECT_DEFAULTS = { model_path: 'yolo26n.onnx', conf_threshold: 0.35, roi_motion: true, max_fps: 0 };
const DETECT_SCHEMA = {
  type: 'object',
  properties: {
    model_path: { type: 'string', title: 'Model', 'x-choices': 'models' },
    conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1 },
    roi_motion: { type: 'boolean', title: 'Only look when something moves' },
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

let patches: Record<string, unknown>[];
let asked: number;
let pipeline: object;
/** What the detection settings are stored as; null for a zm-api without them. */
let detection: { settings: Record<string, unknown>; in_use: boolean; applies?: string[] } | null;
/** False for a zm-next too old to describe its plugins. */
let described: boolean;
let detectionCalls: unknown[];

beforeEach(() => {
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  patches = [];
  asked = 0;
  detection = null;
  described = true;
  detectionCalls = [];
  pipeline = {
    monitor_id: 1, version: 1, stored: false,
    graph: { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: { model_path: '/m/yolo26n.onnx', hw: 'auto', input_size: 640, conf_threshold: 0.35 } }] },
  };
  const gone = () => HttpResponse.json({ error: 'no' }, { status: 404 });
  server.use(
    http.patch('/api/v3/monitors/:id', async ({ request }) => {
      patches.push(await request.json() as Record<string, unknown>);
      return HttpResponse.json(db.monitors[0]);
    }),
    http.get('/api/v3/monitors/:id/pipeline', () => { asked += 1; return HttpResponse.json(pipeline); }),
    http.get('/api/v3/monitors/:id/zmnext', gone),
    http.get('/api/v3/zmnext/plugins', () => {
      detectionCalls.push('plugins');
      return detection ? HttpResponse.json({ plugins: described ? [{ kind: 'decode_detect', schema: DETECT_SCHEMA }] : [] }) : gone();
    }),
    http.get('/api/v3/zmnext/models', () => HttpResponse.json({ models: [
      { name: 'yolo26n.onnx', class_names: ['person', 'bicycle', 'car'] }, { name: 'plates.onnx', class_names: ['plate'], input_size: 320 },
    ] })),
    http.get('/api/v3/monitors/:id/detection', () => {
      detectionCalls.push('read');
      return HttpResponse.json({ ...detection, defaults: DETECT_DEFAULTS, effective: { ...DETECT_DEFAULTS, ...detection?.settings } });
    }),
    http.put('/api/v3/monitors/:id/detection', async ({ request }) => {
      const settings = await request.json() as Record<string, unknown>;
      detectionCalls.push(settings);
      if (settings.max_fps === 99) {
        return HttpResponse.json({ error_message: 'zm-next refused it', details: [['max_fps', 'faster than the camera']] }, { status: 400 });
      }
      detection!.settings = settings;
      return HttpResponse.json(detection);
    }),
    http.delete('/api/v3/monitors/:id/detection', () => {
      detectionCalls.push('clear');
      detection!.settings = {};
      return HttpResponse.json(detection);
    }),
    http.get('/api/v3/monitors/:id/events', gone),
  );
});

async function openEditor(fields: Parameters<typeof makeMonitor>[0]) {
  db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capturing: 'None', ...fields });
  renderRoute('/monitors/1?edit=true');
  return within(await screen.findByTestId('monitor-editor', {}, { timeout: 5_000 }));
}
const tabNames = (editor: ReturnType<typeof within>) =>
  within(editor.getByRole('navigation', { name: 'Edit sections' })).getAllByRole('button').map((b) => b.textContent);
const openTab = (editor: ReturnType<typeof within>, name: string) =>
  userEvent.click(within(editor.getByRole('navigation', { name: 'Edit sections' })).getByRole('button', { name }));

describe('MonitorEditor and zm-next', () => {
  it.each([
    ['an older zm-api', {}],
    ['a monitor on zmc', { capture_engine: 'zmc', zmnext_available: true }],
  ])('is unchanged for %s', async (_name, fields) => {
    const editor = await openEditor(fields);
    expect(tabNames(editor)).toEqual([
      'General', 'Source', 'Analysis', 'Recording', 'Buffers', 'Viewing', 'Timestamp', 'ONVIF', 'Control', 'Actions', 'MQTT', 'Misc',
    ]);
    expect(editor.queryByText(/This monitor runs on zm-next/)).not.toBeInTheDocument();
    await openTab(editor, 'Analysis');
    expect(editor.getByText('Ref image blend %')).toBeInTheDocument();
    expect(editor.queryByRole('region', { name: 'Object detection' })).not.toBeInTheDocument();
    expect(asked).toBe(0);
    expect(detectionCalls).toEqual([]);
  });

  it('leaves out what zm-next ignores and says so', async () => {
    const editor = await openEditor({ capture_engine: 'zm-next' });
    expect(tabNames(editor)).toEqual(['General', 'Source', 'Analysis', 'Recording', 'Viewing', 'ONVIF', 'Control', 'Actions', 'Misc']);
    expect(editor.getByText(/This monitor runs on zm-next/)).toBeInTheDocument();
    await openTab(editor, 'Source');
    expect(editor.getByText('Source path')).toBeInTheDocument();
    expect(editor.queryByText('Max FPS')).not.toBeInTheDocument();
  });

  it('shows what it detects with on a zm-api that takes no settings', async () => {
    const editor = await openEditor({ capture_engine: 'zm-next', analysing: 'Always' });
    await openTab(editor, 'Analysis');
    const detection = within(editor.getByRole('region', { name: 'Object detection' }));
    expect(await detection.findByText('yolo26n.onnx')).toBeInTheDocument();
    expect(detection.getByText('35%')).toBeInTheDocument();
    expect(detection.getByText('640 × 640')).toBeInTheDocument();
    expect(detection.getByText(/every zm-next monitor/)).toBeInTheDocument();
    expect(detection.queryByRole('textbox')).not.toBeInTheDocument();
    // One question, and no more after the 404.
    expect(detectionCalls).toEqual(['plugins']);
  });

  it('says so when nothing is detected', async () => {
    pipeline = { monitor_id: 1, stored: false, graph: { plugins: [] } };
    const editor = await openEditor({ capture_engine: 'zm-next', analysing: 'None' });
    await openTab(editor, 'Analysis');
    expect(await editor.findByText('Nothing is detected while Analysing is None.')).toBeInTheDocument();
  });

  it('saves only what was changed, past hidden values its checks would refuse', async () => {
    // Each of these stops a save on zmc.
    const editor = await openEditor({
      capture_engine: 'zm-next', section_length: 5, image_buffer_count: 1, save_jpe_gs: 0, video_writer: 0, recording: 'Always',
      device_class: 'Speaker', go2rtc_disable_back_channel: 0,
    });
    const name = editor.getByDisplayValue('Front Door');
    await userEvent.clear(name);
    await userEvent.type(name, 'Gate');
    // On zmc a change of Device class writes the Go2RTC back channel too.
    const deviceClass = editor.getAllByRole('combobox').find((el) => within(el).queryByRole('option', { name: 'Camera' }))!;
    await userEvent.selectOptions(deviceClass, 'Camera');
    await userEvent.click(editor.getByRole('button', { name: /^save \d/i }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(Object.keys(patches[0]).sort()).toEqual(['device_class', 'name']);
  });
});

describe('MonitorEditor — detection settings', () => {
  const region = (editor: ReturnType<typeof within>) => within(editor.getByRole('region', { name: 'Object detection' }));
  const save = (editor: ReturnType<typeof within>) => userEvent.click(editor.getByRole('button', { name: /^save \d/i }));
  async function openDetection(settings: Record<string, unknown> = {}, in_use = true) {
    detection = { settings, in_use };
    const editor = await openEditor({ capture_engine: 'zm-next', analysing: 'Always' });
    await openTab(editor, 'Analysis');
    return editor;
  }

  it('offers the settings zm-api takes, each showing its default', async () => {
    const editor = await openDetection();
    const form = region(editor);
    expect(await form.findByLabelText('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.35)');
    expect(form.getByLabelText('Model')).toHaveDisplayValue('Default (yolo26n.onnx)');
    expect(form.getByLabelText('Only look when something moves')).toHaveDisplayValue('Default (On)');
    expect(form.getByLabelText('Changed cells needed')).toHaveAttribute('placeholder', 'Default (Automatic)');
    // No title: the key in words, with its unit.
    expect(form.getByLabelText('Max fps (fps)')).toHaveValue(null);
    for (const gone of ['GPU', 'Video codec']) expect(form.queryByLabelText(gone)).not.toBeInTheDocument();
    expect(form.queryByRole('button', { name: /Use the default/ })).not.toBeInTheDocument();
  });

  it('saves only what is set, with the rest of the editor', async () => {
    const editor = await openDetection({ conf_threshold: 0.6 });
    const form = region(editor);
    expect(await form.findByLabelText('Minimum confidence')).toHaveValue(0.6);
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Objects to look for' }), 'car');
    await userEvent.type(form.getByLabelText('Changed cells needed'), '4');
    await userEvent.selectOptions(form.getByLabelText('Model'), 'yolo26n.onnx');
    await userEvent.selectOptions(form.getByLabelText('Only look when something moves'), 'Off');
    expect(editor.getByText('4 unsaved changes')).toBeInTheDocument();
    await save(editor);
    await waitFor(() => expect(editor.getByText('No pending changes')).toBeInTheDocument());
    expect(detectionCalls).toContainEqual({ conf_threshold: 0.6, class_filter: [2], motion: { min_cells: 4 }, roi_motion: false, model_path: 'yolo26n.onnx' });
    expect(patches).toEqual([]);
  });

  it('goes back to the defaults', async () => {
    const editor = await openDetection({ conf_threshold: 0.6 });
    await userEvent.click(await region(editor).findByRole('button', { name: 'Use the default for Minimum confidence' }));
    expect(region(editor).getByLabelText('Minimum confidence')).toHaveValue(null);
    await save(editor);
    await waitFor(() => expect(detectionCalls).toContain('clear'));
  });

  it('puts everything back on Reset', async () => {
    const editor = await openDetection({ conf_threshold: 0.6 });
    const box = await region(editor).findByLabelText('Minimum confidence');
    await userEvent.clear(box);
    await userEvent.type(box, '0.9');
    await userEvent.click(editor.getByRole('button', { name: 'Reset' }));
    expect(box).toHaveValue(0.6);
    expect(editor.getByText('No pending changes')).toBeInTheDocument();
  });

  it('checks before it asks', async () => {
    const editor = await openDetection();
    await userEvent.type(await region(editor).findByLabelText('Minimum confidence'), '2');
    await openTab(editor, 'General');
    await save(editor);
    expect(await region(editor).findByRole('alert')).toHaveTextContent('Must be 1 or less.');
    expect(detectionCalls).toEqual(['plugins', 'read']);
  });

  it('shows what zm-next refused beside its setting', async () => {
    const editor = await openDetection();
    await userEvent.type(await region(editor).findByLabelText('Max fps (fps)'), '99');
    await save(editor);
    expect(await region(editor).findByRole('alert')).toHaveTextContent('faster than the camera');
    expect(editor.getAllByText('zm-next refused it').length).toBeGreaterThan(0);
    expect(region(editor).getByLabelText('Max fps (fps)')).toHaveValue(99);
    // `max_fps` is a column of the monitor too, on the Source tab: the refusal is not about that one.
    const rail = within(editor.getByRole('navigation', { name: 'Edit sections' }));
    expect(rail.getAllByLabelText(/invalid field/)).toHaveLength(1);
  });

  it('takes the picture size a model is built for', async () => {
    const editor = await openDetection({ input_size: 960 });
    const form = region(editor);
    expect(await form.findByLabelText('Model input size')).toHaveValue(960);
    await userEvent.selectOptions(form.getByLabelText('Model'), 'plates.onnx');
    expect(form.getByLabelText('Model input size')).toHaveValue(null);
    expect(form.getByLabelText('Model input size')).toHaveAttribute('placeholder', 'Default (320)');
    await save(editor);
    await waitFor(() => expect(detectionCalls).toContainEqual({ model_path: 'plates.onnx' }));
  });

  it('chooses a stream by name', async () => {
    const editor = await openDetection();
    const stream = await region(editor).findByLabelText('Stream');
    expect(stream).toHaveDisplayValue('Default');
    await userEvent.selectOptions(stream, 'Secondary stream');
    await save(editor);
    await waitFor(() => expect(detectionCalls).toContainEqual({ stream_filter: [1] }));
  });

  it('leaves out what the detector of a monitor with privacy zones ignores, and keeps it', async () => {
    detection = { settings: { max_fps: 5 }, in_use: true, applies: ['model_path', 'conf_threshold'] };
    const editor = await openEditor({ capture_engine: 'zm-next', analysing: 'Always' });
    await openTab(editor, 'Analysis');
    await userEvent.type(await region(editor).findByLabelText('Minimum confidence'), '0.5');
    expect(region(editor).getByLabelText('Model')).toBeInTheDocument();
    for (const gone of ['Max fps (fps)', 'Stream', 'Changed cells needed']) expect(region(editor).queryByLabelText(gone)).not.toBeInTheDocument();
    await save(editor);
    await waitFor(() => expect(detectionCalls).toContainEqual({ max_fps: 5, conf_threshold: 0.5 }));
  });

  it('only shows what runs with a zm-next too old to describe its settings', async () => {
    described = false;
    const editor = await openDetection();
    expect(await region(editor).findByText('yolo26n.onnx')).toBeInTheDocument();
    expect(region(editor).queryByRole('link', { name: 'Edit the whole pipeline' })).not.toBeInTheDocument();
    expect(detectionCalls).toEqual(['plugins']);
  });

  it('leaves a stored pipeline alone', async () => {
    pipeline = { ...pipeline, stored: true };
    const editor = await openDetection({}, false);
    expect(await region(editor).findByText(/From the pipeline stored for this monitor/)).toBeInTheDocument();
    expect(region(editor).queryByLabelText('Minimum confidence')).not.toBeInTheDocument();
  });
});

describe('MonitorEditor — capture engine', () => {
  const rtsp = { path: 'rtsp://10.0.0.1/main' };
  const section = (editor: ReturnType<typeof within>) => within(editor.getByRole('region', { name: 'Capture engine' }));
  /** Answer the switch, and let the monitor say so from then on. */
  function serveSwitch(status = 200) {
    const calls: string[] = [];
    const answer = (engine: string) => ({ request }: { request: Request }) => {
      calls.push(request.method);
      if (status !== 200) return HttpResponse.json({ error_message: 'zm-next is not installed' }, { status });
      db.monitors[0] = { ...db.monitors[0], capture_engine: engine };
      return HttpResponse.json(pipeline);
    };
    server.use(
      http.post('/api/v3/monitors/:id/zmnext', answer('zm-next')),
      http.delete('/api/v3/monitors/:id/zmnext', answer('zmc')),
    );
    return calls;
  }

  it.each([
    ['an older zm-api', {}],
    ['no zm-next installed', { capture_engine: 'zmc', zmnext_available: false }],
    ["another server's monitor", { capture_engine: 'zmc' }],
  ])('offers no switch with %s', async (_name, fields) => {
    const editor = await openEditor({ ...rtsp, ...fields });
    expect(editor.getByText('Groups')).toBeInTheDocument();
    expect(editor.queryByRole('region', { name: 'Capture engine' })).not.toBeInTheDocument();
    expect(editor.queryByText(/zm-next/)).not.toBeInTheDocument();
  });

  it('asks, then switches, and shows the settings zm-next uses', async () => {
    const calls = serveSwitch();
    const editor = await openEditor({ ...rtsp, capture_engine: 'zmc', zmnext_available: true });
    expect(tabNames(editor)).toContain('Buffers');
    await userEvent.click(section(editor).getByRole('button', { name: 'Switch to zm-next' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Switch to zm-next' }));
    expect(calls).toEqual([]);
    await userEvent.click(dialog.getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(tabNames(editor)).not.toContain('Buffers'));
    expect(calls).toEqual(['POST']);
    expect(section(editor).getByRole('button', { name: 'Switch to zmc' })).toBeInTheDocument();
    expect(patches).toEqual([]);
  });

  it('does nothing on Cancel', async () => {
    const calls = serveSwitch();
    const editor = await openEditor({ ...rtsp, capture_engine: 'zmc', zmnext_available: true });
    await userEvent.click(section(editor).getByRole('button', { name: 'Switch to zm-next' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Switch to zm-next' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(calls).toEqual([]);
  });

  it('switches back where zm-next is no longer available', async () => {
    const calls = serveSwitch();
    const editor = await openEditor({ ...rtsp, capture_engine: 'zm-next', zmnext_available: false });
    await userEvent.click(section(editor).getByRole('button', { name: 'Switch to zmc' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Switch to zmc' })).getByRole('button', { name: 'Switch' }));
    await waitFor(() => expect(tabNames(editor)).toContain('Buffers'));
    expect(calls).toEqual(['DELETE']);
  });

  it('shows why the switch was refused, and stays on zmc', async () => {
    serveSwitch(503);
    const editor = await openEditor({ ...rtsp, capture_engine: 'zmc', zmnext_available: true });
    await userEvent.click(section(editor).getByRole('button', { name: 'Switch to zm-next' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Switch to zm-next' })).getByRole('button', { name: 'Switch' }));
    expect(await screen.findByText(/zm-next is not installed/)).toBeInTheDocument();
    expect(tabNames(editor)).toContain('Buffers');
  });

  it('is off without an RTSP path, and says so', async () => {
    const editor = await openEditor({ path: '/dev/video0', capture_engine: 'zmc', zmnext_available: true });
    expect(section(editor).getByRole('button', { name: 'Switch to zm-next' })).toBeDisabled();
    expect(section(editor).getByText(/starts with rtsp/)).toBeInTheDocument();
  });
});
