import type { Monitor } from '@/types';

/**
 * Whether zm-next runs this monitor. Everything zm-next adds to the UI hangs
 * off this: the answer comes with the monitor row, so an installation without
 * zm-next, or with an older zm-api, sends no request to find out.
 */
export function usesZmNext(monitor: Pick<Monitor, 'capture_engine'> | null | undefined): boolean {
  return monitor?.capture_engine === 'zm-next';
}

/**
 * Whether to offer the engine switch. A monitor already on zm-next can always
 * go back, even where zm-next has since been turned off.
 */
export function canChooseEngine(monitor: Pick<Monitor, 'capture_engine' | 'zmnext_available'>): boolean {
  return monitor.zmnext_available === true || usesZmNext(monitor);
}
