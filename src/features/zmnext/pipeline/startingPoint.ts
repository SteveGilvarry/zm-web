import type { MonitorDetection } from '@/api/zmnext';
import type { Monitor } from '@/types';
import { HAS_DEFAULT_MODEL } from '../detectors';
import type { Settings } from '../schema/pluginSchema';
import type { PluginInfo } from './plugins';
import type { Stage } from './stages';

/** zm-api numbers a camera's streams, the source path being 0. */
export const SECOND_STREAM = 1;

const withoutLogin = (url: string) => url.trim().replace(/^([a-z][a-z\d+.-]*:\/\/)[^/?#]*@/i, '$1');

/** The monitor has a second stream zm-next can open: an RTSP address other than the main one. */
export function hasSecondStream(monitor: Monitor | undefined): boolean {
  const second = withoutLogin(monitor?.second_path ?? '');
  return /^rtsps?:\/\//i.test(second) && second !== withoutLogin(monitor?.path ?? '');
}

const decodes = (stages: Stage[]): boolean => stages.some((s) => s.kind === 'decode_ffmpeg' || decodes(s.children));

/**
 * The generated stages with this monitor's own detection settings in them.
 * zm-api leaves those out of the graph it returns, so a first save of it would
 * go back to the server's. It also detects on the second stream by itself only
 * until stages are saved: from then on, one of them has to name it.
 */
export function withOwnSettings(stages: Stage[], detection: MonitorDetection, infos: ReadonlyMap<string, PluginInfo>, secondStream: boolean): Stage[] {
  const { settings, effective } = detection;
  // Not `settings`: zm-api has left out of `effective` what no longer works, such as a model that is gone.
  const own: Settings = { ...effective };
  delete own.model_path;
  // Naming no model runs the server's. One set for this monitor goes in the way a pipeline names it.
  const model = settings.model_path;
  if (typeof model === 'string' && (effective.model_path ?? model) === model) own.model_path = { $model: model };
  const onSecond = secondStream && !decodes(stages);

  const fill = (list: Stage[]): Stage[] => list.map((s) => {
    const known = infos.get(s.kind)?.schema?.properties ?? {};
    const cfg: Settings = { ...s.cfg };
    if (HAS_DEFAULT_MODEL.has(s.kind)) {
      for (const [key, v] of Object.entries(own)) if (key in known) cfg[key] = v;
    }
    const streams = cfg.stream_filter;
    if (onSecond && s.kind === 'decode_detect' && 'stream_filter' in known && !(Array.isArray(streams) && streams.length > 0)) {
      cfg.stream_filter = [SECOND_STREAM];
    }
    return { ...s, cfg, children: fill(s.children) };
  });
  return fill(stages);
}
