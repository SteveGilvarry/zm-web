import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { deleteEvent, getEvents, type EventSortField, type SortDirection } from '@/api/events';
import { useAuthStore } from '@/stores/auth';
import { useToast } from '@/components/common/toastStore';
import { useZmConfig } from '@/features/config/useZmConfig';
import { WATCH_EVENT_COLUMNS, type EventsColumnKey } from '@/stores/eventsColumns';
import { useWatchPrefsStore } from '@/stores/watchPrefs';
import { downloadRows, exportStamp, type ExportFormat } from '@/lib/tableExport';
import { eventsExportTable, type EventsExportCells } from '@/features/events/eventsCsv';
import type { ColumnChooserSource } from '@/features/events/ColumnChooser';
import type { ZmEvent } from '@/types';

export interface MonitorEventsState {
  events: ZmEvent[];
  total: number;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  page: number;
  setPage: (p: number) => void;
  pageSize: number;
  setPageSize: (n: number) => void;
  sortField: EventSortField;
  sortDir: SortDirection;
  toggleSort: (field: EventSortField) => void;
  selectedIds: Set<number>;
  toggleSelected: (id: number) => void;
  clearSelection: () => void;
  /** Confirms, then deletes every selected event. */
  deleteSelected: () => void;
  /**
   * The per-row trash icon. Asks first through `pendingDeleteId` (legacy's
   * `delconfirm` modal); `skipConfirm` is legacy's shift+click, which
   * deletes straight away.
   */
  deleteOne: (id: number, skipConfirm?: boolean) => void;
  /** The event the delete-confirmation modal is asking about, or null. */
  pendingDeleteId: number | null;
  confirmDelete: () => void;
  cancelDelete: () => void;
  busy: boolean;
  showThumbs: boolean;
  thumbWidth: number;
  accessToken: string | null;
  /** The watch columns the operator left visible, in legacy order. */
  columns: EventsColumnKey[];
  /** Feeds the table's Columns menu (bootstrap-table `showColumns`). */
  columnSource: ColumnChooserSource;
  /**
   * bootstrap-table Export: the rows on screen, visible columns, in one of
   * legacy's six formats. `cells` writes times as the page shows them.
   */
  exportTable: (format: ExportFormat, monitorName: string, cells?: EventsExportCells) => void;
}

/**
 * Legacy `watch.js` asks for `2 * MAX_EVENTS` rows (`config.php` sets
 * `MAX_EVENTS` to 10) — the table has no pager.
 */
export const WATCH_EVENTS_LIMIT = 20;

/**
 * The legacy watch page's bottom table: the newest events for one monitor
 * (`Id desc`, 20 rows, `watch.js` `ajaxRequest`), with a per-row Delete.
 * Thumbnails follow the same `ZM_WEB_*` rows as the Events page.
 */
export function useMonitorEvents(monitorId: number, enabled = true): MonitorEventsState {
  const { t } = useTranslation();
  const { isAuthenticated, accessToken } = useAuthStore();
  const toast = useToast();
  const qc = useQueryClient();
  const showThumbs = useZmConfig('ZM_WEB_LIST_THUMBS', true);
  const thumbWidth = useZmConfig('ZM_WEB_LIST_THUMB_WIDTH', 48);

  const [page, setPageState] = useState(1);
  const [pageSize, setPageSizeState] = useState(WATCH_EVENTS_LIMIT);
  const [sortField, setSortField] = useState<EventSortField>('id');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const columnsHidden = useWatchPrefsStore((s) => s.eventColumnsHidden);
  const toggleColumn = useWatchPrefsStore((s) => s.toggleEventColumn);
  const showAllColumns = useWatchPrefsStore((s) => s.showAllEventColumns);
  const columns = WATCH_EVENT_COLUMNS.filter((k) => !columnsHidden.includes(k));

  const q = useQuery({
    queryKey: ['monitorEvents', monitorId, page, pageSize, sortField, sortDir],
    queryFn: () => getEvents({
      monitor_id: monitorId,
      page,
      page_size: pageSize > 0 ? pageSize : 500,
      sort: sortField,
      direction: sortDir,
    }),
    enabled: isAuthenticated && enabled && Number.isFinite(monitorId),
    refetchInterval: 30_000,
  });

  const deleteMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      const results = await Promise.allSettled(ids.map((id) => deleteEvent(id)));
      const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed.length) throw failed[0].reason;
      return ids.length;
    },
    onSuccess: (n) => {
      setSelectedIds(new Set());
      toast.success(t('{{count}} event deleted', { count: n }));
    },
    onError: toast.apiError,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['monitorEvents', monitorId] });
      qc.invalidateQueries({ queryKey: ['events'] });
      qc.invalidateQueries({ queryKey: ['eventSummaries'] });
    },
  });

  const toggleSort = (field: EventSortField) => {
    if (field === sortField) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortField(field); setSortDir('asc'); }
    setPageState(1);
  };

  const deleteSelected = () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    if (window.confirm(t('Delete {{count}} event? This cannot be undone.', { count: ids.length }))) {
      deleteMutation.mutate(ids);
    }
  };

  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const deleteOne = (id: number, skipConfirm = false) => {
    if (skipConfirm) deleteMutation.mutate([id]);
    else setPendingDeleteId(id);
  };
  const confirmDelete = () => {
    if (pendingDeleteId == null) return;
    deleteMutation.mutate([pendingDeleteId]);
    setPendingDeleteId(null);
  };

  return {
    events: q.data?.items ?? [],
    total: q.data?.total ?? 0,
    isLoading: q.isLoading,
    isError: q.isError,
    error: q.error,
    refetch: () => { void q.refetch(); },
    page,
    setPage: (p) => setPageState(Math.max(1, p)),
    pageSize,
    setPageSize: (n) => { setPageSizeState(n); setPageState(1); },
    sortField,
    sortDir,
    toggleSort,
    selectedIds,
    toggleSelected: (id) =>
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      }),
    clearSelection: () => setSelectedIds(new Set()),
    deleteSelected,
    deleteOne,
    pendingDeleteId,
    confirmDelete,
    cancelDelete: () => setPendingDeleteId(null),
    busy: deleteMutation.isPending,
    showThumbs,
    thumbWidth,
    accessToken,
    columns,
    columnSource: {
      columns: WATCH_EVENT_COLUMNS,
      hidden: columnsHidden,
      toggle: toggleColumn,
      showAll: showAllColumns,
    },
    exportTable: (format, monitorName, cells) => {
      const table = eventsExportTable(q.data?.items ?? [], columns, {
        monitorName: () => monitorName,
        storageName: (id) => String(id),
        ...cells,
      });
      downloadRows(table.rows, table.columns, format, `zm-events-${exportStamp()}`, 'Events');
    },
  };
}
