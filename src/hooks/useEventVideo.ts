import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Hls from 'hls.js';
import { getAuthToken } from '@/api/client';
import {
  getEventStreamUrl,
  getEventPlaylistUrl,
  type EventVideoInfo,
} from '@/api/events';
import type { PlaybackCodec } from '@/stores/eventPlayback';

/**
 * How an event is being played back:
 * - `direct`      — progressive MP4 with HTTP Range (H.264, plays everywhere).
 * - `hls`         — fMP4 HLS, decoded by hls.js (MSE) or Safari's native player.
 * - `unsupported` — HEVC the current browser can't decode; surface a fallback.
 */
export type EventPlaybackMode = 'direct' | 'hls' | 'unsupported';

export interface EventVideoResult {
  mode: EventPlaybackMode;
  error: string | null;
}

let nativeHlsCache: boolean | null = null;
/** Safari-style native HLS (`canPlayType` on a detached element), cached. */
function nativeHlsSupported(): boolean {
  if (nativeHlsCache == null) {
    nativeHlsCache =
      typeof document !== 'undefined' &&
      document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';
  }
  return nativeHlsCache;
}

/**
 * Pick the playback mode from the operator's choice, the backend's
 * recommendation and the browser's capabilities. Pure, so the hook can
 * derive it during render instead of setting state from its effect.
 *
 * `codec` is legacy's `&codec=`: MP4 means "play the mp4 file directly"
 * whatever the backend recommends, MP4 HLS means the playlist — and a
 * browser that cannot decode the playlist is told so rather than silently
 * falling back, which is the whole point of forcing it.
 */
export function resolvePlaybackMode(
  info: EventVideoInfo | undefined,
  codec: PlaybackCodec = 'auto',
): EventPlaybackMode {
  if (codec === 'mp4') return 'direct';
  const hlsPlayable = Hls.isSupported() || nativeHlsSupported();
  if (codec === 'mp4hls') return hlsPlayable ? 'hls' : 'unsupported';
  if (!info) return 'direct';
  // zm-api recommends `hls` for HEVC and `event` for a recording still in
  // progress, whose mp4 does not exist yet; either way `playable_direct` is
  // false, and that is the flag that says the mp4 will not play.
  const wantsPlaylist = info.recommended_mode === 'hls'
    || info.recommended_mode === 'event'
    || info.playable_direct === false;
  if (!wantsPlaylist) return 'direct';
  return hlsPlayable ? 'hls' : 'unsupported';
}

/**
 * Start playing, as legacy's `<video autoplay>` does on every event it opens.
 * A browser that blocks autoplay rejects the promise; the player then just
 * stays paused, as legacy's does.
 */
function autoplay(video: HTMLVideoElement): void {
  const started = video.play() as Promise<void> | undefined;
  started?.catch(() => {});
}

/**
 * Wires the correct playback source onto a shared <video> element, branching on
 * the backend's `recommended_mode` and `playable_direct`, and starts it playing. The element keeps driving its own controls
 * (play/pause/seek/timeupdate) for both modes, so the page's existing player UI
 * works unchanged — this hook only owns *what* is attached, not the chrome.
 *
 * Media URLs carry `?token=` because <video>/segment fetches can't set headers;
 * hls.js additionally attaches the Bearer header via xhrSetup. HLS segment URIs
 * are relative and are left untouched (the backend serves them off the playlist
 * path).
 */
/** Legacy's live-HLS retry budget (event.php:437–459). */
export const LIVE_HLS_MAX_RETRIES = 30;
/** 3 s for the first three retries, 5 s after that. */
export function liveRetryDelay(attempt: number): number {
  return attempt <= 3 ? 3000 : 5000;
}

export function useEventVideo(
  videoRef: React.RefObject<HTMLVideoElement | null>,
  eventId: number,
  info: EventVideoInfo | undefined,
  codec: PlaybackCodec = 'auto',
  /**
   * The event is still recording (no end time yet). Its playlist grows as
   * it goes and starts out with no fragments, so a fatal network error is
   * retried — legacy's live HLS retry — rather than taken as unsupported.
   */
  live = false,
): EventVideoResult {
  const { t } = useTranslation();
  const hlsRef = useRef<Hls | null>(null);
  // The event + container choice whose HLS session hit a fatal (almost
  // always undecodable-codec) error. Keyed so a new event — or the operator
  // forcing another container — starts clean without an effect resetting it.
  const [fatalKey, setFatalKey] = useState<string | null>(null);
  const key = `${eventId}:${codec}`;
  // Bumped to re-attach the playlist after a live retry's wait.
  const [attempt, setAttempt] = useState(0);
  const retries = useRef(0);
  useEffect(() => { retries.current = 0; }, [key]);

  const baseMode = useMemo(() => resolvePlaybackMode(info, codec), [info, codec]);
  const mode: EventPlaybackMode = fatalKey === key ? 'unsupported' : baseMode;
  const error = mode === 'unsupported'
    ? t('This video codec is not supported in this browser.')
    : null;

  useEffect(() => {
    const video = videoRef.current;
    // Forcing a container does not need /info; auto does, since that is what
    // the recommendation comes from.
    if (!video || (!info && codec === 'auto')) return;

    const destroy = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // Tear down any source carried over from a previous event/mode.
    destroy();
    video.removeAttribute('src');
    video.load();

    const token = getAuthToken() ?? undefined;

    // Direct progressive MP4 — native seeking works out of the box via Range.
    if (baseMode === 'direct') {
      video.src = getEventStreamUrl(eventId, token);
      autoplay(video);
      return destroy;
    }
    if (baseMode === 'unsupported') return destroy;

    // HLS branch (HEVC). hls.js handles it wherever the browser's MSE can
    // decode the codec; otherwise fall back to Safari's native HLS player.
    const playlistUrl = getEventPlaylistUrl(eventId, token);

    if (Hls.isSupported()) {
      const hls = new Hls({
        xhrSetup: (xhr) => {
          const tok = getAuthToken();
          if (tok) xhr.setRequestHeader('Authorization', `Bearer ${tok}`);
        },
      });
      hlsRef.current = hls;
      hls.attachMedia(video);
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        destroy();
        // A recording still in progress: an empty or not-yet-written
        // playlist is expected, so wait and load it again.
        if (live && data.type !== 'mediaError' && retries.current < LIVE_HLS_MAX_RETRIES) {
          retries.current += 1;
          retryTimer = setTimeout(() => setAttempt((n) => n + 1), liveRetryDelay(retries.current));
          return;
        }
        // Otherwise a fatal error is almost always "MSE can't decode this
        // codec" (HEVC in a software-only Chrome) — present it as
        // unsupported rather than a transient stream error.
        setFatalKey(key);
      });
      // play() before hls.js has attached its MediaSource would be aborted
      // by the attach, so wait for the playlist.
      hls.on(Hls.Events.MANIFEST_PARSED, () => autoplay(video));
      // Playing again resets the budget, as legacy's 'playing' handler does.
      const onPlaying = () => { retries.current = 0; };
      video.addEventListener('playing', onPlaying);
      hls.loadSource(playlistUrl);
      return () => {
        if (retryTimer) clearTimeout(retryTimer);
        video.removeEventListener('playing', onPlaying);
        destroy();
      };
    }

    // Safari native HLS. <video> can't send headers, so auth rides on
    // ?token=; relative segment URIs are resolved by the player against the
    // playlist URL and left as the backend wrote them.
    video.src = playlistUrl;
    autoplay(video);
    return destroy;
  }, [videoRef, eventId, info, baseMode, codec, key, live, attempt]);

  return { mode, error };
}
