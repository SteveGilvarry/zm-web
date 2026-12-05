import { useBandwidthConfig } from '@/features/config/useBandwidthConfig';
import { useViewingTimeout, type ViewingTimeoutState } from '@/features/monitors/useViewingTimeout';

/**
 * Legacy montage.js `inactivityTime`: after `ZM_WEB_VIEWING_TIMEOUT` seconds
 * without a mouse move or key press, stop every stream on the wall and ask
 * "Are you still watching?". Answering starts them again. `prompted` doubles
 * as "streams stopped": the wall renders no live cells while it is up.
 *
 * There is no `ZM_WEB_VIEWING_TIMEOUT` row: legacy defines it from the
 * bandwidth profile's `ZM_WEB_H|M|L_VIEWING_TIMEOUT` (see
 * `useBandwidthConfig`). 0 or empty means no timeout.
 */
export function useMontageIdle(enabled: boolean): ViewingTimeoutState {
  const timeoutS = useBandwidthConfig('VIEWING_TIMEOUT', 0);
  // The cells read `prompted` themselves, so there is nothing to stop or
  // start by hand.
  return useViewingTimeout({ enabled, timeoutS, onIdle: () => {}, onResume: () => {} });
}
