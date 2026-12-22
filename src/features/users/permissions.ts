import type { ReactNode } from 'react';
import i18next from '@/i18n';

/**
 * The eight top-level permission keys ZoneMinder grades a user on.
 * Order matches the legacy UI so the grid lines up with what operators
 * expect after migrating from the PHP skin.
 */
export const PERMISSION_NAMES = [
  'stream',
  'events',
  'control',
  'monitors',
  'groups',
  'devices',
  'snapshots',
  'system',
] as const;

export type PermissionName = (typeof PERMISSION_NAMES)[number];

/** Three-level permission options used by every permission except `monitors`. */
export const LEVEL_OPTIONS = ['None', 'View', 'Edit'] as const;

/** Four-level options — `monitors` adds `Create`. */
export const MONITOR_LEVEL_OPTIONS = ['None', 'View', 'Edit', 'Create'] as const;

/** Levels used by per-group / per-monitor matrices (`Inherit` falls back to global). */
export const INHERIT_LEVEL_OPTIONS = ['Inherit', 'None', 'View', 'Edit'] as const;

/** Pretty label for each top-level permission. Built per call so `t()` sees literal keys. */
function nameLabels(): Record<PermissionName, string> {
  const t = i18next.t.bind(i18next);
  return {
    stream: t('Stream'),
    events: t('Events'),
    control: t('Control'),
    monitors: t('Monitors'),
    groups: t('Groups'),
    devices: t('Devices'),
    snapshots: t('Snapshots'),
    system: t('System'),
  };
}

function nameHints(): Record<PermissionName, string> {
  const t = i18next.t.bind(i18next);
  return {
    stream: t('Live view'),
    events: t('Recorded events'),
    control: t('PTZ'),
    monitors: t('Cameras (Create adds new ones)'),
    groups: t('Group definitions'),
    devices: t('X10 / device admin'),
    snapshots: t('Snapshot capture'),
    system: t('Options, users, servers, storage'),
  };
}

export interface PermissionMatrixRow {
  /** Stable key for React reconciliation. */
  key: string;
  /** Label shown in the leftmost (sticky) column. */
  label: string;
  /** Optional sub-label rendered under `label` in a muted style. */
  sublabel?: string;
  /** Tree depth (0 = root) — indents the label like legacy's group table. */
  depth?: number;
  /** Current selected level for this row. */
  value: string;
  /** Allowed levels for this row (e.g. `monitors` includes `Create`). */
  options: readonly string[];
  /** Optional right-most cell rendered in a separate column. */
  trailing?: ReactNode;
}

/** Build the rows for the top-level 8-permission grid from a `UserResponse`. */
export function buildTopLevelRows(
  user: { stream: string; events: string; control: string; monitors: string;
          groups: string; devices: string; snapshots: string; system: string },
): PermissionMatrixRow[] {
  const valueOf: Record<PermissionName, string> = {
    stream: user.stream,
    events: user.events,
    control: user.control,
    monitors: user.monitors,
    groups: user.groups,
    devices: user.devices,
    snapshots: user.snapshots,
    system: user.system,
  };
  const labels = nameLabels();
  const hints = nameHints();
  return PERMISSION_NAMES.map((name) => ({
    key: name,
    label: labels[name],
    sublabel: hints[name],
    value: valueOf[name] || 'None',
    // Stream is technically None/View only in legacy, but the backend
    // stores a free string. We render the same 4-column header
    // everywhere and just hide cells that aren't valid for the row.
    options:
      name === 'monitors'
        ? MONITOR_LEVEL_OPTIONS
        : name === 'stream'
        ? (['None', 'View'] as const)
        : LEVEL_OPTIONS,
  }));
}

/* ----- Effective permission helper -------------------------------------- */

const RANK: Record<string, number> = { None: 0, View: 1, Edit: 2, Create: 3 };

/** Rows on one owner (a user or a role), by target id. A missing id is `Inherit`. */
export type Grants = Readonly<Record<number, string>>;

/** What a user's role adds: its own rows and its Monitors level. */
export interface RoleGrants {
  monitors: string;
  monitorPermissions: Grants;
  groupPermissions: Grants;
}

/** None on any group wins, then Edit, then View; null when no group says anything. */
function groupLevel(groupIds: readonly number[], permissions: Grants): string | null {
  const set = new Set(groupIds.map((id) => permissions[id]));
  return ['None', 'Edit', 'View'].find((level) => set.has(level)) ?? null;
}

/**
 * The level a user ends up with on one monitor, as legacy
 * `Monitor::effectivePermission($user)` and zm-api's monitor ACL work it
 * out. The first of these that says something other than `Inherit`:
 *
 * 1. the user's row for the monitor,
 * 2. the user's rows for the groups that hold it,
 * 3. the role's row for the monitor,
 * 4. the role's rows for those groups,
 * 5. the higher of the user's and the role's Monitors level.
 */
export function computeEffectivePermission(args: {
  monitorId: number;
  /** Every group that covers the monitor, parents of its groups included. */
  groupIds: readonly number[];
  monitorPermissions: Grants;
  groupPermissions: Grants;
  /** The user's own global `monitors` level. */
  globalMonitors: string;
  role?: RoleGrants | null;
}): string {
  const { monitorId, groupIds, role } = args;
  const own = args.monitorPermissions[monitorId];
  if (own && own !== 'Inherit') return own;
  const byGroup = groupLevel(groupIds, args.groupPermissions);
  if (byGroup) return byGroup;
  const global = args.globalMonitors || 'None';
  if (!role) return global;

  const roleOwn = role.monitorPermissions[monitorId];
  if (roleOwn && roleOwn !== 'Inherit') return roleOwn;
  const roleByGroup = groupLevel(groupIds, role.groupPermissions);
  if (roleByGroup) return roleByGroup;
  return (RANK[role.monitors] ?? 0) > (RANK[global] ?? 0) ? role.monitors : global;
}
