import { describe, expect, it } from 'vitest';
import { describePlugins } from './plugins';
import {
  addStage, betterFormat, cannotRead, errorsByStage, graphFromStages, missingSource, parentsFor, placeStages, stagesFromGraph,
  withoutStage, wrongFormat, type Stage,
} from './stages';
import { TEST_PLUGINS } from './testPlugins';

const infos = describePlugins(TEST_PLUGINS);
const stages = (...plugins: object[]) => stagesFromGraph({ plugins })!;
const kinds = (list: Stage[]): unknown => list.map((s) => (s.children.length ? [s.kind, kinds(s.children)] : s.kind));
const at = (list: Stage[], kind: string) => placeStages(list, infos).find((p) => p.stage.kind === kind)!;

describe('describePlugins', () => {
  it('offers only what is for users, and not what zm-api adds itself', () => {
    const offered = [...infos.values()].filter((i) => i.offered).map((i) => i.kind);
    expect(offered).toEqual(['decode_detect', 'decode_ffmpeg', 'tracker', 'recognize_face', 'motion_pixel_diff', 'output_mqtt', 'lpr', 'analytics_rules', 'detect_pose', 'detect_seg', 'output_webhook']);
  });
  it('offers plugins by their kind when none has a label', () => {
    const bare = describePlugins([{ kind: 'tracker', schema: {} }, { kind: 'store', schema: null }]);
    expect(bare.get('tracker')).toMatchObject({ label: 'tracker', offered: true, group: 'other', schema: null });
    expect(bare.get('store')!.offered).toBe(false);
  });
});

describe('a graph', () => {
  it('comes back as it was, whatever else its nodes hold', () => {
    const graph = { plugins: [{ id: 'd', kind: 'decode_detect', queue_depth: 2, cfg: { a: { $secret: 'x' } }, children: [{ kind: 'mystery', cfg: {} }] }] };
    expect(graphFromStages(stagesFromGraph(graph)!)).toEqual(graph);
  });
  it('may keep its settings under config', () => {
    expect(graphFromStages(stages({ kind: 'tracker', config: { max_age: 3 } }))).toEqual({ plugins: [{ kind: 'tracker', cfg: { max_age: 3 } }] });
  });
  it.each([null, {}, { plugins: 'x' }, { plugins: [{}] }, { plugins: [{ kind: 'a', cfg: 'x' }] }, { plugins: [{ kind: 'a', children: 1 }] }])(
    'is refused when it is %j', (graph) => expect(stagesFromGraph(graph)).toBeNull());
});

describe('what a stage gets', () => {
  const list = stages(
    { kind: 'decode_detect', children: [{ kind: 'recognize_face' }] },
    { kind: 'decode_ffmpeg', children: [{ kind: 'tracker', children: [{ kind: 'motion_pixel_diff' }] }] },
  );
  it('passes through stages that send nothing of their own', () => {
    expect(at(list, 'motion_pixel_diff')).toMatchObject({ gets: 'decoded', format: 'yuv420p', path: 'plugins[1].children[0].children[0]', depth: 2 });
  });
  it('is wrong for a stage that reads pictures and gets compressed video', () => {
    expect(cannotRead(at(list, 'recognize_face'), infos)).toBe(true);
    expect(cannotRead(at(list, 'motion_pixel_diff'), infos)).toBe(false);
  });
  it('may be in a format it cannot use, which the decoder can change', () => {
    const placed = placeStages(list, infos);
    const p = placed.find((q) => q.stage.kind === 'motion_pixel_diff')!;
    expect(wrongFormat(p, infos)).toBe(true);
    expect(betterFormat(p, placed, infos)).toBe('gray');
  });
  it('has no format that suits two stages wanting different ones', () => {
    const both = stages({ kind: 'decode_ffmpeg', cfg: { output_format: 'gray8' }, children: [{ kind: 'recognize_face' }, { kind: 'motion_pixel_diff' }] });
    const placed = placeStages(both, infos);
    expect(wrongFormat(placed[2], infos)).toBe(false);
    expect(wrongFormat(placed[1], infos)).toBe(true);
    expect(betterFormat(placed[1], placed, infos)).toBeNull();
  });
});

describe('missingSource', () => {
  it('names what a tracker could work on, wherever it sits', () => {
    const alone = stages({ kind: 'tracker' });
    expect(missingSource(alone[0], placeStages(alone, infos), infos)?.map((i) => i.kind)).toEqual(['decode_detect']);
    const fed = stages({ kind: 'tracker' }, { kind: 'decode_detect' });
    expect(missingSource(fed[0], placeStages(fed, infos), infos)).toBeNull();
  });
  it('lets number plates be found without a tracker', () => {
    const list = stages({ kind: 'lpr' }, { kind: 'lpr', cfg: { find_in: 'frame' } });
    const placed = placeStages(list, infos);
    expect(missingSource(list[0], placed, infos)).toHaveLength(1);
    expect(missingSource(list[1], placed, infos)).toBeNull();
  });
});

describe('addStage', () => {
  const add = (list: Stage[], kind: string, under: string | null = null) => addStage(list, kind, under, infos);
  it('goes under the selected stage when that feeds it', () => {
    const list = stages({ id: 'd', kind: 'decode_detect' });
    expect(kinds(add(list, 'tracker', list[0].key).stages)).toEqual([['decode_detect', ['tracker']]]);
  });
  it('finds a decoder that sends the right pictures', () => {
    const list = stages({ kind: 'decode_detect' }, { kind: 'decode_ffmpeg', cfg: { output_format: 'rgb24' } });
    expect(kinds(add(list, 'recognize_face', list[0].key).stages)).toEqual(['decode_detect', ['decode_ffmpeg', ['recognize_face']]]);
  });
  it('brings its own decoder when there is none, or only one of another format', () => {
    const list = stages({ id: 'decode_ffmpeg', kind: 'decode_ffmpeg' });
    const { stages: next, added } = add(list, 'recognize_face');
    expect(graphFromStages(next)).toEqual({ plugins: [
      { id: 'decode_ffmpeg', kind: 'decode_ffmpeg', cfg: {} },
      { id: 'decode_ffmpeg_2', kind: 'decode_ffmpeg', cfg: { output_format: 'rgb24' }, children: [{ id: 'recognize_face', kind: 'recognize_face', cfg: {} }] },
    ] });
    expect(added.kind).toBe('recognize_face');
  });
});

it('offers only the places a stage and all below it can still read', () => {
  const list = stages(
    { id: 'track', kind: 'tracker', children: [{ kind: 'decode_detect' }] },
    { id: 'dec', kind: 'decode_ffmpeg', children: [{ id: 'mqtt', kind: 'output_mqtt' }] },
  );
  const ids = (s: Stage) => parentsFor(list, s, infos).map((p) => p?.stage.id ?? null);
  // Not under the decoder: the detector below it reads compressed video.
  expect(ids(list[0])).toEqual([null]);
  expect(ids(at(list, 'output_mqtt').stage)).toEqual([null, 'track', '', 'dec']);
  expect(kinds(withoutStage(list, list[0].key))).toEqual([['decode_ffmpeg', ['output_mqtt']]]);
});

it("puts zm-api's problems on their stage and setting", () => {
  const list = stages({ kind: 'decode_detect', children: [{ kind: 'tracker' }] });
  const placed = placeStages(list, infos);
  const { byStage, other } = errorsByStage([
    { path: 'plugins[0].children[0].cfg.max_age', message: 'a' },
    { path: 'plugins[0].cfg.motion.min_cells', message: 'b' },
    { path: 'plugins[0].kind', message: 'c' },
    { path: 'plugins', message: 'd' },
  ], placed);
  expect(byStage).toEqual({ [placed[1].stage.key]: { max_age: 'a' }, [placed[0].stage.key]: { 'motion.min_cells': 'b', '': 'c' } });
  expect(other).toEqual(['d']);
});
