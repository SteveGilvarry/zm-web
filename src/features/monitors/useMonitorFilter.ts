import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listGroups, listGroupMonitors, type Group } from '@/api/groups';
import { getAllMonitors } from '@/api/monitors';
import { useAuthStore } from '@/stores/auth';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { isDeleted, type Monitor } from '@/types';
import { applyMonitorFilter, DELETED_TOKEN, livePicks } from './filterMonitors';
import { useMonitorStatuses } from './useMonitorStatuses';

export interface MonitorFilterResult {
  /** `monitors` with every chip's selections applied. */
  filtered: Monitor[];
  /** The Monitor chip's options: monitors passing every other term. */
  monitorOptions: Monitor[];
  /** How many chip selections are narrowing the list right now. */
  activeCount: number;
  /** The Group and Monitor picks that still exist: what the chips show. */
  groupIds: number[];
  monitorIds: number[];
  /** Groups for the Group chip. */
  groups: Group[];
  /** gid → monitor ids, shared with the chip UI. */
  groupMembership: Map<number, Set<number>>;
}

/**
 * The monitor filter, without a UI.
 *
 * The selections live in `useMonitorFilterStore` (localStorage), so any
 * page can apply them whether or not the chip bar is on screen — the console
 * keeps its bar behind a disclosure and still has to render the right wall
 * on first paint. `MonitorFilterBar` renders from this same hook.
 */
export function useMonitorFilter(monitors: Monitor[]): MonitorFilterResult {
  const { isAuthenticated } = useAuthStore();

  const pickedGroupIds = useMonitorFilterStore((s) => s.groupIds);
  const name       = useMonitorFilterStore((s) => s.name);
  const capturing  = useMonitorFilterStore((s) => s.capturing);
  const analysing  = useMonitorFilterStore((s) => s.analysing);
  const recording  = useMonitorFilterStore((s) => s.recording);
  const status     = useMonitorFilterStore((s) => s.status);
  const source     = useMonitorFilterStore((s) => s.source);
  const pickedMonitorIds = useMonitorFilterStore((s) => s.monitorIds);

  const groupsQ = useQuery({
    queryKey: ['groups'],
    queryFn: () => listGroups({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
  });
  const groupMonitorsQ = useQuery({
    queryKey: ['groups-monitors'],
    queryFn: () => listGroupMonitors({ page: 1, page_size: 1000 }),
    enabled: isAuthenticated,
  });

  const groups = groupsQ.data?.items;
  const groupMonitors = groupMonitorsQ.data?.items;
  const groupsFailed = (groupsQ.isError && !groupsQ.data) || (groupMonitorsQ.isError && !groupMonitorsQ.data);
  const groupIds = useMemo(
    () => (groupsFailed ? [] : livePicks(pickedGroupIds, groupsQ.data, false)),
    [pickedGroupIds, groupsQ.data, groupsFailed],
  );
  const groupMembership = useMemo(() => {
    const map = new Map<number, Set<number>>();
    for (const gm of groupMonitors ?? []) {
      if (!map.has(gm.group_id)) map.set(gm.group_id, new Set<number>());
      map.get(gm.group_id)!.add(gm.monitor_id);
    }
    return map;
  }, [groupMonitors]);

  // Soft-deleted monitors are fetched only while the Status chip holds
  // Deleted (same query the classic row uses), and appended to the page's
  // own list, which stays the live monitors.
  const wantDeleted = status.includes(DELETED_TOKEN);
  const deletedQ = useQuery({
    queryKey: ['monitors', 'all', { include_deleted: true }],
    queryFn: () => getAllMonitors({ include_deleted: true }),
    enabled: isAuthenticated && wantDeleted,
  });
  const deletedRows = deletedQ.data;
  const pool = useMemo(() => {
    if (!deletedRows || !wantDeleted) return monitors;
    const live = new Set(monitors.map((m) => m.id));
    return [...monitors, ...deletedRows.filter((m) => isDeleted(m) && !live.has(m.id))];
  }, [monitors, deletedRows, wantDeleted]);

  // A picked monitor that no longer exists is not a term. An empty pool is a
  // list still loading, so the picks stand until it answers.
  const monitorIds = useMemo(
    () => livePicks(pickedMonitorIds, pool.length > 0 ? { items: pool, total: pool.length } : undefined, false),
    [pickedMonitorIds, pool],
  );

  // Runtime state is polled only while a runtime status is picked; pages
  // that already poll it share the same cached request.
  const wantRuntime = status.some((s) => s !== DELETED_TOKEN);
  const runtimeById = useMonitorStatuses(wantRuntime).byId;

  const { filtered, monitorOptions } = useMemo(
    () => applyMonitorFilter(pool, {
      groupIds, name, capturing, analysing, recording, status, source, monitorIds,
    }, { groupMembership, groups, runtimeById }),
    [pool, groupIds, name, capturing, analysing, recording, status, source, monitorIds,
      groupMembership, groups, runtimeById],
  );

  return {
    filtered,
    monitorOptions,
    activeCount:
      groupIds.length + (name ? 1 : 0) + capturing.length + analysing.length +
      recording.length + status.length + (source ? 1 : 0) + monitorIds.length,
    groupIds,
    monitorIds,
    groups: groups ?? [],
    groupMembership,
  };
}
