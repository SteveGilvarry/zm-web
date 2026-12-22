import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listGroupsPermissions } from '@/api/groupsPermissions';
import {
  listMonitorsPermissions,
  createMonitorPermission,
  updateMonitorPermission,
  deleteMonitorPermission,
  type MonitorPermission,
} from '@/api/monitorsPermissions';
import { useToast } from '@/components/common/toastStore';
import { useRoleGrants } from '@/features/roles/useRolePermissions';
import type { User } from '@/types';
import { computeEffectivePermission, INHERIT_LEVEL_OPTIONS } from './permissions';
import { usePermissionTargets } from './usePermissionTargets';

export interface MonitorPermissionRow {
  key: string;
  label: string;
  sublabel: string;
  value: string;
  options: readonly string[];
  /** The level that applies (`computeEffectivePermission`); null while the role's part is unknown. */
  effective: string | null;
}

/**
 * Per-monitor permission overrides for one user, plus the effective level
 * for each monitor. The heavy effective-permission computation is memoised
 * once per dataset; the page renders the full table in a scroll region.
 */
export function useMonitorPermissions(user: User) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const userId = user.id;
  const globalMonitors = user.monitors || 'None';

  const targets = usePermissionTargets(true);
  const role = useRoleGrants(user.role_id ?? null);
  const monPermsQ = useQuery({
    queryKey: ['monitors-permissions', 'all'],
    queryFn: () => listMonitorsPermissions({ page: 1, page_size: 1000 }),
  });
  const grpPermsQ = useQuery({
    queryKey: ['groups-permissions', 'all'],
    queryFn: () => listGroupsPermissions({ page: 1, page_size: 1000 }),
  });

  const allMonPerms = useMemo(() => monPermsQ.data?.items ?? [], [monPermsQ.data]);
  const allGrpPerms = useMemo(() => grpPermsQ.data?.items ?? [], [grpPermsQ.data]);

  // monitor_id → existing monitor-permission row for this user
  const permForMonitor: Record<number, MonitorPermission | undefined> = useMemo(() => {
    const out: Record<number, MonitorPermission | undefined> = {};
    for (const p of allMonPerms) if (p.user_id === userId) out[p.monitor_id] = p;
    return out;
  }, [allMonPerms, userId]);

  // group_id → permission for this user (Inherit if absent)
  const groupPermissions: Record<number, string> = useMemo(() => {
    const out: Record<number, string> = {};
    for (const p of allGrpPerms) if (p.user_id === userId) out[p.group_id] = p.permission;
    return out;
  }, [allGrpPerms, userId]);

  const mutation = useMutation({
    mutationFn: async (args: { monitorId: number; newLevel: string }) => {
      const existing = permForMonitor[args.monitorId];
      if (args.newLevel === 'Inherit') {
        if (existing) await deleteMonitorPermission(existing.id);
        return;
      }
      if (existing) {
        await updateMonitorPermission(existing.id, args.newLevel);
      } else {
        await createMonitorPermission({
          monitor_id: args.monitorId,
          user_id: userId,
          permission: args.newLevel,
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['monitors-permissions'] });
    },
    onError: (err) => toast.apiError(err),
  });

  const monitorPermissions = useMemo(
    () => Object.fromEntries(Object.entries(permForMonitor).map(([id, p]) => [id, p?.permission ?? 'Inherit'])),
    [permForMonitor],
  );

  const rows: MonitorPermissionRow[] = targets.monitors.map((m) => {
    const monitorPermission = permForMonitor[m.id]?.permission || 'Inherit';
    const effective = role.isReady
      ? computeEffectivePermission({
          monitorId: m.id,
          groupIds: targets.groupIds.get(m.id) ?? [],
          monitorPermissions,
          groupPermissions,
          globalMonitors,
          role: role.grants,
        })
      : null;
    return {
      key: `monitor-${m.id}`,
      label: m.name,
      sublabel: `#${m.id}`,
      value: monitorPermission,
      options: INHERIT_LEVEL_OPTIONS,
      effective,
    };
  });

  const setLevel = (rowKey: string, level: string) => {
    const monitorId = Number(rowKey.replace('monitor-', ''));
    mutation.mutate({ monitorId, newLevel: level });
  };

  return {
    isLoading:
      targets.isLoading || monPermsQ.isLoading || grpPermsQ.isLoading,
    hasMonitors: targets.monitors.length > 0,
    rows,
    setLevel,
  };
}
