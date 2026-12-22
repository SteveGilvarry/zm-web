import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';

import { getEvent } from '@/api/events';
import type { Frame } from '@/api/frames';
import { downloadRows, type ExportFormat } from '@/lib/tableExport';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { useZmConfig } from '@/features/config/useZmConfig';
import type { EventFramesSearchParams } from '@/routes/events/$eventId_.frames';
import { useAuthStore } from '@/stores/auth';
import type { ZmEvent } from '@/types';
import {
  FRAMES_COLUMNS, FRAMES_DEFAULT_HIDDEN, filterFrames, framesExportTable, sortFrames,
  type FramesColumnKey, type FramesSortKey, type SortDir,
} from './framesTable';
import { fetchFramesPage } from './framesFetch';

/** `0` is legacy's "All": every frame of the event on one page. */
export const FRAMES_ALL_PAGE_SIZE = 0;
export const FRAMES_PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 200, FRAMES_ALL_PAGE_SIZE] as const;

export interface EventFramesPageState {
  isAuthenticated: boolean;
  event: ZmEvent | undefined;
  /** The rows to render: the fetched page, searched and sorted. */
  frames: Frame[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  pageSizeOptions: readonly number[];
  setPage: (n: number) => void;
  setPageSize: (n: number) => void;
  /** bootstrap-table's pagination switch: off drops the pager and lists every frame. */
  paginated: boolean;
  togglePagination: () => void;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  /** Highest score on the current page; scales the inline score bars. */
  maxScore: number;

  /** Search box over the visible columns (client-side: `/frames` has none). */
  query: string;
  setQuery: (q: string) => void;
  /** Sort column and direction; clicking the active column flips it. */
  sort: FramesSortKey | null;
  dir: SortDir;
  toggleSort: (key: FramesSortKey) => void;
  /** Column chooser state. */
  hiddenColumns: FramesColumnKey[];
  isVisible: (key: FramesColumnKey) => boolean;
  visibleColumns: FramesColumnKey[];
  toggleColumn: (key: FramesColumnKey) => void;
  resetColumns: () => void;
  /** Export the rows on screen as CSV. */
  exportCsv: () => void;
  /** Export the rows on screen in one of legacy's six formats. */
  exportTable: (format: ExportFormat) => void;

  /** `ZM_WEB_LIST_THUMBS` — legacy skips the thumbnail images when it is off. */
  showThumbs: boolean;
  /** `ZM_WEB_LIST_THUMB_WIDTH`. */
  thumbWidth: number;
  /** `ZM_WEB_ANIMATE_THUMBS` — hovering a thumbnail shows the frame full size. */
  animateThumbs: boolean;
  /** Access token for the `<img>` URLs, which cannot send a header. */
  token: string | null;

  /** Frame numbers whose "+" stats row is open (legacy's bootstrap-table detail view). */
  isExpanded: (frameId: number) => boolean;
  toggleExpanded: (frameId: number) => void;
  /** A row click: legacy `?view=frame&eid=&fid=`. */
  openFrame: (frameId: number) => void;
  /** A Score click: legacy `?view=stats&eid=&fid=`. */
  openStats: (frameId: number) => void;
  /** bootstrap-table's card view (`show-toggle`): each row as a stacked block. */
  cardView: boolean;
  toggleCardView: () => void;
}

/**
 * Legacy `?view=frames&eid=`: the per-frame table for one event. The URL
 * carries `page` / `page_size`; the page-size default follows the same
 * `ZM_WEB_EVENTS_PER_PAGE` row the events list uses.
 *
 * Rows come newest first by Frame Id, legacy's default order; Frame Id is
 * the one sort the server can page (see `fetchFramesPage`). `/frames` accepts
 * only `event_id`/`page`/`page_size`, so a search or a sort on another column
 * loads every frame of the event and pages the result here, which keeps both
 * across the whole event as legacy has them. The column chooser and the
 * export work on the rows shown.
 */
export function useEventFramesPage(eventId: number): EventFramesPageState {
  const { isAuthenticated, accessToken } = useAuthStore();
  const search = useSearch({ from: '/events/$eventId_/frames' });
  const navigate = useNavigate({ from: '/events/$eventId/frames' });
  const defaultPageSize = useZmConfig('ZM_WEB_EVENTS_PER_PAGE', 25);
  const showThumbs = useZmConfig('ZM_WEB_LIST_THUMBS', true);
  const configThumbWidth = useZmConfig('ZM_WEB_LIST_THUMB_WIDTH', 48);
  const thumbWidth = configThumbWidth > 0 ? configThumbWidth : 48;
  const animateThumbs = useZmConfig('ZM_WEB_ANIMATE_THUMBS', true);

  const page = search.page ?? 1;
  const pageSize = search.page_size ?? defaultPageSize;
  const [paginated, setPaginated] = useState(true);
  const showAll = !paginated || pageSize === FRAMES_ALL_PAGE_SIZE;

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<FramesSortKey | null>(null);
  const [dir, setDir] = useState<SortDir>('asc');
  const [hiddenColumns, setHiddenColumns] = useState<FramesColumnKey[]>([...FRAMES_DEFAULT_HIDDEN]);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set());
  const [cardView, setCardView] = useState(false);

  const setSearch = (patch: EventFramesSearchParams) => {
    navigate({
      search: (prev) => {
        const next: EventFramesSearchParams = { ...prev, ...patch };
        (Object.keys(next) as (keyof EventFramesSearchParams)[]).forEach((k) => {
          if (next[k] === undefined) delete next[k];
        });
        return next;
      },
      replace: true,
    });
  };

  const eventQuery = useQuery({
    queryKey: ['event', eventId],
    queryFn: () => getEvent(eventId),
    enabled: isAuthenticated,
  });

  // Legacy lists newest first (`ajax/frames.php`: FrameId DESC when the
  // table names no order) and sorts Frame Id at the server; other columns
  // sort the rows on screen.
  const order = sort === 'frame_id' && dir === 'asc' ? 'asc' : 'desc';
  // Legacy searches and sorts every frame of the event at the server.
  // `/frames` can do neither, so a search or a sort on any other column
  // loads the whole event and pages it here; plain paging and the Frame Id
  // sort still fetch one page at a time.
  const wholeEvent = showAll || query.trim() !== '' || (sort !== null && sort !== 'frame_id');
  const framesQuery = useQuery({
    queryKey: ['frames', eventId, wholeEvent ? 'all' : page, wholeEvent ? 0 : pageSize, order],
    queryFn: () => fetchFramesPage(eventId, wholeEvent ? 1 : page, wholeEvent ? FRAMES_ALL_PAGE_SIZE : pageSize, order),
    enabled: isAuthenticated,
    // Keep the page on screen while the whole event loads behind a search.
    placeholderData: (prev) => prev,
  });

  const fetched = useMemo(() => framesQuery.data?.items ?? [], [framesQuery.data]);

  const visibleColumns = useMemo(
    () => FRAMES_COLUMNS.map((c) => c.key).filter((k) => !hiddenColumns.includes(k)),
    [hiddenColumns],
  );

  const matched = useMemo(
    () => sortFrames(filterFrames(fetched, query, visibleColumns), sort, dir),
    [fetched, query, visibleColumns, sort, dir],
  );
  // With the whole event in hand the pages are cut here, from the rows that
  // match, so the count and the pager follow the search as legacy's do.
  const pagedHere = wholeEvent && !showAll && !framesQuery.isPlaceholderData;
  const total = pagedHere ? matched.length : framesQuery.data?.total ?? 0;
  const totalPages = showAll
    ? 1
    : Math.max(1, pagedHere
      ? Math.ceil(total / Math.max(pageSize, 1))
      : framesQuery.data?.last_page ?? Math.ceil(total / Math.max(pageSize, 1)));
  const shownPage = Math.min(page, totalPages);
  const frames = useMemo(
    () => (pagedHere ? matched.slice((shownPage - 1) * pageSize, shownPage * pageSize) : matched),
    [matched, pagedHere, shownPage, pageSize],
  );
  const maxScore = frames.reduce((m, f) => Math.max(m, f.score), 0);
  // Both skins' tables print Time Stamp through this formatter; the export
  // writes what they show, as legacy's file does.
  const { formatDateTime } = useDateTimeFormat();
  const exportTable = (format: ExportFormat) => {
    const table = framesExportTable(frames, visibleColumns, formatDateTime);
    downloadRows(table.rows, table.columns, format, `event-${eventId}-frames`, 'Frames');
  };

  return {
    isAuthenticated,
    event: eventQuery.data,
    frames,
    total,
    page: shownPage,
    pageSize,
    totalPages,
    pageSizeOptions: FRAMES_PAGE_SIZE_OPTIONS,
    // Page 1 is the default, so leave it out of the URL.
    setPage: (n) => setSearch({ page: n > 1 ? n : undefined }),
    setPageSize: (n) => setSearch({ page_size: n, page: undefined }),
    paginated,
    togglePagination: () => setPaginated((v) => !v),
    isLoading: framesQuery.isLoading,
    isError: framesQuery.isError,
    error: framesQuery.error,
    refetch: () => { void framesQuery.refetch(); },
    maxScore,

    query,
    // A new search starts from its first page, as legacy's table does.
    setQuery: (q) => {
      setQuery(q);
      if (page > 1) setSearch({ page: undefined });
    },
    sort,
    dir,
    toggleSort: (key) => {
      if (key === sort) {
        setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      } else {
        setSort(key);
        setDir('asc');
      }
    },
    hiddenColumns,
    isVisible: (key) => !hiddenColumns.includes(key),
    visibleColumns,
    toggleColumn: (key) => setHiddenColumns((prev) => (
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )),
    resetColumns: () => setHiddenColumns([...FRAMES_DEFAULT_HIDDEN]),
    exportCsv: () => exportTable('csv'),
    exportTable,
    showThumbs,
    thumbWidth,
    animateThumbs,
    token: accessToken,

    isExpanded: (fid) => expanded.has(fid),
    toggleExpanded: (fid) => setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(fid)) next.delete(fid);
      else next.add(fid);
      return next;
    }),
    openFrame: (fid) => {
      void navigate({
        to: '/events/$eventId/frames/$frameId',
        params: { eventId: String(eventId), frameId: String(fid) },
      });
    },
    cardView,
    toggleCardView: () => setCardView((v) => !v),
    openStats: (fid) => {
      void navigate({
        to: '/events/$eventId/stats',
        params: { eventId: String(eventId) },
        search: { fid },
      });
    },
  };
}
