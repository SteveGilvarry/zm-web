import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { getEventStreamUrl, getEventThumbnailUrl } from '@/api/events';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';

/** Legacy waits a quarter of a second before animating (skin.js:1414). */
const HOVER_DELAY_MS = 250;
/** Aspect used until the still or the video has said what it is. */
const FALLBACK_SIZE = { width: 16, height: 9 };

/** Legacy's `calculateOverlayDimensions`: 60% of the window wide, at most 70% high. */
function popupSize(media: { width: number; height: number }) {
  const aspect = media.width / media.height;
  const width = Math.min(window.innerWidth * 0.6, window.innerHeight * 0.7 * aspect);
  return { width: Math.round(width), height: Math.round(width / aspect) };
}

/**
 * An events-list thumbnail. Resting the pointer on it opens a large popup
 * that plays the event, the way `thumbnail_onmouseover` does in ZoneMinder
 * 1.39 (`skin.js`), gated on the same `ZM_WEB_ANIMATE_THUMBS` option.
 *
 * Legacy picks the best source it can reach: a live stream, the event's HLS
 * playlist, then its MP4. zm-api serves the last of those
 * (`/events/{id}/stream/video.mp4`), so that is what plays. The still stays
 * behind it, and is what the popup shows for an event with no saved video.
 */
export function EventThumbnail({
  eventId, token, width, animate = false, startTime, decorative = false, className = 'inline-block h-auto max-w-none', style,
}: {
  eventId: number;
  token?: string | null;
  /** Px; leave out when `className` sizes the image. */
  width?: number;
  animate?: boolean;
  /** The event's start, for the clock under the popup. */
  startTime?: string | null;
  /** The surrounding link or row already names the event. */
  decorative?: boolean;
  className?: string;
  /** The monitor's rotation, applied to the still. */
  style?: CSSProperties;
}) {
  const { t } = useTranslation();
  const [still, setStill] = useState<{ width: number; height: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);

  const src = getEventThumbnailUrl(eventId, token ?? undefined);
  return (
    <>
      <img
        src={src}
        alt={decorative ? '' : t('Thumbnail for event {{id}}', { id: eventId })}
        width={width}
        style={{ width, ...style }}
        className={className}
        loading="lazy"
        data-testid={`event-thumb-${eventId}`}
        onError={(ev) => { ev.currentTarget.style.visibility = 'hidden'; }}
        onMouseEnter={animate ? (ev) => {
          const { naturalWidth, naturalHeight } = ev.currentTarget;
          cancel();
          timer.current = setTimeout(
            () => setStill(naturalWidth && naturalHeight ? { width: naturalWidth, height: naturalHeight } : FALLBACK_SIZE),
            HOVER_DELAY_MS,
          );
        } : undefined}
        onMouseLeave={animate ? () => { cancel(); setStill(null); } : undefined}
      />
      {still && (
        <EventPopup eventId={eventId} token={token} stillSrc={src} stillSize={still} stillStyle={style} startTime={startTime} />
      )}
    </>
  );
}

/**
 * Legacy's `#thumb-overlay`: centred on the window and blind to the pointer,
 * so the thumbnail under it still sees the pointer leave. It repeats what the
 * event's own page plays, so assistive technology skips it.
 */
function EventPopup({ eventId, token, stillSrc, stillSize, stillStyle, startTime }: {
  eventId: number;
  token?: string | null;
  stillSrc: string;
  stillSize: { width: number; height: number };
  stillStyle?: CSSProperties;
  startTime?: string | null;
}) {
  const { formatDateTime } = useDateTimeFormat();
  // A camera mounted on its side: the still is turned a quarter, so the frame
  // takes its sides the other way round and the still fills it once turned.
  const turned = /rotate\((90|270)deg\)/.test(String(stillStyle?.transform ?? ''));
  const [media, setMedia] = useState(turned ? { width: stillSize.height, height: stillSize.width } : stillSize);
  const [failed, setFailed] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const startMs = startTime ? Date.parse(startTime) : NaN;
  const frame = popupSize(media);

  return createPortal(
    <div
      aria-hidden
      data-testid={`event-thumb-popup-${eventId}`}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 pointer-events-none"
    >
      <div className="relative overflow-hidden rounded bg-black shadow-2xl" style={frame}>
        <img
          src={stillSrc}
          alt=""
          className="absolute max-w-none object-contain"
          style={turned
            ? {
              ...stillStyle, width: frame.height, height: frame.width,
              left: (frame.width - frame.height) / 2, top: (frame.height - frame.width) / 2,
            }
            : { ...stillStyle, ...frame, left: 0, top: 0 }}
        />
        {!failed && (
          <video
            src={getEventStreamUrl(eventId, token ?? undefined)}
            className="absolute inset-0 w-full h-full object-contain"
            autoPlay
            muted
            loop
            playsInline
            data-testid={`event-thumb-video-${eventId}`}
            onLoadedMetadata={(ev) => {
              const { videoWidth, videoHeight } = ev.currentTarget;
              if (videoWidth && videoHeight) setMedia({ width: videoWidth, height: videoHeight });
            }}
            onTimeUpdate={(ev) => setSeconds(Math.floor(ev.currentTarget.currentTime))}
            onError={() => setFailed(true)}
          />
        )}
      </div>
      {!Number.isNaN(startMs) && (
        <div className="rounded bg-black/85 px-4 py-2 font-mono text-base tabular-nums text-white">
          {formatDateTime(new Date(startMs + seconds * 1000).toISOString())}
        </div>
      )}
    </div>,
    // A list in fullscreen paints over everything outside its own element.
    document.fullscreenElement ?? document.body,
  );
}
