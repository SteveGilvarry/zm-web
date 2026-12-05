import { useCallback, useEffect, useRef } from 'react';
import { getAlarmSoundUrl } from '@/api/system';
import { getAuthToken } from '@/api/client';

/**
 * Plays ZoneMinder's alarm sound once per call, as legacy does on the way
 * into an alarm (MonitorStream.js `setAlarmState`: a fresh `new Audio(...)`
 * and `play()`, never looped and never stopped when the alarm ends).
 *
 * `fileName` is `ZM_WEB_ALARM_SOUND`, or an empty string when the sound is
 * off. Nothing is created or fetched until `play` is called with a name.
 *
 * `play()` can reject in two ways that must not reach the page:
 *  - `NotAllowedError`: the browser blocks audio until the viewer has
 *    clicked or typed on the page. Every new alarm still tries, since the
 *    viewer may have interacted since, but the console note is logged once.
 *  - `NotSupportedError`: the file could not be loaded (zm-api answers 404
 *    when it is missing from `ZM_DIR_SOUNDS`). Retrying would ask for the
 *    same missing file on every alarm, so the sound stays off until the
 *    page is opened again.
 */
export function useAlarmSound(fileName: string): () => void {
  const current = useRef<HTMLAudioElement | null>(null);
  const blockedNoted = useRef(false);
  const broken = useRef<string | null>(null);

  // Leaving the page cuts a sound that is still playing.
  useEffect(() => () => {
    current.current?.pause();
    current.current = null;
  }, []);

  return useCallback(() => {
    if (!fileName || broken.current === fileName) return;
    current.current?.pause();
    const audio = new Audio(getAlarmSoundUrl(fileName, getAuthToken() ?? undefined));
    current.current = audio;
    // Older engines return undefined rather than a promise.
    const played = audio.play() as Promise<void> | undefined;
    played?.catch((err: unknown) => {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError') {
        if (!blockedNoted.current) {
          blockedNoted.current = true;
          console.info('Alarm sound blocked until you interact with the page');
        }
        return;
      }
      broken.current = fileName;
      console.warn(`Alarm sound ${fileName} could not be played`, err);
    });
  }, [fileName]);
}
