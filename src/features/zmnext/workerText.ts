import type { TFunction } from 'i18next';

/** The state of one of a worker's camera streams, in words. */
export function streamStateText(t: TFunction, state: string): string {
  switch (state) {
    case 'streaming': return t('Connected');
    case 'connection_failed': return t('Cannot connect');
    case 'capture_failed': return t('No picture');
    case 'auth_failed': return t('Sign-in refused');
    default: return state;
  }
}

/** What a worker goes without while one of its parts is down. */
export function effectText(t: TFunction, effect: string, component: string): string {
  switch (effect) {
    case 'detections_dropped': return t('Detections are being dropped ({{component}})', { component });
    case 'stage_skipped': return t('A step is being skipped ({{component}})', { component });
    default: return `${component}: ${effect}`;
  }
}
