import type { Monitor } from '@/types';

/**
 * Whether zm-next runs this monitor. Everything zm-next adds to the UI hangs
 * off this: the answer comes with the monitor row, so an installation without
 * zm-next, or with an older zm-api, sends no request to find out.
 */
export function usesZmNext(monitor: Pick<Monitor, 'capture_engine'> | null | undefined): boolean {
  return monitor?.capture_engine === 'zm-next';
}
