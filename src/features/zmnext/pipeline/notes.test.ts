import { describe, expect, it } from 'vitest';
import { firstSettings, notesOn, obstacles, type ServerParts } from './notes';
import { describePlugins } from './plugins';
import { placeStages, stagesFromGraph } from './stages';
import { TEST_PLUGINS } from './testPlugins';

const infos = describePlugins(TEST_PLUGINS);
const HERE: ServerParts = { models: [{ name: 'yolo.onnx' }, { name: 'faces.onnx' }], serverModel: 'yolo.onnx' };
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
    [{ type: 'linecross', line: [[0, 0]] }, 'line'],
    [{ type: 'fall' }, 'pose'],
  ])('says what the rule %j lacks', (rule, needs) => {
    expect(notes('analytics_rules', rules(rule))).toEqual([{ kind: 'rule', name: '1', needs }]);
  });
  it('has nothing to say of whole rules', () => {
    expect(notes('analytics_rules', rules({ type: 'intrusion', polygon: [[0, 0], [1, 1], [2, 0]] }, { type: 'linecross', line: [[0, 0], [1, 1]] }))).toEqual([]);
    expect(notes('analytics_rules', rules())).toEqual([{ kind: 'noRules' }]);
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
    expect(notes('output_mqtt', [{ kind: 'output_mqtt', cfg: firstSettings('output_mqtt', 5, 0) }])).toEqual([]);
  });
});
