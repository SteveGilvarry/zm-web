import { useQuery, type QueryClient } from '@tanstack/react-query';
import { getMonitorPipeline } from '@/api/zmnext';
import type { Monitor } from '@/types';
import type { ZoneSettingField } from '@/features/zones/zoneSettings';
import { usesZmNext } from './engine';
import { ZMNEXT_IGNORED_ZONE_FIELDS } from './ignoredSettings';

/** The pipeline a zm-next monitor runs. Asks for nothing for any other monitor. */
export function usePipeline(monitor: Monitor | undefined) {
  const id = monitor?.id ?? 0;
  return useQuery({
    queryKey: ['zmnext-pipeline', id],
    queryFn: () => getMonitorPipeline(id),
    enabled: usesZmNext(monitor),
    staleTime: 60_000,
  });
}

/** zm-api works both out from the monitor and its zones, so saving either changes them. */
export function refreshDetection(qc: QueryClient, monitorId: number) {
  for (const key of ['zmnext-pipeline', 'zmnext-detection']) void qc.invalidateQueries({ queryKey: [key, monitorId] });
}

const NONE: ReadonlySet<ZoneSettingField> = new Set();

/**
 * The zone settings this monitor's engine ignores. None for zmc, and none
 * while it is not known that zm-next runs its own default pipeline: showing a
 * setting that does nothing is better than hiding one that works.
 */
export function useIgnoredZoneSettings(monitor: Monitor | undefined): ReadonlySet<ZoneSettingField> {
  const { data } = usePipeline(monitor);
  return usesZmNext(monitor) && data?.stored === false ? ZMNEXT_IGNORED_ZONE_FIELDS : NONE;
}

/** Its own stages leave this monitor's privacy zones out of what they do, so its video is kept with nothing blacked out. */
export function useIgnoresPrivacy(monitor: Monitor | undefined): boolean {
  const { data } = usePipeline(monitor);
  return usesZmNext(monitor) && data?.stored === true;
}
