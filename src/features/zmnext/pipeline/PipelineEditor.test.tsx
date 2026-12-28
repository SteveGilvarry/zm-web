/** The pipeline page of a zm-next monitor, in both skins. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeMonitor } from '@/test/fixtures';
import { TEST_PLUGINS } from './testPlugins';

setupMockServer();

const OWN = { conf_threshold: 0.35 };
const GENERATED = { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: { conf_threshold: 0.35 } }] };
let graph: { plugins: object[] };
let stored: boolean;
let calls: string[];
let sent: { plugins: Record<string, unknown>[] }[];
let detection: { settings: object; effective: object };
let problems: { path: string; message: string }[];

beforeEach(() => {
  graph = GENERATED;
  stored = false;
  calls = [];
  sent = [];
  problems = [];
  detection = { settings: {}, effective: OWN };
  const answer = () => HttpResponse.json({ monitor_id: 1, stored, graph });
  const note = (what: string, reply: (body: never) => Response) => async ({ request }: { request: Request }) => {
    calls.push(what);
    const body = request.method === 'POST' || request.method === 'PUT' ? await request.json() : undefined;
    return reply(body as never);
  };
  server.use(
    http.get('/api/v3/zmnext/plugins', note('plugins', () => HttpResponse.json({ plugins: TEST_PLUGINS }))),
    http.get('/api/v3/zmnext/models', () => HttpResponse.json({ models: [{ name: 'faces.onnx' }, { name: 'server.onnx', class_names: ['person', 'car'] }, { name: 'small.onnx', input_size: 320 }] })),
    http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json({ ...detection, defaults: { model_path: 'server.onnx' }, in_use: !stored })),
    http.get('/api/v3/monitors/:id/pipeline', note('read', answer)),
    http.post('/api/v3/monitors/:id/pipeline/validate', note('check', () => HttpResponse.json({ valid: problems.length === 0, errors: problems }))),
    http.put('/api/v3/monitors/:id/pipeline', note('save', (body) => {
      sent.push(body);
      graph = body;
      stored = true;
      return answer();
    })),
    http.delete('/api/v3/monitors/:id/pipeline', note('clear', () => {
      graph = GENERATED;
      stored = false;
      return HttpResponse.json(null);
    })),
  );
});

function open(engine: object = { capture_engine: 'zm-next' }, skin: 'modern' | 'classic' = 'modern') {
  db.monitors[0] = makeMonitor({ id: 1, name: 'Gate', recording: 'Always', ...engine });
  return renderRoute('/monitors/1/pipeline', { skin });
}
const tree = async () => within(await screen.findByRole('list', { name: 'Stages' }, { timeout: 5_000 }));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = async (name: string | RegExp) => userEvent.click(button(name));
async function add(label: string) {
  await click('Add a stage');
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: new RegExp(`^${label}`) }));
}

describe('without zm-next', () => {
  it('asks for nothing on zmc, and says why', async () => {
    open({ capture_engine: 'zmc', zmnext_available: true });
    expect(await screen.findByText(/runs on zmc, which has no stages/, {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(calls).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });
  it('asks an older zm-api once', async () => {
    server.use(http.get('/api/v3/zmnext/plugins', () => { calls.push('plugins'); return HttpResponse.json({}, { status: 404 }); }));
    open();
    expect(await screen.findByText(/can't be shown on this server/, {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(calls).toEqual(['plugins']);
  });
});

describe.each(['modern', 'classic'] as const)('the pipeline page in the %s skin', (skin) => {
  it('adds a stage, asks before the first save, and saves', async () => {
    open(undefined, skin);
    const stages = await tree();
    expect(stages.getByText('Camera')).toBeInTheDocument();
    expect(stages.getByText('Recording')).toBeInTheDocument();
    expect(button('Save')).toBeDisabled();
    await add('Tracker');
    expect(screen.getByRole('region', { name: 'Tracker' })).toBeInTheDocument();
    expect(screen.getByLabelText('Comes after')).toHaveDisplayValue('Object detection (detect)');
    await userEvent.type(screen.getByLabelText('Keep a lost object for (frames)'), '50');
    await click('Save');
    const dialog = within(await screen.findByRole('dialog', { name: 'Save these stages' }));
    expect(dialog.getByText(/Until you go back to the default/)).toBeInTheDocument();
    expect(calls).not.toContain('save');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(button('Back to default')).toBeEnabled());
    expect(sent).toEqual([{ plugins: [
      { id: 'detect', kind: 'decode_detect', cfg: { conf_threshold: 0.35 }, children: [{ id: 'tracker', kind: 'tracker', cfg: { max_age: 50 } }] },
    ] }]);
    expect(screen.getByRole('region', { name: 'Tracker' })).toBeInTheDocument();
    expect(button('Save')).toBeDisabled();
  });
});

describe('the pipeline page', () => {
  it('goes back to the default', async () => {
    stored = true;
    graph = { plugins: [{ id: 't', kind: 'tracker', cfg: {} }] };
    open();
    await tree();
    // Nothing to track without a detector.
    expect(screen.getByText(/Add one of: Object detection\./)).toBeInTheDocument();
    await click('Back to default');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Back to default' }));
    expect(await screen.findByRole('region', { name: 'Object detection' })).toBeInTheDocument();
    expect(calls).toContain('clear');
    expect(screen.queryByRole('button', { name: 'Back to default' })).not.toBeInTheDocument();
  });

  it('sets the picture size a model is built for', async () => {
    stored = true;
    open();
    await tree();
    await waitFor(() => expect(screen.getByLabelText('Model')).toHaveDisplayValue('Default (server.onnx)'));
    await userEvent.selectOptions(screen.getByLabelText('Model'), 'small.onnx');
    expect(screen.getByLabelText('Model input size')).toHaveValue(320);
    await click('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].plugins[0].cfg).toEqual({ conf_threshold: 0.35, model_path: { $model: 'small.onnx' }, input_size: 320 });
  });

  it("names the objects the server's own model knows", async () => {
    stored = true;
    open();
    await tree();
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Objects to look for' }), 'car');
    await click('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].plugins[0].cfg).toEqual({ conf_threshold: 0.35, class_filter: [1] });
  });

  it('stops at what is missing before it asks zm-api', async () => {
    graph = { plugins: [{ id: 'dec', kind: 'decode_ffmpeg', cfg: { output_format: 'rgb24' }, children: [{ id: 'who', kind: 'recognize_face', cfg: {} }] }] };
    open();
    await userEvent.click((await tree()).getByRole('button', { name: /^Face recognition/ }));
    await click('Add to Known people');
    await click('Save');
    const panel = within(screen.getByRole('region', { name: 'Face recognition' }));
    expect(panel.getAllByRole('alert').map((a) => a.textContent)).toEqual(['This is needed.', 'This is needed.']);
    expect(calls).not.toContain('check');
    await userEvent.selectOptions(panel.getByLabelText('Face finding model'), 'faces.onnx');
    const person = within(panel.getByRole('group', { name: 'Known people: 1' }));
    await userEvent.type(person.getByLabelText('Name'), 'Sam');
    await userEvent.type(panel.getByLabelText('Area'), '1,2 3,4');
    await click('Save');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].plugins[0].children).toEqual([
      { id: 'who', kind: 'recognize_face', cfg: { detector_model_path: { $model: 'faces.onnx' }, gallery: [{ name: 'Sam', area: [[1, 2], [3, 4]] }] } },
    ]);
  });

  it("shows zm-api's problems beside their settings, and the rest above", async () => {
    problems = [{ path: 'plugins[0].cfg.conf_threshold', message: 'too sure' }, { path: '', message: 'the worker is away' }];
    open();
    await tree();
    await add('MQTT');
    await click('Save');
    expect(await screen.findByText('the worker is away')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Object detection' })).getByRole('alert')).toHaveTextContent('too sure');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls).not.toContain('save');
  });

  it('shows a refused save the same way', async () => {
    stored = true;
    server.use(http.put('/api/v3/monitors/:id/pipeline', () =>
      HttpResponse.json({ error_message: 'invalid pipeline', details: [['plugins[0].cfg.conf_threshold', 'too sure']] }, { status: 400 })));
    open();
    await tree();
    await add('Tracker');
    await click('Save');
    const detector = within(await screen.findByRole('region', { name: 'Object detection' }));
    expect(detector.getByRole('alert')).toHaveTextContent('too sure');
  });

  it('never shows a stored secret, and keeps it unless a new one is typed', async () => {
    stored = true;
    graph = { plugins: [{ id: 'm', kind: 'output_mqtt', cfg: { password: { $secret: 'm.password' } } }] };
    open();
    await tree();
    const box = screen.getByLabelText('Password');
    expect(box).toHaveValue('');
    expect(box).toHaveAttribute('placeholder', 'Saved. Type to replace it.');
    await userEvent.type(box, 'x');
    await userEvent.clear(box);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Events to send' }), 'face');
    await userEvent.click(screen.getByLabelText('Extra'));
    await userEvent.paste('{"a":1}');
    await click('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].plugins[0].cfg).toEqual({ password: { $secret: 'm.password' }, events: ['face'], extra: { a: 1 } });
  });

  it('moves, renames and removes stages', async () => {
    graph = { plugins: [
      { id: 'detect', kind: 'decode_detect', cfg: {}, children: [{ id: 'track', kind: 'tracker', cfg: {}, children: [{ id: 'mqtt', kind: 'output_mqtt', cfg: {} }] }] },
    ] };
    open();
    const stages = await tree();
    await userEvent.click(stages.getByRole('button', { name: /^MQTT/ }));
    await userEvent.selectOptions(screen.getByLabelText('Comes after'), 'Camera');
    await userEvent.clear(screen.getByLabelText('Name'));
    await userEvent.type(screen.getByLabelText('Name'), 'track');
    await click('Save');
    expect(screen.getByRole('alert')).toHaveTextContent('Another stage has this name.');
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await userEvent.click(stages.getByRole('button', { name: /^Object detection/ }));
    await click('Remove');
    expect(ask).toHaveBeenCalledWith('Remove this stage and the 1 below it?');
    expect(stages.queryByRole('button', { name: /^Tracker/ })).not.toBeInTheDocument();
    await click('Reset');
    expect(stages.getByRole('button', { name: /^Tracker/ })).toBeInTheDocument();
  });

  it('offers to change the decoder when its pictures cannot be read', async () => {
    graph = { plugins: [{ id: 'dec', kind: 'decode_ffmpeg', cfg: {}, children: [{ id: 'm', kind: 'motion_pixel_diff', cfg: {} }] }] };
    open();
    await userEvent.click((await tree()).getByRole('button', { name: /^Motion by pixel/ }));
    expect(screen.getByText(/can't read yuv420p pictures/)).toBeInTheDocument();
    await click('Decode to gray');
    expect(screen.queryByText(/can't read/)).not.toBeInTheDocument();
  });

  it('takes a pipeline as JSON, and refuses what is not one', async () => {
    open();
    await tree();
    await click('Show as JSON');
    const box = screen.getByLabelText('Stages (JSON)');
    expect(box).toHaveValue(JSON.stringify(GENERATED, null, 2));
    await userEvent.clear(box);
    await userEvent.paste('{"plugins": [{}]}');
    await click('Use this');
    expect(screen.getByText(/These are not stages/)).toBeInTheDocument();
    await userEvent.clear(box);
    await userEvent.paste('{"plugins": [{"kind": "mystery", "cfg": {"a": 1}}]}');
    await click('Use this');
    expect(screen.getByRole('region', { name: 'mystery' })).toBeInTheDocument();
    expect(screen.getByLabelText('Settings (JSON)')).toHaveValue('{"a":1}');
  });

  it("starts from the monitor's own detection settings, and names its model as a pipeline does", async () => {
    detection = { settings: { conf_threshold: 0.6, model_path: 'small.onnx' }, effective: { conf_threshold: 0.6, model_path: 'small.onnx', input_size: 320, not_in_schema: 1 } };
    open();
    await tree();
    expect(screen.getByLabelText('Minimum confidence')).toHaveValue(0.6);
    expect(button('Save')).toBeDisabled();
    await add('Tracker');
    await click('Save');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].plugins[0].cfg).toEqual({ conf_threshold: 0.6, input_size: 320, model_path: { $model: 'small.onnx' } });
  });

  it('shows no stages while the settings they start from cannot be read', async () => {
    server.use(http.get('/api/v3/monitors/:id/detection', () => HttpResponse.json({}, { status: 400 })));
    open();
    expect(await screen.findByRole('button', { name: 'Retry' }, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Stages' })).not.toBeInTheDocument();
  });

  it('gives each MQTT connection a name and a topic of its own', async () => {
    open();
    await tree();
    await add('MQTT');
    expect(screen.queryByText(/client name that no other monitor uses/)).not.toBeInTheDocument();
    await add('MQTT');
    await click('Save');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(JSON.stringify(sent[0])).toContain('"client_id":"zm-next-1","base_topic":"zm-next/1"');
    expect(JSON.stringify(sent[0])).toContain('"client_id":"zm-next-1-2","base_topic":"zm-next/1"');
  });

  it('lists what cannot work here apart, with the reason', async () => {
    open();
    await tree();
    await click('Add a stage');
    const apart = within(within(screen.getByRole('dialog')).getByRole('region', { name: "Can't be used on this server" }));
    expect(apart.getByText('Face recognition')).toBeInTheDocument();
    expect(apart.getByText(/told the size of its pictures/)).toBeInTheDocument();
    expect(apart.queryByRole('button')).not.toBeInTheDocument();
  });

  it('puts a stage inside the one that feeds it, and moves to what was opened', async () => {
    open();
    await tree();
    await add('Tracker');
    expect(screen.getByRole('heading', { name: 'Tracker' })).toHaveFocus();
    const detector = button(/^Object detection/);
    expect(within(detector.closest('li')!).getByRole('button', { name: /^Tracker/ })).toBeInTheDocument();
    await click('All stages');
    expect(button(/^Tracker/)).toHaveFocus();
    await userEvent.click(detector);
    expect(screen.getByRole('heading', { name: 'Object detection' })).toHaveFocus();
  });

  it('warns about a rule that cannot trigger, and results nobody gets', async () => {
    graph = { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: {} }, { id: 'track', kind: 'tracker', cfg: {} }, { id: 'rules', kind: 'analytics_rules', cfg: { rules: [{ type: 'intrusion', name: 'Drive' }] } }] };
    open();
    await userEvent.click((await tree()).getByRole('button', { name: /^Rules.*Has a warning/ }));
    expect(screen.getByText(/Rule Drive never triggers: it needs an area/)).toBeInTheDocument();
    expect(screen.getByText(/Nobody receives what it finds/)).toBeInTheDocument();
    // The kind of rule before where it applies, not by alphabet.
    const rule = within(screen.getByRole('group', { name: 'Rules: Drive' }));
    expect(rule.getAllByText(/^(Name|Kind of rule|Area|Line)$/).map((l) => l.textContent)).toEqual(['Name', 'Kind of rule', 'Area', 'Line']);
    await add('MQTT');
    await userEvent.click(button(/^Rules/));
    expect(screen.queryByText(/Nobody receives what it finds/)).not.toBeInTheDocument();
  });

  it('asks before it throws typed JSON away', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    open();
    await tree();
    await click('Show as JSON');
    await click('Cancel');
    expect(ask).not.toHaveBeenCalled();
    await click('Show as JSON');
    await userEvent.type(screen.getByLabelText('Stages (JSON)'), ' ');
    await click('Cancel');
    expect(ask).toHaveBeenCalledWith('Discard your changes?');
    expect(screen.getByLabelText('Stages (JSON)')).toBeInTheDocument();
    ask.mockReturnValue(true);
    await click('Cancel');
    expect(screen.queryByLabelText('Stages (JSON)')).not.toBeInTheDocument();
  });

  it('asks before Refresh drops a change, in classic', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    open(undefined, 'classic');
    await tree();
    await add('Tracker');
    await click('Refresh');
    expect(ask).toHaveBeenCalledWith('Discard your changes?');
    expect(screen.getByRole('region', { name: 'Tracker' })).toBeInTheDocument();
    ask.mockReturnValue(true);
    await click('Refresh');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Tracker' })).not.toBeInTheDocument());
  });
});

describe('what a review found', () => {
  it('takes the size of the server model when going back to it', async () => {
    stored = true;
    graph = { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: { model_path: { $model: 'small.onnx' }, input_size: 320 } }] };
    open();
    await tree();
    await waitFor(() => expect(screen.getByLabelText('Model')).toHaveDisplayValue('small.onnx'));
    await click('Use the default for Model');
    expect(screen.getByLabelText('Model input size')).toHaveValue(null);
    await click('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].plugins[0].cfg).toEqual({});
  });

  it('shows what is wrong with a setting it does not offer', async () => {
    problems = [{ path: 'plugins[0].cfg.infer_endpoint', message: 'is required' }];
    open();
    await tree();
    await add('Tracker');
    await click('Save');
    expect(await screen.findByText('Shared detector: is required')).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('region', { name: 'Object detection' })).toBeInTheDocument();
  });

  it('stays on a stage that is moved', async () => {
    stored = true;
    graph = { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: {} }, { id: 'tracker', kind: 'tracker', cfg: {} }] };
    open();
    const stages = await tree();
    await userEvent.click(stages.getByRole('button', { name: /^Tracker/ }));
    await userEvent.selectOptions(screen.getByLabelText('Comes after'), 'Object detection (detect)');
    await click('Save');
    await waitFor(() => expect(button('Save')).toBeDisabled());
    // Open by its place since the save.
    await userEvent.selectOptions(screen.getByLabelText('Comes after'), 'Camera');
    expect(screen.getByRole('region', { name: 'Tracker' })).toBeInTheDocument();
  });

  it('keeps the draft when a refresh behind it fails', async () => {
    const { queryClient } = open();
    await tree();
    await add('Tracker');
    server.use(http.get('/api/v3/monitors/:id/pipeline', () => { calls.push('failed'); return HttpResponse.json({}, { status: 403 }); }));
    await queryClient.invalidateQueries({ queryKey: ['zmnext-pipeline', 1] });
    await waitFor(() => expect(calls).toContain('failed'));
    expect(screen.getByRole('region', { name: 'Tracker' })).toBeInTheDocument();
  });

  it('does not let a new password replace one a renamed stage uses', async () => {
    stored = true;
    graph = { plugins: [{ id: 'home', kind: 'output_mqtt', cfg: { client_id: 'a', password: { $secret: 'output_mqtt.password' } } }] };
    open();
    await tree();
    await add('MQTT');
    expect(screen.getByLabelText('Name')).toHaveValue('output_mqtt_2');
    await userEvent.type(screen.getByLabelText('Password'), 'p2');
    await userEvent.clear(screen.getByLabelText('Name'));
    await userEvent.type(screen.getByLabelText('Name'), 'output_mqtt');
    await click('Save');
    expect(await screen.findByText(/still keeps its password under this name/)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it('moves the focus with the JSON view', async () => {
    open();
    await tree();
    await click('Show as JSON');
    expect(screen.getByLabelText('Stages (JSON)')).toHaveFocus();
    await click('Cancel');
    expect((await tree()).getByRole('button', { name: /^Object detection/ })).toHaveFocus();
  });

  it('starts on the second stream, and gives a new detector the same', async () => {
    open({ capture_engine: 'zm-next', path: 'rtsp://cam/main', second_path: 'rtsp://cam/sub' });
    await tree();
    expect(screen.getByLabelText('Camera stream')).toHaveDisplayValue('Secondary stream');
    await add('Object detection');
    expect(screen.getByLabelText('Camera stream')).toHaveDisplayValue('Secondary stream');
  });
});
