/**
 * The monitor editor for a monitor on zm-next: what it leaves out, and that
 * leaving a setting out never writes it.
 */
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeMonitor } from '@/test/fixtures';

setupMockServer();

const DETECT_DEFAULTS = { model_path: 'yolo26n.onnx', conf_threshold: 0.35 };
const DETECT_SCHEMA = {
  type: 'object',
  properties: {
    model_path: { type: 'string', title: 'Model', 'x-choices': 'models' },
    conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1 },
    class_filter: { type: 'array', items: { type: 'integer' }, title: 'Objects to look for', 'x-choices': 'classes' },
  },
};

let patches: Record<string, unknown>[];
let asked: number;
let pipeline: object;
/** The detection settings; null for a zm-api without them. */
let detection: { settings: Record<string, unknown>; in_use: boolean } | null;
let detectionCalls: unknown[];

beforeEach(() => {
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  patches = [];
  asked = 0;
  detection = null;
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
      return detection ? HttpResponse.json({ plugins: [{ kind: 'decode_detect', schema: DETECT_SCHEMA }] }) : gone();
    }),
    http.get('/api/v3/zmnext/models', () => HttpResponse.json({ models: [
      { name: 'yolo26n.onnx', class_names: ['person', 'bicycle', 'car'] },
    ] })),
    http.get('/api/v3/monitors/:id/detection', () => {
      detectionCalls.push('read');
      return HttpResponse.json({ ...detection, defaults: DETECT_DEFAULTS, effective: { ...DETECT_DEFAULTS, ...detection?.settings } });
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

describe('MonitorEditor — object detection', () => {
  const region = (editor: ReturnType<typeof within>) => within(editor.getByRole('region', { name: 'Object detection' }));
  async function openDetection(settings: Record<string, unknown> = {}, fields = {}) {
    detection = { settings, in_use: true };
    const editor = await openEditor({ capture_engine: 'zm-next', analysing: 'Always', ...fields });
    await openTab(editor, 'Analysis');
    return editor;
  }

  it('says what it looks for, and leaves changing it to the Detection page', async () => {
    const editor = await openDetection({ conf_threshold: 0.6, class_filter: [0, 2] });
    expect(await region(editor).findByText('Looks for person, car, at least 60% sure.')).toBeInTheDocument();
    expect(region(editor).queryByRole('textbox')).not.toBeInTheDocument();
    expect(region(editor).getByRole('link', { name: 'Open the Detection page' })).toHaveAttribute('href', '/monitors/1/detection');
  });

  it('says so when it looks for everything', async () => {
    const editor = await openDetection();
    expect(await region(editor).findByText('Looks for everything the model knows, at least 35% sure.')).toBeInTheDocument();
  });

  it('says so when Analysing is None', async () => {
    const editor = await openDetection({}, { analysing: 'None' });
    expect(await region(editor).findByText('Nothing is detected while Analysing is None.')).toBeInTheDocument();
  });

  it('asks before it leaves unsaved changes behind', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const editor = await openDetection();
    await openTab(editor, 'General');
    await userEvent.type(editor.getByDisplayValue('Front Door'), '2');
    await openTab(editor, 'Analysis');
    await userEvent.click(region(editor).getByRole('link', { name: 'Open the Detection page' }));
    expect(ask).toHaveBeenCalledWith('Discard 1 unsaved change?');
    expect(screen.getByTestId('monitor-editor')).toBeInTheDocument();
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
