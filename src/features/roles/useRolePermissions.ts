import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listGroupMonitors, listGroups } from '@/api/groups';
import { getMonitors } from '@/api/monitors';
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
import { usePerms } from '@/features/auth/usePerms';
import { buildGroupTree } from '@/features/groups/tree';
import { INHERIT_LEVEL_OPTIONS } from '@/features/users/permissions';
import { useAuthStore } from '@/stores/auth';
import { isDeleted } from '@/types';
import {
  applyWrites,
  permissionWrites,
  rowsByTarget,
  storedLevel,
  type RolePermissionKind,
  type RolePermissionWrite,
} from './rolePermissions';

/** Same keys and requests as the user editor's permission tabs: one cache entry each. */
const GROUPS_KEY = ['groups', 'for-permissions'] as const;
const GROUP_MONITORS_KEY = ['groups-monitors', 'for-permissions'] as const;
const MONITORS_KEY = ['monitors', 'for-permissions'] as const;
const ALL = { page: 1, page_size: 1000 };

export const roleMonitorPermsKey = (roleId: number) => ['roles', roleId, 'monitors-permissions'] as const;
export const roleGroupPermsKey = (roleId: number) => ['roles', roleId, 'groups-permissions'] as const;

/** `Inherit`, `None`, `View`, `Edit`: legacy `role.php`'s `$inve`, in its order. */
export const ROLE_TARGET_LEVELS = INHERIT_LEVEL_OPTIONS;

export interface RoleGroupPermissionRow {
  id: number;
  name: string;
  /** 0 for a top-level group; legacy indents a child one empty cell per level. */
  depth: number;
  /** "Front Door, Driveway": legacy's Monitors column. */
  monitorNames: string;
  value: string;
}

export interface RoleMonitorPermissionRow {
  id: number;
  name: string;
  value: string;
}

type Draft = Record<RolePermissionKind, Record<number, string>>;
const EMPTY_DRAFT: Draft = { group: {}, monitor: {} };

/**
 * The role editor's Groups Permissions and Monitor Permissions tables
 * (`role.php`, zm-api#196). Edits sit in a local draft over the stored rows
 * until `write(roleId)` runs, which sends only the rows that changed: PUT a
 * level, DELETE a row set back to Inherit. `roleId` 0 is a new role: it has
 * no rows yet, every target starts at Inherit, and the editor calls
 * `write` with the id the create returned.
 *
 * As in legacy, the groups table only shows to a user who can edit groups.
 */
export function useRolePermissions(roleId: number) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { can } = usePerms();
  const showGroups = can('groups', 'Edit');
  const queryClient = useQueryClient();
  const isNew = roleId === 0;

  const monitorsQ = useQuery({ queryKey: MONITORS_KEY, queryFn: () => getMonitors(ALL), enabled: isAuthenticated });
  const groupsQ = useQuery({
    queryKey: GROUPS_KEY,
    queryFn: () => listGroups(ALL),
    enabled: isAuthenticated && showGroups,
  });
  const groupMonitorsQ = useQuery({
    queryKey: GROUP_MONITORS_KEY,
    queryFn: () => listGroupMonitors(ALL),
    enabled: isAuthenticated && showGroups,
  });
  const monPermsQ = useQuery({
    queryKey: roleMonitorPermsKey(roleId),
    queryFn: () => listRoleMonitorPermissions(roleId),
    enabled: isAuthenticated && !isNew,
  });
  const grpPermsQ = useQuery({
    queryKey: roleGroupPermsKey(roleId),
    queryFn: () => listRoleGroupPermissions(roleId),
    enabled: isAuthenticated && !isNew && showGroups,
  });

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const storedMon = useMemo(() => rowsByTarget(monPermsQ.data), [monPermsQ.data]);
  const storedGrp = useMemo(() => rowsByTarget(grpPermsQ.data), [grpPermsQ.data]);

  const monitorNameById = useMemo(() => {
    const out = new Map<number, string>();
    // `monitorIdsToNames` reads `WHERE Deleted=false` (functions.php).
    for (const m of monitorsQ.data?.items ?? []) if (!isDeleted(m)) out.set(m.id, m.name);
    return out;
  }, [monitorsQ.data]);

  /** `Monitor::find(['Deleted'=>0], ['order'=>'Sequence ASC'])`. */
  const monitorRows: RoleMonitorPermissionRow[] = useMemo(
    () =>
      (monitorsQ.data?.items ?? [])
        .filter((m) => !isDeleted(m))
        .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0) || a.id - b.id)
        .map((m) => ({ id: m.id, name: m.name, value: draft.monitor[m.id] ?? storedLevel(storedMon, m.id) })),
    [monitorsQ.data, draft.monitor, storedMon],
  );

  const groupRows: RoleGroupPermissionRow[] = useMemo(() => {
    if (!showGroups) return [];
    const namesByGroup = new Map<number, string[]>();
    for (const gm of groupMonitorsQ.data?.items ?? []) {
      const name = monitorNameById.get(gm.monitor_id);
      if (name === undefined) continue;
      namesByGroup.set(gm.group_id, [...(namesByGroup.get(gm.group_id) ?? []), name]);
    }
    return buildGroupTree(groupsQ.data?.items ?? []).map(({ group, depth }) => ({
      id: group.id,
      name: group.name,
      depth,
      monitorNames: (namesByGroup.get(group.id) ?? []).join(', '),
      value: draft.group[group.id] ?? storedLevel(storedGrp, group.id),
    }));
  }, [showGroups, groupsQ.data, groupMonitorsQ.data, monitorNameById, draft.group, storedGrp]);

  const setLevel = (kind: RolePermissionKind, targetId: number, level: string) =>
    setDraft((d) => ({ ...d, [kind]: { ...d[kind], [targetId]: level } }));

  const pending = (): RolePermissionWrite[] => [
    ...(showGroups ? permissionWrites('group', storedGrp, draft.group) : []),
    ...permissionWrites('monitor', storedMon, draft.monitor),
  ];

  /** Legacy's own label for a row: "3 Outside" for a group, the name for a monitor. */
  const labelFor = (w: RolePermissionWrite): string => {
    if (w.kind === 'monitor') return monitorNameById.get(w.targetId) ?? `#${w.targetId}`;
    const g = groupsQ.data?.items.find((x) => x.id === w.targetId);
    return g ? `${g.id} ${g.name}` : `#${w.targetId}`;
  };

  /**
   * Send the pending writes for `targetRoleId` and report the ones that
   * failed. Rows that went through are folded into the cached lists and
   * dropped from the draft; failed rows keep the user's choice, so Save
   * again retries exactly those.
   */
  const write = async (targetRoleId: number): Promise<{ failed: RolePermissionWrite[]; failedLabels: string[] }> => {
    const writes = pending();
    if (writes.length === 0) return { failed: [], failedLabels: [] };

    const results = await Promise.allSettled(writes.map((w) => send(targetRoleId, w)));
    const done: Array<{ write: RolePermissionWrite; saved?: RolePermission }> = [];
    const failed: RolePermissionWrite[] = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') done.push({ write: writes[i], saved: r.value ?? undefined });
      else failed.push(writes[i]);
    });

    for (const kind of ['group', 'monitor'] as const) {
      const mine = done.filter((d) => d.write.kind === kind);
      if (mine.length === 0) continue;
      const key = kind === 'group' ? roleGroupPermsKey(targetRoleId) : roleMonitorPermsKey(targetRoleId);
      queryClient.setQueryData<RolePermission[]>(key, (old) => applyWrites(old, mine));
    }
    setDraft((d) => {
      const next: Draft = { group: { ...d.group }, monitor: { ...d.monitor } };
      // A row edited again while its write was out keeps the newer edit.
      for (const { write: w } of done) {
        if (next[w.kind][w.targetId] === w.permission) delete next[w.kind][w.targetId];
      }
      return next;
    });
    return { failed, failedLabels: failed.map(labelFor) };
  };

  const isError = monitorsQ.isError || monPermsQ.isError || (showGroups && (groupsQ.isError || groupMonitorsQ.isError || grpPermsQ.isError));

  return {
    showGroups,
    isLoading:
      monitorsQ.isLoading ||
      monPermsQ.isLoading ||
      (showGroups && (groupsQ.isLoading || groupMonitorsQ.isLoading || grpPermsQ.isLoading)),
    /** A list failed to load: the tables are read-only, since a diff against nothing would be wrong. */
    isError,
    groupRows,
    monitorRows,
    levels: ROLE_TARGET_LEVELS,
    setGroupLevel: (groupId: number, level: string) => setLevel('group', groupId, level),
    setMonitorLevel: (monitorId: number, level: string) => setLevel('monitor', monitorId, level),
    hasChanges: pending().length > 0,
    write,
    reset: () => {
      setDraft(EMPTY_DRAFT);
      void monitorsQ.refetch();
      if (!isNew) void monPermsQ.refetch();
      if (showGroups) {
        void groupsQ.refetch();
        void groupMonitorsQ.refetch();
        if (!isNew) void grpPermsQ.refetch();
      }
    },
  };
}

/** One write. A DELETE that finds no row (404) has already reached Inherit. */
async function send(roleId: number, w: RolePermissionWrite): Promise<RolePermission | null> {
  if (w.op === 'put') {
    return w.kind === 'group'
      ? setRoleGroupPermission(roleId, w.targetId, w.permission)
      : setRoleMonitorPermission(roleId, w.targetId, w.permission);
  }
  try {
    if (w.kind === 'group') await clearRoleGroupPermission(roleId, w.targetId);
    else await clearRoleMonitorPermission(roleId, w.targetId);
  } catch (e) {
    if (!(e instanceof ApiClientError && e.status === 404)) throw e;
  }
  return null;
}
