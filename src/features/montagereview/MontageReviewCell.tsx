import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { frameAtTime } from '@/features/events/frameSeek';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Download, Minus, Plus, Video } from 'lucide-react';
import { useReviewEvents, findEventAt, DEFAULT_REVIEW_FILTERS, type ReviewEventFilters } from './useReviewEvents';
import { playbackRateFor } from './useReviewClock';
import { getEventVideoUrl } from '@/api/events';
import { getAuthToken } from '@/api/client';
import { displayDimensions, stageVideoClass, stageVideoStyle } from '@/features/monitors/orientation';
import { clsx } from 'clsx';
import type { Monitor } from '@/types';

interface MontageReviewCellProps {
  monitor: Monitor;
  currentTime: Date;
  rangeStart: Date;
  rangeEnd: Date;
  isPlaying: boolean;
  speed: number;
  /** Archived / Tags / Notes filters from the toolbar. */
  filters?: ReviewEventFilters;
  /**
   * Fill the parent instead of holding a 16:9 shape — the fitted wall sizes
   * every cell itself, so the cell must take the height it is given.
   */
  fill?: boolean;
  /**
   * Legacy `clickMonitor`: the top-left quarter zooms in by 15 %, the
   * top-right quarter back out. Modern draws them as buttons too. Without a
   * handler the corners behave like the rest of the cell.
   */
  onZoom?: (factor: number) => void;
  /**
   * `classic` draws the cell as legacy's canvas does: a bare black box with
   * the `+` / `-` corner marks at a tenth of its size and "No Event" written
   * across it, no name or event badges (the wrapper's title carries the
   * name; the event opens on click). `modern` (default) keeps the overlays.
   */
  variant?: 'modern' | 'classic';
}

const zoomButtonClass = 'z-10 p-1 rounded bg-black/60 text-white hover:bg-black/80 transition-colors';

/** Legacy `clickMonitor`: ±15 % per corner click. */
export const REVIEW_ZOOM_STEP = 1.15;

/**
 * One monitor's tile in the Review grid. Renders the past-event MP4 currently
 * spanning the master playhead, or an explicit "No Event" placeholder when
 * the monitor didn't record at that moment.
 *
 * Each cell syncs to the master clock: video.currentTime is set to the
 * offset within the current event whenever the playhead drifts >1 s from
 * what the video is doing on its own. Play/pause/playbackRate follow the
 * master state. Re-seeking happens only when needed to avoid stutter.
 */
export function MontageReviewCell({
  monitor,
  currentTime,
  rangeStart,
  rangeEnd,
  isPlaying,
  speed,
  filters = DEFAULT_REVIEW_FILTERS,
  fill = false,
  onZoom,
  variant = 'modern',
}: MontageReviewCellProps) {
  const classic = variant === 'classic';
  const { t } = useTranslation();
  const navigate = useNavigate();
  const router = useRouter();
  const { events, isLoading } = useReviewEvents(monitor.id, rangeStart, rangeEnd, filters);
  const currentEvent = findEventAt(events, currentTime);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  // What the decoder produced. ZoneMinder writes the camera's orientation
  // into the recording (`zm_videostore.cpp` sets the stream's display
  // matrix for passthrough, and rotates the frames themselves otherwise), so
  // a Rotate90 event plays back upright on its own: Chromium reports
  // `videoWidth`/`videoHeight` portrait. Turning it again by CSS is what laid
  // the picture on its side inside a correctly portrait cell.
  const [decoded, setDecoded] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const note = () => {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setDecoded((prev) =>
          prev && prev.w === el.videoWidth && prev.h === el.videoHeight
            ? prev
            : { w: el.videoWidth, h: el.videoHeight },
        );
      }
    };
    note();
    el.addEventListener('loadedmetadata', note);
    el.addEventListener('resize', note);
    return () => {
      el.removeEventListener('loadedmetadata', note);
      el.removeEventListener('resize', note);
    };
  }, [currentEvent?.id]);

  // Sync to the master clock — only re-seek when the drift would be visible.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !currentEvent || !currentEvent.start_date_time) return;
    const eventStart = Date.parse(currentEvent.start_date_time);
    if (isNaN(eventStart)) return;
    const targetSec = (currentTime.getTime() - eventStart) / 1000;
    if (Number.isFinite(targetSec) && Math.abs(v.currentTime - targetSec) > 1) {
      try { v.currentTime = Math.max(0, targetSec); } catch { /* ignore */ }
    }
  }, [currentTime, currentEvent]);

  // Match master play state.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !currentEvent) return;
    // Above ~16× the browser refuses to decode, so the cell stops playing
    // faster and the clock's seeks step it through the event instead.
    v.playbackRate = playbackRateFor(speed) || 1;
    if (isPlaying) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [isPlaying, speed, currentEvent]);

  // Legacy `clickMonitor` + `showOneMonitor`: the two top corners zoom the
  // one monitor, anything else opens what is under the playhead — the event
  // if the monitor was recording, its Watch page otherwise. Ctrl/⌘ opens a
  // new tab.
  // Legacy hands the frame under the playhead along (`montagereview.js:1179`).
  const fid = currentEvent ? frameAtTime(currentEvent, currentTime) : undefined;
  const target = currentEvent
    ? { to: '/events/$eventId' as const, params: { eventId: String(currentEvent.id) }, ...(fid && fid > 1 ? { search: { fid } } : {}) }
    : { to: '/monitors/$monitorId' as const, params: { monitorId: String(monitor.id) } };

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    // The #id link and the download icon are their own targets.
    if ((e.target as HTMLElement).closest('a,button')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (onZoom && rect.width > 0 && y < rect.height / 4) {
      if (x < rect.width / 4) { onZoom(REVIEW_ZOOM_STEP); return; }
      if (x > (rect.width * 3) / 4) { onZoom(1 / REVIEW_ZOOM_STEP); return; }
    }
    if (e.ctrlKey || e.metaKey) {
      window.open(router.buildLocation(target).href, '_blank', 'noopener');
      return;
    }
    void navigate(target);
  };

  // The corners hold the zoom marks, so the name and event badges move to
  // the bottom edge.
  const overlayEdge = onZoom ? 'bottom-1.5' : 'top-1.5';

  const token = getAuthToken();
  // The box takes the camera's displayed shape, so a Rotate90 monitor gets a
  // portrait cell. A `fill` cell leaves the shape to its parent, which sized
  // it the same way. The <video> fills the box as decoded; only a decoder
  // that ignored the rotation (a landscape frame in a portrait cell) gets the
  // swap-and-turn treatment the Watch stage gives its raw live stream.
  const dims = displayDimensions(monitor);
  const decodedUpright =
    decoded == null || decoded.w === decoded.h || (decoded.w < decoded.h) === (dims.width < dims.height);
  const turnVideo = dims.rotated && !decodedUpright;
  // Legacy `imagedone` / `writeText`: the marks are a tenth of the canvas's
  // longer side, the placeholder text 15 % of its width.
  const classicBox: CSSProperties | undefined = classic ? { containerType: 'size' } : undefined;
  const downloadHref = currentEvent
    ? getEventVideoUrl(currentEvent.id, token ?? undefined)
    : null;

  return (
    <div
      dir="ltr"
      className={clsx(
        'relative overflow-hidden cursor-pointer',
        classic ? 'bg-black' : 'bg-bg-sunken',
        fill && 'w-full h-full',
      )}
      style={{ ...classicBox, ...(fill ? undefined : { aspectRatio: `${dims.width} / ${dims.height}` }) }}
      onClick={handleClick}
      data-testid={`review-cell-${monitor.id}`}
    >
      {onZoom && classic && (
        <>
          {/* White, inverted against the picture, as legacy's canvas draws them. */}
          <span
            aria-hidden
            data-testid={`review-zoom-in-${monitor.id}`}
            className="absolute z-10 font-semibold leading-none text-white mix-blend-difference pointer-events-none select-none top-[0.2em] start-[0.2em] text-[length:max(10cqw,10cqh)]"
          >
            +
          </span>
          <span
            aria-hidden
            data-testid={`review-zoom-out-${monitor.id}`}
            className="absolute z-10 font-semibold leading-none text-white mix-blend-difference pointer-events-none select-none top-[0.2em] end-[0.2em] text-[length:max(10cqw,10cqh)]"
          >
            -
          </span>
        </>
      )}
      {onZoom && !classic && (
        <>
          <button
            type="button"
            onClick={() => onZoom(REVIEW_ZOOM_STEP)}
            aria-label={t('Enlarge {{name}}', { name: monitor.name })}
            title={t('Enlarge')}
            data-testid={`review-zoom-in-${monitor.id}`}
            className={`absolute top-1.5 start-1.5 ${zoomButtonClass}`}
          >
            <Plus size={12} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onZoom(1 / REVIEW_ZOOM_STEP)}
            aria-label={t('Shrink {{name}}', { name: monitor.name })}
            title={t('Shrink')}
            data-testid={`review-zoom-out-${monitor.id}`}
            className={`absolute top-1.5 end-1.5 ${zoomButtonClass}`}
          >
            <Minus size={12} aria-hidden />
          </button>
        </>
      )}

      {/* Monitor name overlay. Legacy's canvas carries the name only as its
          title; the timeline row is where it is read. */}
      {!classic && (
        <div className={`absolute ${overlayEdge} start-1.5 z-10 px-1.5 py-0.5 rounded bg-black/60`}>
          <span className="text-xs font-medium text-white">{monitor.name}</span>
        </div>
      )}

      {currentEvent ? (
        <>
          <video
            ref={videoRef}
            key={currentEvent.id}
            src={getEventVideoUrl(currentEvent.id, token ?? undefined)}
            className={turnVideo ? stageVideoClass(monitor) : 'w-full h-full object-contain bg-black'}
            style={turnVideo ? stageVideoStyle(monitor) : undefined}
            muted
            playsInline
            preload="auto"
          />
          {/* Download + event info */}
          {!classic && (
          <div className={`absolute ${overlayEdge} end-1.5 z-10 flex items-center gap-1`}>
            <Link
              to="/events/$eventId"
              params={{ eventId: String(currentEvent.id) }}
              className="px-1.5 py-0.5 rounded bg-black/60 text-white text-xs font-mono tabular-nums hover:bg-black/80 transition-colors"
              title={t('Open event detail')}
            >
              #{currentEvent.id}
            </Link>
            {downloadHref && (
              <a
                href={downloadHref}
                download
                className="p-1 rounded bg-black/60 text-white hover:bg-black/80 transition-colors"
                title={t("Download this event's video")}
              >
                <Download size={12} />
              </a>
            )}
          </div>
          )}
        </>
      ) : classic ? (
        <div className="absolute inset-0 flex items-center justify-center text-white font-semibold whitespace-nowrap">
          {isLoading ? (
            <span className="text-xs">{t('Loading…')}</span>
          ) : (
            <span className="text-[length:15cqw]">{t('No Event')}</span>
          )}
        </div>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-fg-faint">
          {isLoading ? (
            <span className="text-xs">{t('Loading…')}</span>
          ) : (
            <div className="flex flex-col items-center gap-1">
              <Video size={28} className="opacity-50" />
              <span className="text-xs">
                {t('No Event')}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
