import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { getOrientationStyle, isOrientationRotated } from '@/types';
import { stageVideoStyle } from '@/features/monitors/orientation';
import { useRefreshingSnapshot } from '@/hooks/useRefreshingSnapshot';
import { useWebRtcStream } from '@/hooks/useWebRtcStream';
import { useHlsStream } from '@/hooks/useHlsStream';
import { useViewingFps } from '@/features/monitors/useViewingFps';
import type { ZonePlayerResolved } from './useZonePlayer';

interface ZoneLiveViewProps {
  monitorId: number;
  player: ZonePlayerResolved;
  /** A still image the operator loaded for the object-size tool; wins over the stream. */
  stillUrl?: string | null;
  /** The view frame (rotation applied), which the parent box already has the shape of. */
  frame: { width: number; height: number };
  /**
   * The monitor's Orientation. Streams arrive unrotated (zm-api relays the
   * camera's own picture) and are turned onto the frame here; snapshots come
   * from ZoneMinder's captured image, which already has the orientation
   * applied — a ROTATE_90 camera's JPEG is portrait — so they are drawn as is.
   */
  orientation?: string | null;
  /** False freezes the stills: a picture nobody can see asks for nothing. */
  active?: boolean;
  /** Legacy's viewing fps, counted from the video; null for stills. */
  onViewingFps?: (fps: number | null) => void;
  /** The video could not be played. */
  onFailed?: () => void;
}

/**
 * Class and style that land an unrotated camera image on the view frame.
 * A 90°/270° camera is laid out at the swapped size and turned back onto
 * the box (`stageVideoStyle`); flips and 180° are a plain transform.
 */
function mediaLayout(frame: { width: number; height: number }, orientation: string | null | undefined): {
  className: string;
  style: CSSProperties | undefined;
} {
  if (isOrientationRotated(orientation)) {
    // Native size is the view frame swapped back.
    return {
      className: 'object-fill pointer-events-none',
      style: stageVideoStyle({ width: frame.height, height: frame.width, orientation }),
    };
  }
  return {
    className: 'absolute inset-0 w-full h-full object-fill pointer-events-none',
    style: getOrientationStyle(orientation),
  };
}

/**
 * The picture behind the zone polygon: the chosen player, or a still the
 * operator loaded to measure against. Fills its (aspect-ratio) parent.
 */
export function ZoneLiveView({ monitorId, player, stillUrl, frame, orientation, active = true, onViewingFps, onFailed }: ZoneLiveViewProps) {
  const { t } = useTranslation();
  const layout = mediaLayout(frame, orientation);
  // A loaded still is whatever the operator chose, shown as it is.
  if (stillUrl) {
    return (
      <img
        src={stillUrl}
        alt={t('Still image')}
        className="absolute inset-0 w-full h-full object-fill pointer-events-none"
        data-testid="zone-still"
      />
    );
  }
  if (player === 'stills') return <ZoneSnapshot monitorId={monitorId} frame={frame} orientation={orientation} layout={layout} active={active} />;
  return <ZoneVideo monitorId={monitorId} protocol={player} layout={layout} onViewingFps={onViewingFps} onFailed={onFailed} />;
}

type MediaLayout = ReturnType<typeof mediaLayout>;

function ZoneSnapshot({ monitorId, frame, orientation, layout, active }: {
  monitorId: number;
  frame: { width: number; height: number };
  orientation?: string | null;
  layout: MediaLayout;
  active: boolean;
}) {
  const { t } = useTranslation();
  const url = useRefreshingSnapshot(monitorId, active);
  // Oriented by ZoneMinder already, so drawn as it is — unless the image
  // that arrives is the raw sensor frame (older zm-api), which still needs
  // the turn the stream gets. Decided from the loaded image's own shape.
  const [raw, setRaw] = useState(false);
  if (!url) return null;
  return (
    <img
      src={url}
      alt={t('Monitor snapshot')}
      className={raw ? layout.className : 'absolute inset-0 w-full h-full object-fill pointer-events-none'}
      style={raw ? layout.style : undefined}
      onLoad={(e) => {
        const el = e.currentTarget;
        if (!isOrientationRotated(orientation) || !el.naturalWidth || !el.naturalHeight) return;
        const framePortrait = frame.height > frame.width;
        const imagePortrait = el.naturalHeight > el.naturalWidth;
        setRaw(framePortrait !== imagePortrait);
      }}
    />
  );
}

/**
 * Both stream hooks stay mounted, as on the watch page; only the chosen one
 * is started, and leaving (or switching) releases it without tearing down a
 * stream another view shares.
 */
function ZoneVideo({ monitorId, protocol, layout, onViewingFps, onFailed }: {
  monitorId: number;
  protocol: 'webrtc' | 'hls';
  layout: MediaLayout;
  onViewingFps?: (fps: number | null) => void;
  onFailed?: () => void;
}) {
  const webrtc = useWebRtcStream(monitorId);
  const hls = useHlsStream(monitorId);
  const active = protocol === 'webrtc' ? webrtc : hls;
  const idle = protocol === 'webrtc' ? hls : webrtc;
  // Pulled out up front: reading `active.videoRef` in JSX counts as a ref
  // read during render (react-hooks/refs).
  const { videoRef, start, pause } = active;
  const { pause: pauseIdle } = idle;

  useEffect(() => {
    pauseIdle();
    start();
    return () => pause();
  }, [start, pause, pauseIdle]);

  const fps = useViewingFps(videoRef, active.state === 'connected');
  useEffect(() => {
    onViewingFps?.(fps);
    return () => onViewingFps?.(null);
  }, [fps, onViewingFps]);
  const failed = active.state === 'failed';
  // A failure from before this view asked is not its own: starting tries again.
  const stale = useRef(failed);
  useEffect(() => {
    if (!failed) stale.current = false;
    else if (!stale.current) onFailed?.();
  }, [failed, onFailed]);

  return (
    <video
      ref={videoRef}
      muted
      autoPlay
      playsInline
      className={`${layout.className} bg-black`}
      style={layout.style}
      data-testid={`zone-video-${protocol}`}
    />
  );
}
