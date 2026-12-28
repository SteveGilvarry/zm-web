import { describe, expect, it } from 'vitest';
import { firstSettings, notesOn, obstacles, type ServerParts } from './notes';
import { describePlugins } from './plugins';
import { placeStages, stagesFromGraph } from './stages';
import { TEST_PLUGINS } from './testPlugins';

const infos = describePlugins(TEST_PLUGINS);
const HERE: ServerParts = { models: [{ name: 'yolo.onnx' }, { name: 'faces.onnx' }], serverModel: 'yolo.onnx', secondStream: false };
const notes = (kind: string, plugins: object[], server = HERE) => {
  const placed = placeStages(stagesFromGraph({ plugins })!, infos);
  return notesOn(placed.find((p) => p.stage.kind === kind)!, placed, infos, server);
};
const TRACKED = [{ kind: 'decode_detect' }, { kind: 'tracker' }];
const rules = (...list: unknown[]) => [...TRACKED, { kind: 'output_mqtt', cfg: { client_id: 'a' } }, { kind: 'analytics_rules', cfg: { rules: list } }];

describe('obstacles', () => {
  const faces = infos.get('recognize_face')!;
  it("does not count the server's own model, which finds objects", () => {
    expect(obstacles(faces, HERE)).toEqual(['size']);
    expect(obstacles(faces, { ...HERE, models: [{ name: 'yolo.onnx' }] })).toEqual(['size', 'model']);
  });
  it('claims nothing about models it could not read', () => {
    expect(obstacles(faces, { models: null, serverModel: null })).toEqual(['size']);
  });
  it('has none for the usual detector on a server without a list', () => {
    expect(obstacles(infos.get('decode_detect')!, { models: [], serverModel: null })).toEqual([]);
  });
});

describe('notesOn', () => {
  it('has nothing to say of a detector and its tracker', () => {
    expect(notes('decode_detect', TRACKED)).toEqual([]);
    expect(notes('tracker', TRACKED)).toEqual([]);
  });
  it('accepts a picture size written by hand', () => {
    const face = (cfg: object) => [{ kind: 'decode_ffmpeg', cfg: { output_format: 'rgb24' }, children: [{ kind: 'recognize_face', cfg }] }, { kind: 'output_mqtt', cfg: {} }];
    expect(notes('recognize_face', face({}))).toEqual([{ kind: 'size' }]);
    expect(notes('recognize_face', face({ frame_width: 640 }))).toEqual([]);
  });
  it.each([
    [{ type: 'intrusion', polygon: [[0, 0], [1, 1]] }, 'area'],
    [{ type: 'loiter' }, 'area'],
    [{ type: 'intrusion', polygon: [[10], [20], [30]] }, 'area'],
    [{ type: 'intrusion', polygon: [[0, 0], [1, 1], [2, 0], ['x', 1]] }, 'area'],
    [{ type: 'fall', polygon: [[0, 0]] }, 'area'],
    [{ type: 'linecross', line: [[0, 0], [1]] }, 'line'],
    [{ type: 'linecross', line: [[0, 0]] }, 'line'],
    [{ type: 'fall' }, 'pose'],
  ])('says what the rule %j lacks', (rule, needs) => {
    expect(notes('analytics_rules', rules(rule))).toEqual([{ kind: 'rule', name: '1', needs }]);
  });
  it('has nothing to say of whole rules', () => {
    expect(notes('analytics_rules', rules({ type: 'intrusion', polygon: [[0, 0], [1, 1], [2, 0]] }, { type: 'linecross', line: [[0, 0], [1, 1]] }))).toEqual([]);
    expect(notes('analytics_rules', rules())).toEqual([{ kind: 'noRules' }]);
  });
  it('says which rules need a tracker when only poses are found', () => {
    const area = [[0, 0], [1, 1], [2, 0]];
    const list = [{ type: 'intrusion', polygon: area }, { type: 'fall' }, { type: 'linecross', line: [[0, 0], [1, 1]] }];
    const out = { kind: 'output_mqtt', cfg: { client_id: 'a' } };
    expect(notes('analytics_rules', [{ kind: 'detect_pose' }, out, { kind: 'analytics_rules', cfg: { rules: list } }])).toEqual([
      { kind: 'rule', name: '1', needs: 'track' }, { kind: 'rule', name: '3', needs: 'track' },
    ]);
  });
  it('takes object outlines for what they are set to send', () => {
    const outlines = (event_type?: string) => [{ kind: 'detect_seg', cfg: { ...(event_type && { event_type }) } }, { kind: 'tracker' }];
    expect(notes('detect_seg', outlines())).toEqual([{ kind: 'unsent' }]);
    expect(notes('tracker', outlines())).toEqual([{ kind: 'missing', add: ['Object detection'] }]);
    expect(notes('detect_seg', outlines('detection'))).toEqual([]);
    expect(notes('tracker', outlines('detection'))).toEqual([]);
  });
  it('says when a stage reads a stream the monitor does not have', () => {
    const on = (stream_filter: number[]) => [{ kind: 'decode_detect', cfg: { stream_filter } }];
    expect(notes('decode_detect', on([1]))).toEqual([{ kind: 'noStream' }]);
    expect(notes('decode_detect', on([0]))).toEqual([]);
    expect(notes('decode_detect', on([1]), { ...HERE, secondStream: true })).toEqual([]);
  });
  it('knows which events a webhook posts', () => {
    const posting = (event_types?: string[]) => [...TRACKED, { kind: 'lpr' }, { kind: 'output_webhook', cfg: { ...(event_types && { event_types }) } }];
    expect(notes('lpr', posting())).toEqual([]);
    expect(notes('lpr', posting([]))).toEqual([]);
    expect(notes('lpr', posting(['lpr']))).toEqual([]);
    expect(notes('lpr', posting(['detection']))).toEqual([{ kind: 'unsent' }]);
  });
  it('asks for a client name while MQTT has the common one', () => {
    expect(notes('output_mqtt', [{ kind: 'output_mqtt' }])).toEqual([{ kind: 'clientName' }]);
    expect(notes('output_mqtt', [{ kind: 'output_mqtt', cfg: { client_id: 'zm-next' } }])).toEqual([{ kind: 'clientName' }]);
    expect(notes('output_mqtt', [{ kind: 'output_mqtt', cfg: firstSettings('output_mqtt', 5, []) }])).toEqual([]);
    const twice = { kind: 'output_mqtt', cfg: { client_id: 'a' } };
    expect(notes('output_mqtt', [twice, twice])).toEqual([{ kind: 'clientName' }]);
  });
  it('gives each MQTT stage a client name that is free', () => {
    const placed = (...names: string[]) => placeStages(stagesFromGraph({ plugins: names.map((client_id) => ({ kind: 'output_mqtt', cfg: { client_id } })) })!, infos);
    expect(firstSettings('output_mqtt', 1, placed('zm-next-1')).client_id).toBe('zm-next-1-2');
    expect(firstSettings('output_mqtt', 1, placed('zm-next-1-2')).client_id).toBe('zm-next-1');
  });
});
