import type { MouseEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import type { ZmEvent } from '@/types';
import { useEventsColumnsStore, EVENTS_COLUMNS, type EventsColumnKey } from '@/stores/eventsColumns';
export { WATCH_EVENT_COLUMNS } from '@/stores/eventsColumns';
import {
  type EventSortField,
  type SortDirection,
} from '@/api/events';
import { humanFilesize } from '@/lib/format';
import { ClassicTable, ClassicTbody, ClassicTd, ClassicTh, ClassicThead } from '@/skins/classic/components/events/primitives';
import { classicLink } from '@/skins/classic/components/events/styles';
import { useLegacyDateTimeFormat } from '@/features/config/useLegacyDateTimeFormat';
import { useZmConfig } from '@/features/config/useZmConfig';
import { EventCauseCell, EventNotesCell } from './EventCauseCell';
import { EventThumbnail } from './EventThumbnail';
import { formatDurationHms, sumEventDurations, sumEventDiskSpace } from './duration';
import { useEventsColumnLabels } from './columnLabels';
import { COLUMN_SORT_FIELD } from './sortColumns';
import { maxScoreFrameParams } from './maxScoreLink';
import type { EventNavSearch } from './eventsSearch';
import { rowClickHandlers } from './rowClick';

interface ClassicEventsTableProps {
  events: ZmEvent[];
  monitorLookup: Record<number, string>;
  /** `/storage` name for an event's `storage_id` (0 → Default). */
  storageName?: (storageId: number) => string;
  selectedIds: Set<number>;
  onToggleSelected: (id: number) => void;
  /** Select / deselect every row on the page (header checkbox). */
  onSetSelected?: (ids: number[], selected: boolean) => void;
  /** Auth token for the thumbnail column. */
  token?: string | null;
  /** Active server-side sort; headers of sortable columns become buttons. */
  sortField?: EventSortField;
  sortDir?: SortDirection;
  onSort?: (field: EventSortField) => void;
  /** `ZM_WEB_LIST_THUMBS`: leading thumbnail column. */
  showThumbs?: boolean;
  /** `ZM_WEB_LIST_THUMB_WIDTH`, px. */
  thumbWidth?: number;
  /**
   * Fixed column set, in order. Bypasses the operator's column-visibility
   * store — the legacy watch page has its own table shape (`WATCH_EVENT_COLUMNS`).
   */
  columns?: EventsColumnKey[];
  /** Thumbnail as the last column (legacy watch) instead of the first (legacy events). */
  thumbsAtEnd?: boolean;
  /**
   * Per-row trash icon in place of the selection checkbox (legacy watch
   * table's `Delete` column). `shiftKey` is passed on: legacy skips the
   * confirmation on shift+click.
   */
  onDeleteRow?: (id: number, shiftKey: boolean) => void;
  /**
   * Draws the Delete column's trash icons disabled with this title (a user
   * who can view events but not edit them).
   */
  deleteDisabledReason?: string;
  /**
   * List context carried on every event link, so Prev / Next on the detail
   * page walk this list in this order (legacy `filterQuery` + `sortQuery`).
   */
  detailSearch?: EventNavSearch;
  /** The totals row under Duration and DiskSpace (the watch table has none). */
  showFooter?: boolean;
  /** watch.js: rows still named "New Event" get the `recent` highlight. */
  highlightNew?: boolean;
  /**
   * Footer sums when the caller has them for the whole result (legacy
   * `footerData`, ajax/events.php:403); without them the footer sums the rows.
   */
  totals?: { duration: number; disk: number };
  /** Double-click on a row opens the event (legacy events.js `dbl-click-row`). */
  onOpenEvent?: (id: number) => void;
}

const NUMERIC: ReadonlySet<EventsColumnKey> = new Set([
  'duration', 'frames', 'alarm_frames', 'tot_score', 'avg_score', 'max_score', 'disk_space',
]);

/**
 * Legacy `?view=events` table: the same columns in the same order as
 * ZoneMinder 1.39 (Thumbnail, Id, Name, Archived, Emailed, Monitor, Cause, Tags,
 * Start Time, End Time, Duration, Frames, Alarm Frames, Total/Avg/Max Score,
 * Storage, DiskSpace), cell deep-links (Id/Name/Monitor → event,
 * Frames/Alarm Frames/Max Score → frames view), and the footer totals row.
 * Column visibility comes from `useEventsColumnsStore` (persisted, like the
 * legacy `zmEventsTable` cookie).
 */
export function ClassicEventsTable({
  events, monitorLookup, storageName, selectedIds, onToggleSelected, onSetSelected, token,
  sortField, sortDir = 'asc', onSort, showThumbs = false, thumbWidth = 48, columns, thumbsAtEnd = false, onDeleteRow, deleteDisabledReason,
  detailSearch, showFooter = true, highlightNew = false, totals, onOpenEvent,
}: ClassicEventsTableProps) {
  const { t } = useTranslation();
  const labels = useEventsColumnLabels();
  // ZoneMinder's own date/time patterns and server zone (see useDateTimeFormat).
  const { formatDateTime } = useLegacyDateTimeFormat();
  const fmtTime = (iso: string | null | undefined) => (iso ? formatDateTime(iso) || '—' : '—');
  const hidden = useEventsColumnsStore((s) => s.hidden);
  // `ZM_WEB_ANIMATE_THUMBS` — hovering opens a popup that plays the event, as in 1.39.
  const animateThumbs = useZmConfig('ZM_WEB_ANIMATE_THUMBS', true);
  const visible: EventsColumnKey[] = columns ?? EVENTS_COLUMNS.map((c) => c.key).filter((k) => !hidden.includes(k));
  const thumbsFirst = showThumbs && !thumbsAtEnd;
  const thumbsLast = showThumbs && thumbsAtEnd;

  const ids = events.map((e) => e.id);
  const allSelected = ids.length > 0 && ids.every((id) => selectedIds.has(id));
  const toggleAll = () => {
    if (onSetSelected) onSetSelected(ids, !allSelected);
    else ids.filter((id) => allSelected || !selectedIds.has(id)).forEach(onToggleSelected);
  };

  const totalDurationSec = totals?.duration ?? sumEventDurations(events);
  const totalDiskSpace = totals?.disk ?? sumEventDiskSpace(events);

  const cell = (e: ZmEvent, key: EventsColumnKey) => {
    const eventLink = { to: '/events/$eventId' as const, params: { eventId: String(e.id) }, search: detailSearch };
    const framesLink = { to: '/events/$eventId/frames' as const, params: { eventId: String(e.id) } };
    switch (key) {
      case 'id':
        return <Link {...eventLink} className={classicLink}>{e.id}</Link>;
      case 'name':
        // Legacy prints "Archived"/"Emailed" in small muted type under the
        // name as well as in their own columns (events.js:97).
        return (
          <>
            <Link {...eventLink} className={classicLink}>{e.name}</Link>
            {(e.archived === 1 || e.emailed === 1) && (
              <div className="text-xs text-zinc-500">
                {[e.archived === 1 ? t('Archived') : null, e.emailed === 1 ? t('Emailed') : null]
                  .filter(Boolean)
                  .join(' ')}
              </div>
            )}
          </>
        );
      case 'archived':
        return e.archived === 1 ? t('Yes') : t('No');
      case 'emailed':
        return e.emailed === 1 ? t('Yes') : t('No');
      case 'monitor':
        // Legacy links the monitor name to the *event*, not to the watch
        // page (events.js:99).
        return (
          <Link {...eventLink} className={classicLink}>
            {monitorLookup[e.monitor_id] ?? t('Monitor {{id}}', { id: e.monitor_id })}
          </Link>
        );
      case 'cause':
        // The watch table has a Notes column, so the cause does not repeat them.
        return <EventCauseCell event={e} showNotes={!visible.includes('notes')} />;
      case 'tags':
        return (e.tags ?? []).map((tag) => tag.name).join(', ');
      case 'time':
        return fmtTime(e.start_date_time);
      case 'end':
        return fmtTime(e.end_date_time);
      case 'duration':
        return formatDurationHms(e.length);
      case 'frames':
        return <Link {...framesLink} className={classicLink}>{e.frames ?? 0}</Link>;
      case 'alarm_frames':
        return <Link {...framesLink} className={classicLink}>{e.alarm_frames ?? 0}</Link>;
      case 'tot_score':
        return e.tot_score ?? 0;
      case 'avg_score':
        return e.avg_score ?? 0;
      case 'max_score':
        // Legacy links Max to the max-score frame (events.js:108).
        return <Link to="/events/$eventId/frames/$frameId" params={maxScoreFrameParams(e)} className={classicLink}>{e.max_score ?? 0}</Link>;
      case 'storage':
        // Legacy links Storage and DiskSpace to the event too (events.js:110-111).
        return <Link {...eventLink} className={classicLink}>{storageName ? storageName(e.storage_id) : String(e.storage_id)}</Link>;
      case 'disk_space':
        return e.disk_space != null ? <Link {...eventLink} className={classicLink}>{humanFilesize(e.disk_space)}</Link> : '—';
      case 'notes':
        return <EventNotesCell event={e} />;
    }
  };

  const thumbCell = (e: ZmEvent) => (
    <ClassicTd center className="colThumbnail">
      <Link
        to="/events/$eventId"
        params={{ eventId: String(e.id) }}
        search={detailSearch}
        // Named here: the picture inside can be missing, which left the link empty.
        aria-label={t('Event {{id}}', { id: e.id })}
      >
        <EventThumbnail eventId={e.id} token={token} width={thumbWidth} animate={animateThumbs} startTime={e.start_date_time} />
      </Link>
    </ClassicTd>
  );

  // Footer: totals under Duration and DiskSpace, blanks elsewhere.
  const footerCell = (key: EventsColumnKey) => {
    if (key === 'duration') {
      return <ClassicTd key={key} numeric className="font-semibold" data-testid="events-total-duration">{formatDurationHms(totalDurationSec)}</ClassicTd>;
    }
    if (key === 'disk_space') {
      return <ClassicTd key={key} numeric className="font-semibold" data-testid="events-total-disk-space">{humanFilesize(totalDiskSpace)}</ClassicTd>;
    }
    return <ClassicTd key={key} />;
  };

  return (
    <ClassicTable testId="classic-events-table">
      <ClassicThead>
        <tr>
          {onDeleteRow ? (
            <ClassicTh center className="w-8">{t('Delete')}</ClassicTh>
          ) : (
            <ClassicTh center className="w-8">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                aria-label={t('Select all events')}
              />
            </ClassicTh>
          )}
          {thumbsFirst && <ClassicTh center>{t('Thumbnail')}</ClassicTh>}
          {visible.map((key) => {
            const field = COLUMN_SORT_FIELD[key];
            return (
              <ClassicTh
                key={key}
                numeric={NUMERIC.has(key)}
                sortable={!!field && !!onSort}
                active={!!field && field === sortField}
                dir={sortDir}
                onSort={field && onSort ? () => onSort(field) : undefined}
              >
                {labels[key]}
              </ClassicTh>
            );
          })}
          {thumbsLast && <ClassicTh center>{t('Thumbnail')}</ClassicTh>}
        </tr>
      </ClassicThead>
      <ClassicTbody>
        {events.length === 0 && (
          <tr>
            <ClassicTd colSpan={visible.length + 1 + (showThumbs ? 1 : 0)} center className="py-8 text-zinc-500">
              {t('No events match the current filters.')}
            </ClassicTd>
          </tr>
        )}
        {events.map((e) => (
          <tr
            key={e.id}
            // bootstrap-table's `data-click-to-select`: a click anywhere in
            // the row that is not itself a control toggles the checkbox; a
            // double-click opens the event.
            {...(onDeleteRow ? {} : rowClickHandlers(
              () => onToggleSelected(e.id),
              onOpenEvent ? () => onOpenEvent(e.id) : undefined,
            ))}
            className={selectedIds.has(e.id)
              ? '!bg-[#dbeafe]'
              : highlightNew && e.name === 'New Event' ? 'recent !bg-[#B0E0E6]' : undefined}
          >
            {onDeleteRow ? (
              <ClassicTd center>
                <button
                  type="button"
                  onClick={(ev: MouseEvent<HTMLButtonElement>) => onDeleteRow(e.id, ev.shiftKey)}
                  aria-label={t('Delete event {{id}}', { id: e.id })}
                  title={deleteDisabledReason ?? t('Delete')}
                  disabled={deleteDisabledReason != null}
                  className="text-red-600 hover:text-red-800 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </ClassicTd>
            ) : (
              <ClassicTd center>
                <input
                  type="checkbox"
                  checked={selectedIds.has(e.id)}
                  onChange={() => onToggleSelected(e.id)}
                  aria-label={t('Select event {{id}}', { id: e.id })}
                />
              </ClassicTd>
            )}
            {thumbsFirst && thumbCell(e)}
            {visible.map((key) => (
              <ClassicTd key={key} numeric={NUMERIC.has(key)} className={key === 'time' || key === 'end' ? 'whitespace-nowrap' : undefined}>
                {cell(e, key)}
              </ClassicTd>
            ))}
            {thumbsLast && thumbCell(e)}
          </tr>
        ))}
      </ClassicTbody>
      {showFooter && events.length > 0 && (visible.includes('duration') || visible.includes('disk_space')) && (
        <tfoot className="bg-[#f8f9fa] text-zinc-800" data-testid="events-table-footer">
          <tr>
            <ClassicTd />
            {thumbsFirst && <ClassicTd />}
            {visible.map(footerCell)}
            {thumbsLast && <ClassicTd />}
          </tr>
        </tfoot>
      )}
    </ClassicTable>
  );
}
