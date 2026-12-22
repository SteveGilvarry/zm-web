import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { getEventFrameImageUrl, type EventFrameRef } from '@/api/frames';
import { useZmConfig } from '@/features/config/useZmConfig';
import { useAuthStore } from '@/stores/auth';

/**
 * The two stills legacy puts under the event stats table (`event.php:313-334`):
 * the first alarmed frame and the frame with the most motion. ZoneMinder names
 * them itself, so the client passes `fid=alarm` / `fid=snapshot` straight
 * through rather than picking a frame.
 *
 * Legacy tests for the file on disk before drawing the `<img>`; over HTTP the
 * equivalent is letting the request 404 and dropping the figure, which is what
 * happens for every event on an install that records video only, and for
 * `alarm` on any event with no alarm frame. zm-api answers `fid=alarm` with
 * another frame when there is no alarm still, so an event that counts no alarm
 * frames is not asked for one. When neither loads the block renders nothing.
 *
 * A click opens the still over the page (legacy's GLightbox viewer, #5352);
 * Ctrl / Cmd-click still follows the link to the image.
 *
 * The third still, `objdetect`, is deliberately left out.
 */
const KEY_FRAMES: ReadonlyArray<{ fid: Extract<EventFrameRef, string>; }> = [
  { fid: 'alarm' },
  { fid: 'snapshot' },
];

export function EventKeyFrames({ eventId, alarmFrames, onOpenChange, className }: {
  eventId: number;
  /** The event's `alarm_frames`. */
  alarmFrames: number;
  /** A still was opened over the page, or closed again. */
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const { accessToken } = useAuthStore();
  const configWidth = useZmConfig('ZM_WEB_LIST_THUMB_WIDTH', 48);
  const width = configWidth > 0 ? configWidth : 48;
  const [failed, setFailed] = useState<string[]>([]);

  const [open, setOpen] = useState<string | null>(null);

  const shown = KEY_FRAMES.filter((f) => !failed.includes(f.fid) && (f.fid !== 'alarm' || alarmFrames > 0));
  if (shown.length === 0) return null;

  const label = (fid: string) =>
    fid === 'alarm' ? t('First alarmed frame') : t('Frame with the most motion');

  return (
    <div className={clsx('flex flex-wrap gap-2', className)} data-testid="event-key-frames">
      {shown.map(({ fid }) => (
        <a
          key={fid}
          href={getEventFrameImageUrl(eventId, fid, accessToken)}
          target="_blank"
          rel="noreferrer"
          title={label(fid)}
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) return;
            e.preventDefault();
            setOpen(fid);
            onOpenChange?.(true);
          }}
        >
          <img
            src={getEventFrameImageUrl(eventId, fid, accessToken)}
            alt={label(fid)}
            width={width}
            style={{ width }}
            loading="lazy"
            data-testid={`event-frame-${fid}`}
            onError={() => setFailed((prev) => (prev.includes(fid) ? prev : [...prev, fid]))}
            className="block h-auto max-w-none rounded-sm"
          />
        </a>
      ))}
      {open && (
        <StillViewer
          stills={shown.map(({ fid }) => ({ fid, label: label(fid), src: getEventFrameImageUrl(eventId, fid, accessToken) }))}
          open={open}
          onOpen={setOpen}
          onClose={() => { setOpen(null); onOpenChange?.(false); }}
        />
      )}
    </div>
  );
}

/** One still at full size over the page; ← / → and the two buttons walk the set. */
function StillViewer({ stills, open, onOpen, onClose }: {
  stills: Array<{ fid: string; label: string; src: string }>;
  open: string;
  onOpen: (fid: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const at = Math.max(0, stills.findIndex((s) => s.fid === open));
  const prev = stills[at - 1]?.fid;
  const next = stills[at + 1]?.fid;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const to = e.key === 'ArrowLeft' ? prev : e.key === 'ArrowRight' ? next : undefined;
      if (to) onOpen(to);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [prev, next, onOpen]);

  const still = stills[at];
  return (
    <Modal isOpen onClose={onClose} title={still.label} size="full">
      <div dir="ltr" className="flex items-center justify-center gap-2">
        {stills.length > 1 && (
          <Button variant="ghost" size="sm" icon disabled={!prev} onClick={() => prev && onOpen(prev)} aria-label={t('Previous image')}>
            <ChevronLeft size={18} aria-hidden />
          </Button>
        )}
        <img src={still.src} alt={still.label} data-testid="event-still-full" className="min-w-0 max-h-[80vh] object-contain" />
        {stills.length > 1 && (
          <Button variant="ghost" size="sm" icon disabled={!next} onClick={() => next && onOpen(next)} aria-label={t('Next image')}>
            <ChevronRight size={18} aria-hidden />
          </Button>
        )}
      </div>
    </Modal>
  );
}
