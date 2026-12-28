import { describe, expect, it } from 'vitest';
import { makeMonitor } from '@/test/fixtures';
import { describePlugins } from './plugins';
import { stagesFromGraph } from './stages';
import { hasSecondStream, withOwnSettings } from './startingPoint';
import { TEST_PLUGINS } from './testPlugins';

const infos = describePlugins(TEST_PLUGINS);
const start = (settings: object, effective: object, second = false, plugins: object[] = [{ kind: 'decode_detect', cfg: { conf_threshold: 0.5 } }]) =>
  withOwnSettings(stagesFromGraph({ plugins })!, { settings: { ...settings }, effective: { ...effective }, in_use: true }, infos, second)[0].cfg;

describe('withOwnSettings', () => {
  it('keeps detecting on the second stream, which zm-api picks only until stages are saved', () => {
    expect(start({}, {}, true)).toEqual({ conf_threshold: 0.5, stream_filter: [1] });
    expect(start({}, { stream_filter: [] }, true).stream_filter).toEqual([1]);
    expect(start({}, { stream_filter: [0] }, true).stream_filter).toEqual([0]);
    expect(start({}, {})).toEqual({ conf_threshold: 0.5 });
  });
  it('leaves the stream alone beside a decoder, where zm-api uses the main one', () => {
    expect(start({}, {}, true, [{ kind: 'decode_detect' }, { kind: 'decode_ffmpeg' }])).toEqual({});
  });
  it('takes nothing zm-api has dropped', () => {
    expect(start({ stream_filter: [1] }, {})).toEqual({ conf_threshold: 0.5 });
    expect(start({ model_path: 'gone.onnx' }, { model_path: 'server.onnx' })).toEqual({ conf_threshold: 0.5 });
    expect(start({ model_path: 'small.onnx' }, { model_path: 'small.onnx', input_size: 320 }).model_path).toEqual({ $model: 'small.onnx' });
  });
});

describe('hasSecondStream', () => {
  it.each([
    ['rtsp://cam/main', 'rtsp://cam/sub', true],
    ['rtsp://u:p@cam/main', 'rtsps://cam/sub', true],
    ['rtsp://u:p@cam/main', 'rtsp://cam/main', false],
    ['rtsp://cam/main', 'http://cam/sub.mjpg', false],
    ['rtsp://cam/main', '', false],
    ['rtsp://cam/main', null, false],
  ])('%s and %s: %s', (path, second_path, yes) => {
    expect(hasSecondStream(makeMonitor({ path, second_path }))).toBe(yes);
  });
});
