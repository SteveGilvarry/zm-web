import type { MonitorDetection } from '@/api/zmnext';
import { HAS_DEFAULT_MODEL } from '../detectors';
import type { Settings } from '../schema/pluginSchema';
import type { PluginInfo } from './plugins';
import type { Stage } from './stages';

/**
 * The generated stages with this monitor's own detection settings in them.
 * zm-api leaves those out of the graph it returns, so a first save of it would
 * go back to the server's.
 */
export function withOwnSettings(stages: Stage[], detection: MonitorDetection, infos: ReadonlyMap<string, PluginInfo>): Stage[] {
  const { settings, effective } = detection;
  // Naming no model runs the server's. One set for this monitor goes in the way a pipeline names it.
  const { model_path: model } = settings;
  const own: Settings = { ...effective, ...settings };
  delete own.model_path;
  if (typeof model === 'string') own.model_path = { $model: model };
  return stages.map((s) => {
    const known = infos.get(s.kind)?.schema?.properties ?? {};
    const taken = HAS_DEFAULT_MODEL.has(s.kind) ? Object.fromEntries(Object.entries(own).filter(([key]) => key in known)) : {};
    return { ...s, cfg: { ...s.cfg, ...taken }, children: withOwnSettings(s.children, detection, infos) };
  });
}
