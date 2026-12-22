import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { getAllMonitors, getMonitor, getLiveSessions } from '@/api/monitors';
import { deleteMonitor } from '@/api/monitors-crud';
import { listManufacturers } from '@/api/manufacturers';
import { listModels } from '@/api/models';
import { useAuthStore } from '@/stores/auth';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import { useZmConfig } from '@/features/config/useZmConfig';
import { pageSlice } from '@/features/console/consoleTable';
import { lookupSummary } from '@/features/console/useConsoleData';
import { eventsScopeFor, type EventsScope } from '@/features/console/useClassicConsolePage';
import { useMonitorGroupPaths, type GroupPath } from '@/features/console/monitorGroupPaths';
import { moveId, useSaveMonitorOrder } from '@/features/console/monitorOrder';
import { useExportMonitors } from '@/features/console/exportMonitors';
import { listEventSummaries, type EventSummary } from '@/api/eventSummaries';
import { useMonitorStatuses, summarizeRuntime, type MonitorRuntime, type RuntimeTotals } from './useMonitorStatuses';
import { monitorIdsParam } from './monitorIds';
import { useMonitorFilter } from './useMonitorFilter';
import { useRouteSearch, searchFlag } from './useRouteSearch';
import { cloneSeed, newMonitorSeed } from './editor/newMonitor';
import type { MonitorEditorSeed } from './editor/useMonitorEditor';
import {
  DEFAULT_MONITORS_TABLE_VIEW,
  MONITORS_COUNT_PERIODS,
  MONITORS_PAGE_SIZES,
  clampPage,
  pageCount,
  periodTotals,
  searchMonitors,
  sortMonitors,
  useMonitorsTableStore,
  type MonitorsColumnKey,
  type MonitorsSortDir,
  type MonitorsSortKey,
  type MonitorsViewMode,
  type PeriodTotals,
} from './monitorsTable';
import type { Monitor } from '@/types';

export type { MonitorsViewMode } from './monitorsTable';
export type MonitorsStatusFilter = 'all' | 'active' | 'inactive' | 'streaming';

export const MONITORS_STATUS_FILTERS: readonly MonitorsStatusFilter[] = [
  'all', 'active', 'inactive', 'streaming',
];

/** Legacy `zm_Config` default for the console page size (`ZM_WEB_EVENTS_PER_PAGE`). */
const DEFAULT_PAGE_SIZE = 25;

export interface MonitorsListPageState {
  isAuthenticated: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  /** Every live monitor, unfiltered. */
  monitors: Monitor[];
  /** Monitors passing the filter chips, the status filter and the search, sorted, across all pages. */
  matching: Monitor[];
  /** The current page of `matching`: what the page renders. */
  rows: Monitor[];
  liveSessions: number[];
  liveSessionIds: Set<number>;
  /** Capture-process state per monitor (`/monitor-status`, 5 s poll). */
  runtimeById: Record<number, MonitorRuntime>;

  viewMode: MonitorsViewMode;
  setViewMode: (mode: MonitorsViewMode) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  statusFilter: MonitorsStatusFilter;
  setStatusFilter: (f: MonitorsStatusFilter) => void;
  /** Filter chips narrowing the list (the shared monitor filter). */
  filterCount: number;

  /* Table */
  isVisible: (key: MonitorsColumnKey) => boolean;
  toggleColumn: (key: MonitorsColumnKey) => void;
  resetColumns: () => void;
  sortKey: MonitorsSortKey;
  sortDir: MonitorsSortDir;
  toggleSort: (key: MonitorsSortKey) => void;
  resetSort: () => void;
  isDefaultSort: boolean;
  page: number;
  setPage: (page: number) => void;
  totalPages: number;
  /** Rows per page; 0 shows every row. */
  pageSize: number;
  setPageSize: (size: number) => void;
  pageSizeOptions: number[];
  manufacturerName: (id: number | null | undefined) => string;
  modelName: (id: number | null | undefined) => string;

  /* Legacy cells and the footer (console.js:256-354, :75) */
  /** A monitor's event rollups; zeros when it has none. */
  summaryFor: (id: number) => EventSummary;
  /** Group ancestry lines under a monitor's name; empty without Groups permission. */
  groupPathsFor: (id: number) => GroupPath[];
  /** Counts link to the events list only for a grant that can view events. */
  canViewEvents: boolean;
  /** The grant can open live streams: one input to whether a name links to the watch page (`streamAvailable`). */
  canViewStream: boolean;
  /** Period totals over every matching monitor, all pages. */
  totals: PeriodTotals;
  /** Bandwidth and fps summed over every matching monitor. */
  runtimeTotals: RuntimeTotals;
  /** Some matching monitor has a status row: the footer has runtime totals to print. */
  hasRuntime: boolean;
  /** The footer links' monitor term: the matching monitors once the list is narrowed. */
  eventsScope: EventsScope;
  /** Zones over every matching monitor. */
  zoneTotal: number;

  /* Selection: legacy's checkbox column, editors only. The same grant gates Add, Clone and Delete. */
  canSelect: boolean;
  selectedIds: Set<number>;
  toggleSelected: (id: number) => void;
  toggleAllOnPage: () => void;
  clearSelection: () => void;
  /** Legacy Edit: one checked row opens its editor, several the multi-monitor page. */
  editChecked: () => void;
  /** Legacy Select: the Monitor filter takes the checked rows. */
  selectChecked: () => void;

  /* Legacy SORT: drag rows, or move them a step, to save each monitor's sequence. Editors only. */
  sortMode: boolean;
  toggleSortMode: () => void;
  /** Drop `id` where `targetId` stands in the list as shown, and save the order. */
  moveMonitor: (id: number, targetId: number) => void;
  /** Move `id` one row up (-1) or down (1) and save the order. */
  stepMonitor: (id: number, delta: -1 | 1) => void;
  /** A new order is being saved. */
  savingOrder: boolean;

  /** Legacy EXPORT: every live monitor's config, zones and groups as `zm_monitors_export.json`. */
  exportMonitors: () => void;
  exporting: boolean;

  /** What the Add / Clone editor starts from; null while it is closed. */
  addSeed: MonitorEditorSeed | null;
  /** Opens the full editor on a new monitor (`Monitor-N`, the box's defaults). */
  openAdd: () => void;
  closeAdd: () => void;
  refetch: () => void;
  /** Opens the editor on a copy of the monitor (legacy `dupId`); nothing is saved until Save. */
  clone: (id: number) => void;
  /** Confirms with the operator, then deletes. */
  requestDelete: (id: number, name: string) => void;
  /** A clone is loading or a delete is in flight. */
  busy: boolean;
}

/**
 * Data, table and filter state for the Monitors list. Every monitor is
 * loaded once and filtered, searched, sorted and paged here, as legacy's
 * console table does it; the table state survives a reload like legacy's
 * `zmConsoleTable` cookie.
 */
export function useMonitorsListPage(): MonitorsListPageState {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuthStore();
  const { can } = usePerms();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const search = useRouteSearch();
  const table = useMonitorsTableStore();
  const setMonitorIds = useMonitorFilterStore((s) => s.setMonitorIds);

  const { data: allMonitors, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
    refetchInterval: 30000,
  });
  const monitors = useMemo(() => allMonitors ?? [], [allMonitors]);

  // Add seeds from every monitor: the new name takes the next id and must
  // not collide.
  const [addSeed, setAddSeed] = useState<MonitorEditorSeed | null>(null);
  const addMutation = useMutation({
    mutationFn: async () =>
      newMonitorSeed(await qc.fetchQuery({ queryKey: ['monitors', 'all'], queryFn: () => getAllMonitors() }), {}, { prefix: t('Monitor') }),
    onSuccess: setAddSeed,
    onError: toast.apiError,
  });
  // `?new=true` (legacy `?view=monitor` with no id) opens Add on load.
  const [openOnLoad] = useState(() => searchFlag(search, 'new'));
  const { mutate: startAdd } = addMutation;
  useEffect(() => {
    if (openOnLoad && isAuthenticated) startAdd();
  }, [openOnLoad, isAuthenticated, startAdd]);

  // Clone fetches the full source row and opens the editor with it, named
  // against every monitor; nothing is written until Save (legacy `dupId`).
  const cloneMutation = useMutation({
    mutationFn: async (id: number) => {
      const [source, all] = await Promise.all([
        getMonitor(id),
        qc.fetchQuery({ queryKey: ['monitors', 'all'], queryFn: () => getAllMonitors() }),
      ]);
      return cloneSeed(source, all);
    },
    onSuccess: setAddSeed,
    onError: toast.apiError,
  });
  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteMonitor(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['monitors'] });
      toast.success(t('Monitor marked as deleted'));
    },
    onError: toast.apiError,
  });
  const [statusFilter, setStatusFilterState] = useState<MonitorsStatusFilter>('all');

  const { data: liveSessions = [] } = useQuery({
    queryKey: ['liveSessions'],
    queryFn: getLiveSessions,
    enabled: isAuthenticated,
    refetchInterval: 10000,
  });

  const { byId: runtimeById } = useMonitorStatuses();
  const filter = useMonitorFilter(monitors);

  // Name lookups only while their column is on screen.
  const isVisible = (key: MonitorsColumnKey) => !table.hidden.includes(key);
  const wantNames = table.viewMode === 'table';
  const manufacturersQ = useQuery({
    queryKey: ['manufacturers'],
    queryFn: () => listManufacturers({ page: 1, page_size: 500 }),
    enabled: isAuthenticated && wantNames && isVisible('manufacturer'),
    staleTime: 5 * 60_000,
  });
  const modelsQ = useQuery({
    queryKey: ['models'],
    queryFn: () => listModels({ page: 1, page_size: 500 }),
    enabled: isAuthenticated && wantNames && isVisible('model'),
    staleTime: 5 * 60_000,
  });
  const manufacturers = manufacturersQ.data?.items;
  const models = modelsQ.data?.items;
  const manufacturerName = useMemo(() => nameLookup(manufacturers), [manufacturers]);
  const modelName = useMemo(() => nameLookup(models), [models]);

  // Event rollups only while a count column is on screen; the same query
  // the console uses, so the numbers match it.
  const wantCounts = wantNames && MONITORS_COUNT_PERIODS.some(isVisible);
  const summariesQ = useQuery({
    queryKey: ['eventSummaries'],
    queryFn: () => listEventSummaries({ page: 1, page_size: 200 }),
    enabled: isAuthenticated && wantCounts,
    refetchInterval: 60_000,
  });
  const summaries = summariesQ.data?.items;
  const summaryFor = useMemo(() => (id: number) => lookupSummary(summaries, id), [summaries]);
  const groupPathsFor = useMonitorGroupPaths(wantNames && isVisible('name') && can('groups', 'View'));

  const { search: searchQuery, sortKey, sortDir } = table;
  const matching = useMemo(() => {
    const byStatus = filter.filtered.filter((m) => {
      if (statusFilter === 'active') return m.capturing !== 'None';
      if (statusFilter === 'inactive') return m.capturing === 'None';
      if (statusFilter === 'streaming') return liveSessions.includes(m.id);
      return true;
    });
    return sortMonitors(searchMonitors(byStatus, searchQuery), sortKey, sortDir, {
      manufacturerName, modelName, summary: summaryFor,
    });
  }, [filter.filtered, statusFilter, liveSessions, searchQuery, sortKey, sortDir, manufacturerName, modelName, summaryFor]);

  const matchingIds = useMemo(() => matching.map((m) => m.id), [matching]);
  const totals = useMemo(() => periodTotals(matchingIds, summaryFor), [matchingIds, summaryFor]);
  const runtimeTotals = useMemo(() => summarizeRuntime(runtimeById, matchingIds), [runtimeById, matchingIds]);
  const narrowed = filter.activeCount > 0 || statusFilter !== 'all' || searchQuery.trim() !== '';
  const eventsScope = eventsScopeFor(matchingIds, narrowed);

  const configPageSize = useZmConfig('ZM_WEB_EVENTS_PER_PAGE', DEFAULT_PAGE_SIZE);
  const pageSize = table.pageSize ?? configPageSize;
  const totalPages = pageCount(matching.length, pageSize);
  const page = clampPage(table.page, totalPages);
  const rows = useMemo(() => pageSlice(matching, page, pageSize), [matching, page, pageSize]);
  const pageSizeOptions = useMemo(() => {
    const opts: number[] = [...MONITORS_PAGE_SIZES];
    if (!opts.includes(pageSize)) opts.splice(opts.length - 1, 0, pageSize);
    return opts.sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
  }, [pageSize]);

  /* ----- Selection ------------------------------------------------------- */
  const canSelect = can('monitors', 'Edit');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const toggleSelected = (id: number) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  const toggleAllOnPage = () =>
    setSelectedIds((prev) => {
      const ids = rows.map((m) => m.id);
      const all = ids.length > 0 && ids.every((id) => prev.has(id));
      const next = new Set(prev);
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  const clearSelection = () => setSelectedIds(new Set());
  const checkedIds = () => matching.filter((m) => selectedIds.has(m.id)).map((m) => m.id);
  const editChecked = () => {
    const ids = checkedIds();
    if (ids.length === 1) void navigate({ to: '/monitors/$monitorId', params: { monitorId: String(ids[0]) }, search: { edit: true } });
    else if (ids.length > 1) void navigate({ to: '/monitors/edit', search: { ids: monitorIdsParam(ids) } });
  };
  const selectChecked = () => {
    const ids = checkedIds();
    if (ids.length === 0) return;
    setMonitorIds(ids);
    table.setPage(1);
    clearSelection();
  };

  /* ----- Sort mode -------------------------------------------------------- */
  const [sortModeOn, setSortMode] = useState(false);
  const sortMode = sortModeOn && canSelect;
  const order = useSaveMonitorOrder(monitors);
  const descending = sortKey === 'sequence' && sortDir === 'desc';
  const toggleSortMode = () => {
    // Dragging only makes sense over the sequence order (console.js `sortMonitors`).
    if (!sortMode) table.resetSort();
    setSortMode(!sortMode);
  };
  const moveMonitor = (id: number, targetId: number) =>
    order.save(moveId(matchingIds, id, targetId), { descending });
  const stepMonitor = (id: number, delta: -1 | 1) => {
    const target = matchingIds[matchingIds.indexOf(id) + delta];
    if (target != null) moveMonitor(id, target);
  };
  const exporter = useExportMonitors();

  const requestDelete = (id: number, name: string) => {
    // What `DELETE /monitors/{id}` does: the row is marked, its daemons stop.
    if (confirm(t('Delete monitor "{{name}}"? It is marked as deleted and stops capturing. Its settings stay, and its events age out. To remove the events now, delete them first.', { name }))) {
      deleteMutation.mutate(id);
    }
  };

  return {
    isAuthenticated,
    isLoading,
    isError,
    error,
    monitors,
    matching,
    rows,
    liveSessions,
    liveSessionIds: new Set(liveSessions),
    runtimeById,
    viewMode: table.viewMode,
    setViewMode: table.setViewMode,
    searchQuery,
    setSearchQuery: table.setSearch,
    statusFilter,
    setStatusFilter: (f) => { setStatusFilterState(f); table.setPage(1); },
    filterCount: filter.activeCount,
    isVisible,
    toggleColumn: table.toggleColumn,
    resetColumns: table.resetColumns,
    sortKey,
    sortDir,
    toggleSort: table.toggleSort,
    resetSort: table.resetSort,
    isDefaultSort: sortKey === DEFAULT_MONITORS_TABLE_VIEW.sortKey && sortDir === DEFAULT_MONITORS_TABLE_VIEW.sortDir,
    page,
    setPage: table.setPage,
    totalPages,
    pageSize,
    setPageSize: table.setPageSize,
    pageSizeOptions,
    manufacturerName,
    modelName,
    summaryFor,
    groupPathsFor,
    canViewEvents: can('events', 'View'),
    canViewStream: can('stream', 'View'),
    totals,
    runtimeTotals,
    hasRuntime: matchingIds.some((id) => runtimeById[id] != null),
    eventsScope,
    zoneTotal: matching.reduce((n, m) => n + (m.zone_count ?? 0), 0),
    canSelect,
    selectedIds,
    toggleSelected,
    toggleAllOnPage,
    clearSelection,
    editChecked,
    selectChecked,
    sortMode,
    toggleSortMode,
    moveMonitor,
    stepMonitor,
    savingOrder: order.isPending,
    exportMonitors: exporter.exportMonitors,
    exporting: exporter.isPending,
    addSeed,
    openAdd: () => addMutation.mutate(),
    closeAdd: () => setAddSeed(null),
    refetch: () => { void refetch(); },
    clone: (id) => cloneMutation.mutate(id),
    requestDelete,
    busy: cloneMutation.isPending || deleteMutation.isPending,
  };
}

function nameLookup(items: Array<{ id: number; name: string }> | undefined) {
  return (id: number | null | undefined) => (id == null ? '' : items?.find((x) => x.id === id)?.name ?? '');
}
