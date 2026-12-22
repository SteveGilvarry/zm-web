import { useMemo } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { legacySortFieldToApi, type EventSortField, type SortDirection } from '@/api/events';
import { getFilter, parseFilterQuery, previewFilter, type FilterQuery } from '@/api/filters';
import { getAllMonitors } from '@/api/monitors';
import { useServerTimeZoneStatus } from '@/features/config/useDateTimeFormat';
import { useZmConfig } from '@/features/config/useZmConfig';
import { fetchExportMatches, type ExportMatches } from '@/features/filters/exportMatches';
import { useAuthStore } from '@/stores/auth';
import type { ZmEvent } from '@/types';
import { capExportIds, EXPORT_MAX_EVENTS } from './eventMedia';
import { exportIdsFromSearch, parseTermsParam, type EventsExportSearch } from './eventsSearch';
import { useEventExport, type EventExportState } from './useEventExport';

/** The table's columns, in legacy's order, with the field each sorts by. */
export const EXPORT_COLUMNS = [
  { key: 'id', sort: 'id' },
  { key: 'name', sort: 'name' },
  { key: 'monitor', sort: 'monitor_id' },
  { key: 'cause', sort: 'cause' },
  { key: 'time', sort: 'start_time' },
  { key: 'duration', sort: 'length' },
  { key: 'frames', sort: 'frames' },
  { key: 'alarm_frames', sort: 'alarm_frames' },
  { key: 'tot_score', sort: 'tot_score' },
  { key: 'avg_score', sort: 'avg_score' },
  { key: 'max_score', sort: 'max_score' },
  { key: 'disk_space', sort: 'disk_space' },
] as const satisfies readonly { key: string; sort: EventSortField }[];
export type ExportColumnKey = (typeof EXPORT_COLUMNS)[number]['key'];

export interface EventsExportPageState {
  isAuthenticated: boolean;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
  /** What would be exported: at most 500 events. */
  events: ZmEvent[];
  diskTotal: number;
  /** How many events were asked for or matched, before the 500 cut. */
  matched: number;
  /** Matches among the most recent events only: the server cannot run the terms. */
  recentOnly: boolean;
  monitorName: (id: number) => string;
  columns: readonly { key: ExportColumnKey; label: string; sort: EventSortField }[];
  sortField: EventSortField;
  sortDir: SortDirection;
  onSort: (field: EventSortField) => void;
  form: EventExportState;
}

const NOTHING: ExportMatches = { events: [], total: 0, recentOnly: false };

/**
 * Legacy `?view=export` (`views/export.php`): list the picked events, or a
 * filter's matches, then build one archive of them. Without a selection it
 * lists nothing. (Legacy lists every event then; nothing links there.)
 */
export function useEventsExportPage(): EventsExportPageState {
  const { t } = useTranslation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const search = useSearch({ from: '/events/export' }) as EventsExportSearch;
  const navigate = useNavigate({ from: '/events/export' });
  const { timeZone, settled: zoneSettled } = useServerTimeZoneStatus();
  const showDisk = useZmConfig('ZM_WEB_EVENT_DISK_SPACE', false);
  const configSort = useZmConfig('ZM_WEB_EVENT_SORT_FIELD', 'StartDateTime');
  const configOrder = useZmConfig('ZM_WEB_EVENT_SORT_ORDER', 'asc');
  const sortField = search.sort ?? legacySortFieldToApi(configSort);
  const sortDir = search.dir ?? (configOrder.toLowerCase() === 'desc' ? 'desc' : 'asc');

  const cap = useMemo(() => {
    const ids = exportIdsFromSearch(search);
    return ids && capExportIds(ids);
  }, [search]);
  const byFilter = cap === null && (search.terms !== undefined || search.filter_id !== undefined);

  const monitorsQ = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
  });
  const monitors = monitorsQ.data;

  const { data = NOTHING, isLoading, error, refetch } = useQuery({
    queryKey: ['events', 'export', search, sortField, sortDir, byFilter ? timeZone ?? '' : ''],
    queryFn: async (): Promise<ExportMatches> => {
      const sort = { field: sortField, dir: sortDir };
      if (cap) {
        if (cap.ids.length === 0) return NOTHING;
        const page = await previewFilter(
          { where: { match: 'all', rules: [{ field: 'id', op: 'in', value: cap.ids }] }, sort },
          { page: 1, page_size: EXPORT_MAX_EVENTS },
        );
        return { events: page.items, total: cap.total, recentOnly: false };
      }
      const query = await searchedQuery(search);
      return query ? fetchExportMatches(query, monitors ?? [], timeZone, sort) : NOTHING;
    },
    enabled: isAuthenticated && (!byFilter || (zoneSettled && !monitorsQ.isLoading)),
    // The list is what gets exported: read it again on every visit.
    refetchOnMount: 'always',
  });

  const labels: Record<ExportColumnKey, string> = {
    id: t('Id'),
    name: t('Name'),
    monitor: t('Monitor'),
    cause: t('Cause'),
    time: t('Time'),
    duration: t('Duration'),
    frames: t('Frames'),
    alarm_frames: t('Alarm Frames'),
    tot_score: t('Total Score'),
    avg_score: t('Avg. Score'),
    max_score: t('Max. Score'),
    disk_space: t('Disk Space'),
  };

  return {
    isAuthenticated,
    isLoading: isLoading || (byFilter && (!zoneSettled || monitorsQ.isLoading)),
    error: (error as Error | null) ?? null,
    refetch: () => { void refetch(); },
    events: data.events,
    diskTotal: data.events.reduce((sum, e) => sum + (e.disk_space ?? 0), 0),
    matched: data.total,
    recentOnly: data.recentOnly,
    monitorName: (id) => monitors?.find((m) => m.id === id)?.name ?? String(id),
    columns: EXPORT_COLUMNS
      .filter((c) => c.key !== 'disk_space' || showDisk)
      .map((c) => ({ ...c, label: labels[c.key] })),
    sortField,
    sortDir,
    onSort: (field) => {
      void navigate({
        search: (prev: EventsExportSearch) => ({
          ...prev, sort: field, dir: field === sortField && sortDir === 'asc' ? 'desc' as const : 'asc' as const,
        }),
        replace: true,
      });
    },
    form: useEventExport(data.events.map((e) => e.id)),
  };
}

/** The filter the URL names, or `null` when it names none that can be read. */
async function searchedQuery(search: EventsExportSearch): Promise<FilterQuery | null> {
  const terms = parseTermsParam(search.terms);
  if (terms) return { terms, limit: search.limit !== undefined ? String(search.limit) : undefined };
  if (search.filter_id === undefined) return null;
  const parsed = parseFilterQuery((await getFilter(search.filter_id)).query_json);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.query;
}
