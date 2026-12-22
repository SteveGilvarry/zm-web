import { useQuery } from '@tanstack/react-query';
import {
  clearRoleGroupPermission,
  clearRoleMonitorPermission,
  listRoleGroupPermissions,
  listRoleMonitorPermissions,
  setRoleGroupPermission,
  setRoleMonitorPermission,
  type RolePermission,
} from '@/api/roles';
import { ApiClientError } from '@/api/client';
import { usePermissionTables, type PermissionStore } from '@/features/users/usePermissionTables';
import type { RoleGrants } from '@/features/users/permissions';
import { useAllRoles } from './queries';

export const roleMonitorPermsKey = (roleId: number) => ['roles', roleId, 'monitors-permissions'] as const;
export const roleGroupPermsKey = (roleId: number) => ['roles', roleId, 'groups-permissions'] as const;

/** `Role_Groups_Permissions` and `Role_Monitors_Permissions` (zm-api#196): PUT a level, DELETE a row set back to Inherit. */
const ROLE_ROWS: PermissionStore<RolePermission> = {
  key: (kind, roleId) => (kind === 'group' ? roleGroupPermsKey(roleId) : roleMonitorPermsKey(roleId)),
  list: (kind, roleId) => (kind === 'group' ? listRoleGroupPermissions(roleId) : listRoleMonitorPermissions(roleId)),
  send: async (roleId, w) => {
    if (w.op === 'put') {
      return w.kind === 'group'
        ? setRoleGroupPermission(roleId, w.targetId, w.permission)
        : setRoleMonitorPermission(roleId, w.targetId, w.permission);
    }
    try {
      if (w.kind === 'group') await clearRoleGroupPermission(roleId, w.targetId);
      else await clearRoleMonitorPermission(roleId, w.targetId);
    } catch (e) {
      // A DELETE that finds no row (404) has already reached Inherit.
      if (!(e instanceof ApiClientError && e.status === 404)) throw e;
    }
    return null;
  },
};

/** The role editor's Groups Permissions and Monitor Permissions tables (`role.php`). */
export function useRolePermissions(roleId: number) {
  return usePermissionTables(roleId, ROLE_ROWS);
}

const asGrants = (rows: RolePermission[] | undefined) =>
  Object.fromEntries((rows ?? []).map((r) => [r.target_id, r.permission]));

/**
 * What holding `roleId` adds to a user, for their effective levels. Null
 * without a role. `isReady` is false until every part has loaded, and stays
 * false when one failed: a level worked out from half of it would be wrong.
 */
export function useRoleGrants(roleId: number | null): { grants: RoleGrants | null; isReady: boolean } {
  const enabled = roleId !== null;
  const { data: roles } = useAllRoles();
  const monitorsQ = useQuery({
    queryKey: roleMonitorPermsKey(roleId ?? 0),
    queryFn: () => listRoleMonitorPermissions(roleId as number),
    enabled,
  });
  const groupsQ = useQuery({
    queryKey: roleGroupPermsKey(roleId ?? 0),
    queryFn: () => listRoleGroupPermissions(roleId as number),
    enabled,
  });
  if (!enabled) return { grants: null, isReady: true };
  const role = roles?.find((r) => r.id === roleId);
  if (!role || !monitorsQ.data || !groupsQ.data) return { grants: null, isReady: false };
  return {
    grants: {
      monitors: role.monitors,
      monitorPermissions: asGrants(monitorsQ.data),
      groupPermissions: asGrants(groupsQ.data),
    },
    isReady: true,
  };
}
