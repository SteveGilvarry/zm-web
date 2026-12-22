import { useBandwidthConfig } from '@/features/config/useBandwidthConfig';
import { consoleRefreshInterval } from '@/features/console/refreshInterval';

/**
 * How often the server stats refresh: legacy's `navBarRefresh`, which is
 * `ZM_WEB_REFRESH_NAVBAR` seconds for the active bandwidth profile, 0 for
 * never (skin.js.php). Everything that polls `/system/status` uses it. They
 * share one query, and the shortest interval among them is the one that runs.
 */
export function useNavbarRefresh(): number | false {
  return consoleRefreshInterval(useBandwidthConfig('REFRESH_NAVBAR', ''), 10_000);
}
