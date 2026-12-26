import { describe, expect, it } from 'vitest';
import { detectorsOf } from './detectors';

const pipeline = (plugins: unknown) => ({ monitor_id: 1, stored: false, graph: { plugins } });

describe('detectorsOf', () => {
  it('reads the generated detector, and only the file name of its model', () => {
    expect(detectorsOf(pipeline([
      { id: 'detect', kind: 'decode_detect', cfg: { model_path: '/var/lib/zm-api/models/yolo26n.onnx', hw: 'auto', input_size: 640, conf_threshold: 0.35 } },
      { id: 'notify', kind: 'output_mqtt', cfg: { host: 'mq' } },
    ]))).toEqual([{ id: 'detect', model: 'yolo26n.onnx', confidence: 0.35, inputSize: 640, hardware: 'auto' }]);
  });

  it('finds a detector below another stage, and a model given by name', () => {
    expect(detectorsOf(pipeline([
      { id: 'decode', kind: 'decode_ffmpeg', children: [{ id: 'd', kind: 'detect_onnx', cfg: { model_path: { $model: 'people' } } }] },
    ]))).toEqual([{ id: 'd', model: 'people', confidence: null, inputSize: null, hardware: null }]);
  });

  it("finds a detector on the server's own model, which zm-api leaves out", () => {
    expect(detectorsOf(pipeline([{ id: 'detect', kind: 'decode_detect', cfg: { conf_threshold: 0.5 } }])))
      .toEqual([{ id: 'detect', model: null, confidence: 0.5, inputSize: null, hardware: null }]);
  });

  it.each([null, {}, { plugins: 'x' }, { plugins: [null, 3] }])('finds none in %j', (graph) => {
    expect(detectorsOf({ monitor_id: 1, graph })).toEqual([]);
  });
});
