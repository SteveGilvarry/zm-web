import type { MouseEvent, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import type { ZmEvent } from '@/types';
import type { EventsColumnKey } from '@/stores/eventsColumns';
import { formatDuration } from '@/features/events/duration';
import { EventCauseCell } from '@/features/events/EventCauseCell';
import { EventThumbnail } from '@/features/events/EventThumbnail';
import { maxScoreFrameParams } from '@/features/events/maxScoreLink';

/**
 * The watch page's events table in the modern skin: legacy `#eventList`
 * (watch.php:534-580), the newest events of one monitor with no pager or
 * sorting, a delete per row, and links to the event, its frames and its
 * max-score frame.
 *
 * The events list's `EventsTable` reads its columns from the events-list
 * store and has neither delete nor frames links, so the watch page has its
 * own table with the watch column set (`WATCH_EVENT_COLUMNS`).
 *
 * An event still being written ("New Event", no end time) is marked with
 * the recording colour on its first cell, as legacy's `recent` row class
 * (watch.js:874) marks it.
 */
interface WatchEventsTableProps {
  events: ZmEvent[];
  /** Visible watch columns, in legacy order. */
  columns: EventsColumnKey[];
  /** Times as the modern events list shows them. */
  formatTime: (iso: string) => string;
  /** Trash per row; absent for a user without Events Edit. */
  onDelete?: (id: number, skipConfirm: boolean) => void;
  showThumbs: boolean;
  thumbWidth: number;
  animateThumbs: boolean;
  token: string | null;
  /** Names the table for assistive tech. */
  labelledBy: string;
}

const NUMERIC: ReadonlySet<EventsColumnKey> = new Set([
  'id', 'duration', 'frames', 'alarm_frames', 'avg_score', 'max_score',
]);

/** Sentence-case headers (docs/DESIGN.md), keyed like the column store. */
function useWatchColumnLabels(): Partial<Record<EventsColumnKey, string>> {
  const { t } = useTranslation();
  return {
    id: t('Id'),
    name: t('Name'),
    cause: t('Cause'),
    tags: t('Tags'),
    notes: t('Notes'),
    time: t('Start'),
    end: t('End'),
    duration: t('Duration'),
    frames: t('Frames'),
    alarm_frames: t('Alarm frames'),
    avg_score: t('Avg score'),
    max_score: t('Max score'),
  };
}

/** Legacy's test for the row still recording, plus the missing end time. */
function isEventInProgress(e: Pick<ZmEvent, 'name' | 'end_date_time'>): boolean {
  return e.name === 'New Event' || !e.end_date_time;
}

export function WatchEventsTable({
  events, columns, formatTime, onDelete, showThumbs, thumbWidth, animateThumbs, token, labelledBy,
}: WatchEventsTableProps) {
  const { t } = useTranslation();
  const labels = useWatchColumnLabels();
  const link = 'hover:text-accent transition-colors';

  const cell = (e: ZmEvent, key: EventsColumnKey): ReactNode => {
    const eventLink = { to: '/events/$eventId' as const, params: { eventId: String(e.id) } };
    const framesLink = { to: '/events/$eventId/frames' as const, params: { eventId: String(e.id) } };
    switch (key) {
      case 'id':
        return <Link {...eventLink} className={link}>{e.id}</Link>;
      case 'name':
        return <Link {...eventLink} className={clsx(link, 'text-fg')}>{e.name}</Link>;
      case 'cause':
        // Notes have their own column here unless the operator hid it.
        return <EventCauseCell event={e} tone="modern" showNotes={!columns.includes('notes')} />;
      case 'tags':
        return (e.tags ?? []).map((tag) => tag.name).join(', ');
      case 'notes':
        return e.notes ?? '';
      case 'time':
        return e.start_date_time ? formatTime(e.start_date_time) : '';
      case 'end':
        return e.end_date_time ? formatTime(e.end_date_time) : '';
      case 'duration':
        return formatDuration(e.length);
      case 'frames':
        return <Link {...framesLink} className={link}>{e.frames ?? 0}</Link>;
      case 'alarm_frames':
        return <Link {...framesLink} className={link}>{e.alarm_frames ?? 0}</Link>;
      case 'avg_score':
        return e.avg_score ?? 0;
      case 'max_score':
        return (
          <Link
            to="/events/$eventId/frames/$frameId"
            params={maxScoreFrameParams(e)}
            className={link}
            title={t('Open the frame with the max score')}
          >
            {e.max_score ?? 0}
          </Link>
        );
      default:
        return null;
    }
  };

  const tdClass = (key: EventsColumnKey) => clsx(
    'px-3 py-1',
    NUMERIC.has(key) && 'font-mono tabular-nums text-fg-muted text-end',
    (key === 'time' || key === 'end') && 'font-mono tabular-nums text-fg-muted whitespace-nowrap',
    key === 'name' && 'whitespace-nowrap',
    (key === 'cause' || key === 'tags' || key === 'notes') && 'text-fg-muted max-w-[18rem]',
  );

  return (
    <table className="w-full text-sm" aria-labelledby={labelledBy}>
      <thead className="sticky top-0 z-10 bg-surface border-b border-border-subtle">
        <tr>
          {onDelete && (
            <th scope="col" className="w-9 px-3 py-2 text-xs font-medium text-fg-dim text-start">{t('Delete')}</th>
          )}
          {columns.map((key) => (
            <th
              key={key}
              scope="col"
              className={clsx(
                'px-3 py-2 text-xs font-medium text-fg-dim whitespace-nowrap',
                NUMERIC.has(key) ? 'text-end' : 'text-start',
              )}
            >
              {labels[key] ?? key}
            </th>
          ))}
          {showThumbs && (
            <th scope="col" className="px-3 py-2 text-xs font-medium text-fg-dim text-start">{t('Thumbnail')}</th>
          )}
        </tr>
      </thead>
      <tbody>
        {events.map((e) => {
          const live = isEventInProgress(e);
          return (
            <tr
              key={e.id}
              data-in-progress={live ? 'true' : undefined}
              className="border-b border-border-subtle last:border-0 hover:bg-surface-2 transition-colors"
            >
              {onDelete && (
                <td className={clsx('px-3 py-1', live && 'border-s-2 border-s-recording')}>
                  <button
                    type="button"
                    onClick={(ev: MouseEvent<HTMLButtonElement>) => onDelete(e.id, ev.shiftKey)}
                    aria-label={t('Delete event {{id}}', { id: e.id })}
                    title={t('Delete (shift+click skips the confirmation)')}
                    className="inline-flex p-1 rounded text-fg-dim hover:text-danger hover:bg-surface-3 transition-colors"
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </td>
              )}
              {columns.map((key, i) => (
                <td
                  key={key}
                  className={clsx(tdClass(key), !onDelete && i === 0 && live && 'border-s-2 border-s-recording')}
                >
                  {cell(e, key)}
                  {key === 'name' && live && (
                    <span className="ms-2 inline-flex items-center gap-1 text-xs text-recording">
                      <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-recording" />
                      {t('In progress')}
                    </span>
                  )}
                </td>
              ))}
              {showThumbs && (
                <td className="px-3 py-1">
                  <Link
                    to="/events/$eventId"
                    params={{ eventId: String(e.id) }}
                    aria-label={t('Event {{id}}', { id: e.id })}
                    className="block"
                  >
                    <EventThumbnail eventId={e.id} token={token ?? undefined} width={thumbWidth} animate={animateThumbs} />
                  </Link>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
