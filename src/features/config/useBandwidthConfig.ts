import { useZmConfig } from './useZmConfig';

const PREFIX: Record<string, 'H' | 'M' | 'L'> = { high: 'H', medium: 'M', low: 'L' };

/**
 * The config row legacy reads for a bandwidth-profile setting. Legacy
 * defines `ZM_WEB_<SETTING>` at run time from `ZM_WEB_H_`, `ZM_WEB_M_` or
 * `ZM_WEB_L_<SETTING>`, picked by the `zmBandwidth` cookie, which starts as
 * `ZM_BANDWIDTH_DEFAULT` (skins/classic/includes/config.php). zm-web has no
 * bandwidth chooser, so the profile is always `ZM_BANDWIDTH_DEFAULT`; a
 * missing or unknown value counts as high.
 */
export function bandwidthConfigName(setting: string, profile: string): string {
  const letter = PREFIX[profile.trim().toLowerCase()] ?? 'H';
  return `ZM_WEB_${letter}_${setting}`;
}

/**
 * Read a bandwidth-profile setting (`VIEWING_TIMEOUT`, `REFRESH_LOGS`, ...)
 * the way legacy resolves `ZM_WEB_<SETTING>`. `fallback` covers loading,
 * a missing row and an empty value.
 */
export function useBandwidthConfig<T extends string | number | boolean>(setting: string, fallback: T): T {
  const profile = useZmConfig('ZM_BANDWIDTH_DEFAULT', 'high');
  return useZmConfig(bandwidthConfigName(setting, profile), fallback);
}
