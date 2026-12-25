import type { MonitorPipeline } from '@/api/zmnext';

/** One detector stage of a pipeline, ready to show. */
export interface Detector {
  id: string;
  /** The model's file name; zm-api may send a path, or a reference to a stored model. */
  model: string | null;
  /** 0 to 1. */
  confidence: number | null;
  /** Side of the square picture the model is given, in pixels. */
  inputSize: number | null;
  hardware: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function modelName(value: unknown): string | null {
  if (isRecord(value)) return typeof value.$model === 'string' ? value.$model : null;
  if (typeof value !== 'string' || value === '') return null;
  return value.split(/[\\/]/).pop() || null;
}

/** Every stage of the graph that runs a model, wherever it sits in the tree. */
export function detectorsOf(pipeline: MonitorPipeline): Detector[] {
  const out: Detector[] = [];
  const walk = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!isRecord(node)) continue;
      const cfg = isRecord(node.cfg) ? node.cfg : {};
      if ('model_path' in cfg) {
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
