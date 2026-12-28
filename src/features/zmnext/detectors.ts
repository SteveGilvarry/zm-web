import type { MonitorPipeline } from '@/api/zmnext';
import { isRecord, modelName } from './schema/pluginSchema';

/** Stages that run the server's own model when they name none, which is how zm-api sends them. */
export const HAS_DEFAULT_MODEL: ReadonlySet<unknown> = new Set(['decode_detect', 'detect_onnx']);

/** One detector stage of a pipeline, ready to show. */
export interface Detector {
  id: string;
  /** The model's file name; zm-api may send a path, or a reference to a stored model. Null for the server's own. */
  model: string | null;
  /** 0 to 1. */
  confidence: number | null;
  /** Side of the square picture the model is given, in pixels. */
  inputSize: number | null;
  hardware: string | null;
}

/** Every stage of the graph that runs a model, wherever it sits in the tree. */
export function detectorsOf(pipeline: MonitorPipeline): Detector[] {
  const out: Detector[] = [];
  const walk = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!isRecord(node)) continue;
      const cfg = isRecord(node.cfg) ? node.cfg : {};
      if ('model_path' in cfg || HAS_DEFAULT_MODEL.has(node.kind)) {
        out.push({
          id: String(node.id ?? node.kind ?? out.length),
          model: modelName(cfg.model_path),
          confidence: typeof cfg.conf_threshold === 'number' ? cfg.conf_threshold : null,
          inputSize: typeof cfg.input_size === 'number' ? cfg.input_size : null,
          hardware: typeof cfg.hw === 'string' ? cfg.hw : null,
        });
      }
      walk(node.children);
    }
  };
  if (isRecord(pipeline.graph)) walk(pipeline.graph.plugins);
  return out;
}
