import {
  createGroupPermission, deleteGroupPermission, listGroupsPermissions, updateGroupPermission,
} from '@/api/groupsPermissions';
import {
  createMonitorPermission, deleteMonitorPermission, listMonitorsPermissions, updateMonitorPermission,
} from '@/api/monitorsPermissions';
import { ApiClientError } from '@/api/client';
import type { PaginatedResponse } from '@/types';
import type { StoredPermission } from './permissionWrites';
import { usePermissionTables, type PermissionStore } from './usePermissionTables';

interface UserPermission extends StoredPermission {
  id: number;
}

/** The list routes have no user filter, so every page is read: a row missed here would be created twice. */
async function everyRow<T>(list: (params: { page: number; page_size: number }) => Promise<PaginatedResponse<T>>): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; ; page++) {
    const res = await list({ page, page_size: 1000 });
    out.push(...res.items);
    if (res.current_page >= res.last_page || res.items.length === 0) return out;
  }
}

/** `Groups_Permissions` and `Monitors_Permissions`: one route each, rows addressed by their own id. */
const USER_ROWS: PermissionStore<UserPermission> = {
  key: (kind, userId) => [kind === 'group' ? 'groups-permissions' : 'monitors-permissions', 'user', userId],
  list: async (kind, userId) =>
    kind === 'group'
      ? (await everyRow(listGroupsPermissions))
          .filter((r) => r.user_id === userId)
          .map((r) => ({ id: r.id, target_id: r.group_id, permission: r.permission }))
      : (await everyRow(listMonitorsPermissions))
          .filter((r) => r.user_id === userId)
          .map((r) => ({ id: r.id, target_id: r.monitor_id, permission: r.permission })),
  send: async (userId, w, stored) => {
    if (w.op === 'delete') {
      try {
        if (stored) await (w.kind === 'group' ? deleteGroupPermission(stored.id) : deleteMonitorPermission(stored.id));
      } catch (e) {
        // Already gone is what a delete is for.
        if (!(e instanceof ApiClientError && e.status === 404)) throw e;
      }
      return null;
    }
    const { targetId, permission } = w;
    const row = w.kind === 'group'
      ? stored
        ? await updateGroupPermission(stored.id, permission)
        : await createGroupPermission({ group_id: targetId, user_id: userId, permission })
      : stored
        ? await updateMonitorPermission(stored.id, permission)
        : await createMonitorPermission({ monitor_id: targetId, user_id: userId, permission });
    return { id: row.id, target_id: targetId, permission };
  },
};

/** The user editor's Groups Permissions and Monitor Permissions tables (`user.php`). */
export function useUserPermissionTables(userId: number) {
  return usePermissionTables(userId, USER_ROWS, { readHiddenGroups: true });
}
