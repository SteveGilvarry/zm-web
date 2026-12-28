import type { ZmNextPlugin } from '@/api/zmnext';

const plugin = (kind: string, label: string | null, group: string, schema: object): ZmNextPlugin => ({
  kind, version: '1', schema: { ...(label && { 'x-ui': { label, group, summary: `${label}, in a line.` } }), properties: {}, ...schema },
});

/** A few plugins cut down from zm-next's own schemas, for the tests. */
export const TEST_PLUGINS: ZmNextPlugin[] = [
  plugin('capture_rtsp_multi', 'Camera', 'source', {}),
  plugin('decode_detect', 'Object detection', 'detect', {
    'x-frames': { in: 'compressed' }, 'x-events': { in: [], out: ['detection', 'motion'] },
    required: ['model_path'],
    properties: {
      model_path: { type: 'string', title: 'Model', 'x-choices': 'models' },
      class_filter: { type: 'array', title: 'Objects to look for', items: { type: 'integer' }, default: [], 'x-choices': 'classes' },
      input_size: { type: 'integer', title: 'Model input size', exclusiveMinimum: 0, default: 640 },
      conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1, default: 0.25 },
      infer_endpoint: { type: 'string', title: 'Shared detector', 'x-server': true },
    },
  }),
  plugin('decode_ffmpeg', 'Decode video', 'video', {
    'x-frames': { in: 'compressed', out: 'decoded' },
    properties: { output_format: { type: 'string', title: 'Pixel format', enum: ['yuv420p', 'rgb24', 'gray', 'gray8'], default: 'yuv420p' } },
  }),
  plugin('tracker', 'Tracker', 'track', {
    'x-events': { in: ['detection'], out: ['tracked_detection'] },
    properties: { max_age: { type: 'integer', title: 'Keep a lost object for', minimum: 0, default: 30, 'x-unit': 'frames' } },
  }),
  plugin('recognize_face', 'Face recognition', 'detect', {
    'x-frames': { in: 'decoded', pixels: ['rgb24'] }, 'x-events': { in: [], out: ['face'] },
    required: ['detector_model_path', 'frame_width'],
    properties: {
      detector_model_path: { type: 'string', title: 'Face finding model', 'x-choices': 'models' },
      frame_width: { type: 'integer', 'x-server': true },
      gallery: {
        type: 'array', title: 'Known people',
        items: { type: 'object', required: ['name'], properties: { name: { type: 'string', title: 'Name' }, area: { type: 'array', title: 'Area', items: { type: 'array', items: { type: 'number' } } } } },
      },
    },
  }),
  plugin('motion_pixel_diff', 'Motion by pixel difference', 'motion', { 'x-frames': { in: 'decoded', pixels: ['gray'] }, 'x-events': { in: [], out: ['motion'] } }),
  plugin('output_mqtt', 'MQTT', 'output', {
    properties: {
      host: { type: 'string', title: 'Broker address', default: 'localhost' },
      password: { type: 'string', title: 'Password', 'x-secret': true },
      events: { type: 'array', title: 'Events to send', items: { type: 'string', enum: ['alert', 'face'] } },
      extra: { type: 'object', title: 'Extra' },
    },
  }),
  plugin('lpr', 'Number plates', 'detect', { 'x-events': { in: ['tracked_detection'], out: ['lpr'] } }),
  plugin('store', 'Recording', 'record', {}),
  plugin('zones', 'Zones', 'motion', {}),
  plugin('hello', null, '', {}),
];
