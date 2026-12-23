import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePerms } from '@/features/auth/usePerms';
import { buildGroupTree } from '@/features/groups/tree';
import { useAuthStore } from '@/stores/auth';
import {
  applyWrites,
  permissionWrites,
  rowsByTarget,
  storedLevel,
  type PermissionKind,
  type PermissionWrite,
  type StoredPermission,
} from './permissionWrites';
import { INHERIT_LEVEL_OPTIONS, type Grants } from './permissions';
import { usePermissionTargets } from './usePermissionTargets';

/** Where one kind of owner (roles, users) keeps its rows. */
export interface PermissionStore<R extends StoredPermission> {
  key: (kind: PermissionKind, ownerId: number) => readonly unknown[];
  list: (kind: PermissionKind, ownerId: number) => Promise<R[]>;
  /** One write; `stored` is the row it replaces. Null after a delete. */
  send: (ownerId: number, write: PermissionWrite, stored: R | undefined) => Promise<R | null>;
}

export interface GroupPermissionRow {
  id: number;
  name: string;
  /** 0 for a top-level group; legacy indents a child one empty cell per level. */
  depth: number;
  /** "Front Door, Driveway": legacy's Monitors column, child groups' monitors included. */
  monitorNames: string;
  value: string;
}

export interface MonitorPermissionRow {
  id: number;
  name: string;
  value: string;
}

type Draft = Record<PermissionKind, Record<number, string>>;
const EMPTY_DRAFT: Draft = { group: {}, monitor: {} };

/**
 * The Groups Permissions and Monitor Permissions tables of `role.php` and
 * `user.php`. Edits sit in a local draft over the stored rows until
 * `write(ownerId)` runs, which sends only the rows that changed. `ownerId`
 * 0 is a new owner: it has no rows yet, every target starts at Inherit,
 * and the editor calls `write` with the id the create returned.
 *
 * As in legacy, the groups table only shows to someone who can edit groups.
 * `readHiddenGroups` still loads the rows for someone who can only view
 * them: the user editor's effective levels depend on them.
 */
export function usePermissionTables<R extends StoredPermission>(
  ownerId: number,
  store: PermissionStore<R>,
  { readHiddenGroups = false }: { readHiddenGroups?: boolean } = {},
) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { can } = usePerms();
  const showGroups = can('groups', 'Edit');
  const readGroups = showGroups || (readHiddenGroups && can('groups', 'View'));
  const queryClient = useQueryClient();
  const isNew = ownerId === 0;
  const targets = usePermissionTargets(readGroups);

  const monPermsQ = useQuery({
    queryKey: store.key('monitor', ownerId),
    queryFn: () => store.list('monitor', ownerId),
    enabled: isAuthenticated && !isNew,
  });
  const grpPermsQ = useQuery({
    queryKey: store.key('group', ownerId),
    queryFn: () => store.list('group', ownerId),
    enabled: isAuthenticated && !isNew && readGroups,
  });

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const storedMon = useMemo(() => rowsByTarget(monPermsQ.data), [monPermsQ.data]);
  const storedGrp = useMemo(() => rowsByTarget(grpPermsQ.data), [grpPermsQ.data]);
  const stored = { group: storedGrp, monitor: storedMon };

  const monitorNameById = useMemo(() => new Map(targets.monitors.map((m) => [m.id, m.name])), [targets.monitors]);

  const monitorRows: MonitorPermissionRow[] = useMemo(
    () =>
      targets.monitors.map((m) => ({
        id: m.id,
        name: m.name,
        value: draft.monitor[m.id] ?? storedLevel(storedMon, m.id),
      })),
    [targets.monitors, draft.monitor, storedMon],
  );

  const groupRows: GroupPermissionRow[] = useMemo(() => {
    if (!showGroups) return [];
    return buildGroupTree(targets.groups).map(({ group, depth }) => ({
      id: group.id,
      name: group.name,
      depth,
      // `monitorIdsToNames` reads `WHERE Deleted=false`: an id it cannot name is left out.
      monitorNames: (targets.monitorIds.get(group.id) ?? [])
        .map((id) => monitorNameById.get(id))
        .filter((name) => name !== undefined)
        .join(', '),
      value: draft.group[group.id] ?? storedLevel(storedGrp, group.id),
    }));
  }, [showGroups, targets.groups, targets.monitorIds, monitorNameById, draft.group, storedGrp]);

  /** Every row as it would be after a save, by target id. */
  const grants: Record<PermissionKind, Grants> = useMemo(() => {
    const levels = (rows: Map<number, R>, edits: Record<number, string>) => ({
      ...Object.fromEntries([...rows].map(([id, r]) => [id, r.permission])),
      ...edits,
    });
    return { group: levels(storedGrp, draft.group), monitor: levels(storedMon, draft.monitor) };
  }, [storedGrp, storedMon, draft]);

  const setLevel = (kind: PermissionKind, targetId: number, level: string) =>
    setDraft((d) => ({ ...d, [kind]: { ...d[kind], [targetId]: level } }));

  const pending = (): PermissionWrite[] => [
    ...(showGroups ? permissionWrites('group', storedGrp, draft.group) : []),
    ...permissionWrites('monitor', storedMon, draft.monitor),
  ];

  /** Legacy's own label for a row: "3 Outside" for a group, the name for a monitor. */
  const labelFor = (w: PermissionWrite): string => {
    if (w.kind === 'monitor') return monitorNameById.get(w.targetId) ?? `#${w.targetId}`;
    const g = targets.groups.find((x) => x.id === w.targetId);
    return g ? `${g.id} ${g.name}` : `#${w.targetId}`;
  };

  /**
   * Send the pending writes for `targetOwnerId` and report which went
   * through and which failed. Rows that went through are folded into the
   * cached lists and dropped from the draft; failed rows keep the user's
   * choice, so Save again retries exactly those.
   */
  const write = async (targetOwnerId: number): Promise<{ savedLabels: string[]; failedLabels: string[] }> => {
    const writes = pending();
    if (writes.length === 0) return { savedLabels: [], failedLabels: [] };

    const results = await Promise.allSettled(
      writes.map((w) => store.send(targetOwnerId, w, stored[w.kind].get(w.targetId))),
    );
    const done: Array<{ write: PermissionWrite; saved?: R }> = [];
    const failed: PermissionWrite[] = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') done.push({ write: writes[i], saved: r.value ?? undefined });
      else failed.push(writes[i]);
    });

    for (const kind of ['group', 'monitor'] as const) {
      const mine = done.filter((d) => d.write.kind === kind);
      if (mine.length === 0) continue;
      queryClient.setQueryData<R[]>(store.key(kind, targetOwnerId), (old) => applyWrites(old, mine));
    }
    setDraft((d) => {
      const next: Draft = { group: { ...d.group }, monitor: { ...d.monitor } };
      // A row edited again while its write was out keeps the newer edit.
      for (const { write: w } of done) {
        if (next[w.kind][w.targetId] === w.permission) delete next[w.kind][w.targetId];
      }
      return next;
    });
    return { savedLabels: done.map((d) => labelFor(d.write)), failedLabels: failed.map(labelFor) };
  };

  return {
    showGroups,
    /** False when the groups cannot be read, so a level that depends on them is unknown. */
    readGroups,
    isLoading: targets.isLoading || monPermsQ.isLoading || grpPermsQ.isLoading,
    /** A list failed to load: the tables are read-only, since a diff against nothing would be wrong. */
    isError: targets.isError || monPermsQ.isError || grpPermsQ.isError,
    groupRows,
    monitorRows,
    grants,
    /** Monitor id → every group that covers it. */
    groupIds: targets.groupIds,
    /** `Inherit`, `None`, `View`, `Edit`: legacy's `$inve`, in its order. */
    levels: INHERIT_LEVEL_OPTIONS,
    setGroupLevel: (groupId: number, level: string) => setLevel('group', groupId, level),
    setMonitorLevel: (monitorId: number, level: string) => setLevel('monitor', monitorId, level),
    hasChanges: pending().length > 0,
    write,
    reset: () => {
      setDraft(EMPTY_DRAFT);
      targets.refetch();
      if (isNew) return;
      void monPermsQ.refetch();
      if (readGroups) void grpPermsQ.refetch();
    },
  };
}
