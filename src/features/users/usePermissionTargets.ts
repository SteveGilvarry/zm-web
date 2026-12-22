import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listGroupMonitors, listGroups } from '@/api/groups';
import { getMonitors } from '@/api/monitors';
import { monitorIdsByGroup } from '@/features/groups/members';
import { useAuthStore } from '@/stores/auth';
import { isDeleted } from '@/types';

const ALL = { page: 1, page_size: 1000 };

/**
 * The monitors and groups a permission row can name, shared by the role
 * and user editors in both skins: one cache entry each. `withGroups` is
 * false for a caller who may not read groups.
 */
export function usePermissionTargets(withGroups: boolean) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const monitorsQ = useQuery({
    queryKey: ['monitors', 'for-permissions'],
    queryFn: () => getMonitors(ALL),
    enabled: isAuthenticated,
  });
  const groupsQ = useQuery({
    queryKey: ['groups', 'for-permissions'],
    queryFn: () => listGroups(ALL),
    enabled: isAuthenticated && withGroups,
  });
  const groupMonitorsQ = useQuery({
    queryKey: ['groups-monitors', 'for-permissions'],
    queryFn: () => listGroupMonitors(ALL),
    enabled: isAuthenticated && withGroups,
  });

  /** `Monitor::find(['Deleted'=>0], ['order'=>'Sequence ASC'])`. */
  const monitors = useMemo(
    () =>
      (monitorsQ.data?.items ?? [])
        .filter((m) => !isDeleted(m))
        .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0) || a.id - b.id),
    [monitorsQ.data],
  );
  const groups = useMemo(() => groupsQ.data?.items ?? [], [groupsQ.data]);
  /** Group id → its monitors and those of the groups below it. */
  const monitorIds = useMemo(
    () => monitorIdsByGroup(groups, groupMonitorsQ.data?.items ?? []),
    [groups, groupMonitorsQ.data],
  );
  /** Monitor id → every group that covers it. */
  const groupIds = useMemo(() => {
    const out = new Map<number, number[]>();
    for (const [groupId, ids] of monitorIds) for (const id of ids) out.set(id, [...(out.get(id) ?? []), groupId]);
    return out;
  }, [monitorIds]);

  return {
    monitors,
    groups,
    monitorIds,
    groupIds,
    monitorsLoading: monitorsQ.isLoading,
    groupsLoading: groupsQ.isLoading,
    isLoading: monitorsQ.isLoading || groupsQ.isLoading || groupMonitorsQ.isLoading,
    isError: monitorsQ.isError || groupsQ.isError || groupMonitorsQ.isError,
    refetch: () => {
      void monitorsQ.refetch();
      if (withGroups) {
        void groupsQ.refetch();
        void groupMonitorsQ.refetch();
      }
    },
  };
}
