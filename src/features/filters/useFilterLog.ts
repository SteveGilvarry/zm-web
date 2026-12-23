import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clearLogs, listLogs, type LogEntry, type LogSort, type LogSortField } from '@/api/logs';
import { listServers } from '@/api/servers';
import { useZmConfig } from '@/features/config/useZmConfig';
import { dateInputToUnix } from '@/features/logs/filter';
import { levelCodesToApi, type LogLevelCode } from '@/features/logs/levels';

/** Rows per page, as legacy's panel is configured on the filter view. */
export const FILTER_LOG_PAGE_SIZE = 10;

/**
 * The component a filter's own log rows carry. zmfilter.pl calls
 * `logInit(id => 'zmfilter_N')`, so both the background daemon and Execute
 * write under it (filter.php:394-397).
 */
export function filterLogComponent(filterId: number): string {
  return `zmfilter_${filterId}`;
}

/** What narrows and orders the panel's rows; every part of it runs on the server. */
export interface FilterLogView {
  pageSize: number;
  /** Exact levels; empty = All. */
  levels: LogLevelCode[];
  /** `datetime-local` values; empty = no bound. */
  start: string;
  end: string;
  serverId: number | undefined;
  search: string;
  sort: LogSort;
  sortBy: LogSortField;
}

const DEFAULT_VIEW: FilterLogView = {
  pageSize: FILTER_LOG_PAGE_SIZE, levels: [], start: '', end: '', serverId: undefined,
  search: '', sort: 'desc', sortBy: 'time',
};

const NO_IDS: ReadonlySet<number> = new Set();

export interface FilterLogState {
  logs: LogEntry[];
  total: number;
  page: number;
  lastPage: number;
  setPage: (p: number) => void;
  view: FilterLogView;
  /** Change the filters, order or page size; starts again on page 1. */
  setView: (patch: Partial<FilterLogView>) => void;
  /** Header click: the same column flips direction, a new one starts ascending. */
  toggleSort: (field: LogSortField) => void;
  /** Only filled on a multi-server install, which is when legacy shows the Server filter. */
  servers: Array<{ id: number; name: string }>;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  refetch: () => void;
  autoRefresh: boolean;
  refreshSeconds: number;
  toggleAutoRefresh: () => void;
  /** Ticked rows still on screen. */
  selected: ReadonlySet<number>;
  toggleSelected: (id: number) => void;
  setAllSelected: (on: boolean) => void;
  /**
   * Delete the ticked rows, or with none ticked every row of this filter's
   * log that the view shows (System edit).
   */
  clear: () => void;
  clearPending: boolean;
}

/**
 * Data for the filter log panel, new in 1.39.41: the selected filter's
 * `zmfilter_<Id>` rows, newest first, ten to a page (legacy
 * `getLogPanelHTML(['components' => ['zmfilter_N'], 'page_size' => 10])`).
 */
export function useFilterLog(
  filterId: number,
  opts: { enabled: boolean; /** Follow `ZM_WEB_REFRESH_LOGS`, as legacy's panel does. */ autoRefresh?: boolean },
): FilterLogState {
  const qc = useQueryClient();
  const component = filterLogComponent(filterId);
  const [state, setState] = useState({ filterId, page: 1, view: DEFAULT_VIEW, ids: NO_IDS });
  // A different filter starts afresh.
  const { page, view, ids } = state.filterId === filterId ? state : { page: 1, view: DEFAULT_VIEW, ids: NO_IDS };

  const filters = {
    component,
    level: levelCodesToApi(view.levels),
    search: view.search.trim() || undefined,
    start: dateInputToUnix(view.start) ?? undefined,
    end: dateInputToUnix(view.end) ?? undefined,
    server_id: view.serverId,
  };

  const refreshSeconds = useZmConfig('ZM_WEB_REFRESH_LOGS', 30);
  const [autoRefreshPick, setAutoRefreshPick] = useState<boolean | null>(null);
  const autoRefresh = !!opts.autoRefresh && (autoRefreshPick ?? refreshSeconds > 0);

  const q = useQuery({
    queryKey: ['logs', 'filter', page, view, component],
    queryFn: () => listLogs({
      ...filters, page, page_size: view.pageSize, sort: view.sort,
      sort_by: view.sortBy === 'time' ? undefined : view.sortBy,
    }),
    enabled: opts.enabled,
    // Keep the rows up while a filter change loads, but never another filter's.
    placeholderData: (previous, query) => (query?.queryKey.at(-1) === component ? previous : undefined),
    // Ticked rows hold the refresh, so they stay put (`logpanel.js`).
    refetchInterval: autoRefresh && ids.size === 0 ? Math.max(5, refreshSeconds || 30) * 1000 : false,
  });
  const logs = q.data?.items ?? [];
  const selected = new Set(logs.filter((l) => ids.has(l.id)).map((l) => l.id));

  const serversQ = useQuery({
    queryKey: ['servers'],
    queryFn: () => listServers({ page: 1, page_size: 100 }),
    enabled: opts.enabled && !!opts.autoRefresh,
  });
  const servers = (serversQ.data?.items ?? []).length > 1 ? serversQ.data!.items : [];

  const clearMutation = useMutation({
    mutationFn: () => clearLogs(selected.size > 0 ? { ids: [...selected].join(',') } : filters),
    onSuccess: () => {
      setState({ filterId, page: 1, view, ids: NO_IDS });
      qc.invalidateQueries({ queryKey: ['logs'] });
    },
  });

  const setView = (patch: Partial<FilterLogView>) =>
    setState({ filterId, page: 1, view: { ...view, ...patch }, ids: NO_IDS });
  const setIds = (next: ReadonlySet<number>) => setState({ filterId, page, view, ids: next });

  return {
    logs,
    total: q.data?.total ?? 0,
    page,
    lastPage: Math.max(1, q.data?.last_page ?? 1),
    setPage: (p) => setState({ filterId, page: Math.max(1, p), view, ids: NO_IDS }),
    view,
    setView,
    toggleSort: (field) => setView({
      sortBy: field,
      sort: field === view.sortBy && view.sort === 'asc' ? 'desc' : 'asc',
    }),
    servers,
    isLoading: q.isLoading,
    isFetching: q.isFetching,
    error: (q.error as Error | null) ?? (clearMutation.error as Error | null) ?? null,
    refetch: () => { q.refetch(); },
    autoRefresh,
    refreshSeconds,
    toggleAutoRefresh: () => setAutoRefreshPick(!autoRefresh),
    selected,
    toggleSelected: (id) => {
      const next = new Set(selected);
      if (!next.delete(id)) next.add(id);
      setIds(next);
    },
    setAllSelected: (on) => setIds(on ? new Set(logs.map((l) => l.id)) : NO_IDS),
    clear: () => clearMutation.mutate(),
    clearPending: clearMutation.isPending,
  };
}
