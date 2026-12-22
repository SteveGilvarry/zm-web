import type { Group } from '@/api/groups';
import { isDeleted, type Monitor } from '@/types';
import type { MonitorRuntime } from './useMonitorStatuses';

/**
 * Wire values of legacy's Status select (`_monitor_filters.php:330`): the
 * runtime state from `/monitor-status`, plus `Deleted`, the pseudo-status for
 * soft-deleted monitors. Labels are translated where they are shown.
 */
export const RUNTIME_STATUS_TOKENS = ['Unknown', 'NotRunning', 'Running', 'Connected', 'Deleted'] as const;

/** The Status token for soft-deleted monitors. */
export const DELETED_TOKEN = 'Deleted';

export interface MonitorFilterSelections {
  groupIds: number[];
  /** Name, as a regular expression, or a substring when it does not compile. */
  name?: string;
  capturing: string[];
  analysing: string[];
  recording: string[];
  /** Runtime status tokens (`RUNTIME_STATUS_TOKENS`). */
  status: string[];
  /** Text over the source host or device and the path, read like `name`. */
  source?: string;
  monitorIds: number[];
}

export interface MonitorFilterContext {
  /** Map of group id to the monitor ids in that group. */
  groupMembership: Map<number, Set<number>>;
  /** Every group, so a picked group brings in its descendants. */
  groups?: Group[];
  /** `/monitor-status` rows by monitor id, for the Status term. */
  runtimeById?: Record<number, MonitorRuntime>;
}

/**
 * The stored ids that still name something. The filter outlives the browser
 * session, so a group, server or storage area can be deleted while it is
 * picked; its id would match no monitor and empty every page. When the list
 * cannot be loaded at all (`failed`, a grant without Groups for one) nothing
 * can be checked or shown, so the term is dropped. While it is loading, or
 * when it has more rows than were fetched, the pick stands.
 */
export function livePicks<T extends string | number>(
  picked: T[],
  known: { items: Array<{ id: number }>; total: number } | undefined,
  failed: boolean,
): T[] {
  if (picked.length === 0) return picked;
  if (!known) return failed ? [] : picked;
  if (known.items.length < known.total) return picked;
  return picked.filter((id) => known.items.some((x) => String(x.id) === String(id)));
}

/** "text or regular expression": a bad regex degrades to a substring match. */
export function matchesText(pattern: string, value: string | null | undefined): boolean {
  if (!pattern) return true;
  const v = value ?? '';
  try {
    return new RegExp(pattern, 'i').test(v);
  } catch {
    return v.toLowerCase().includes(pattern.toLowerCase());
  }
}

/**
 * Legacy "Source" column text: host for network cameras, device for local
 * ones. Ffmpeg monitors usually carry the whole URL in `path` and no host,
 * so the hostname is lifted out of it (legacy does the same in `Monitor.php`).
 */
export function monitorSource(m: Pick<Monitor, 'host' | 'device' | 'path' | 'type'>): string {
  if (m.type === 'Local') return m.device ?? '';
  if (m.host) return m.host;
  if (!m.path) return '';
  try {
    return new URL(m.path).hostname || m.path;
  } catch {
    return m.path;
  }
}

/**
 * `Group::get_group_sql` in 1.39.59: the picked groups and every group below
 * them. A parent loop in the data stops the walk instead of hanging it.
 */
export function descendantGroupIds(picked: number[], groups: Group[]): number[] {
  const seen = new Set(picked);
  let frontier = picked;
  while (frontier.length) {
    const next: number[] = [];
    for (const g of groups) {
      if (g.parent_id != null && frontier.includes(g.parent_id) && !seen.has(g.id)) {
        seen.add(g.id);
        next.push(g.id);
      }
    }
    frontier = next;
  }
  return [...seen];
}

/**
 * Apply every term to the monitor list. Values within a term OR-combine
 * (Capturing: Always OR Ondemand); different terms AND-combine. An empty term
 * lets every monitor through.
 */
export function filterMonitors(
  monitors: Monitor[],
  selections: MonitorFilterSelections,
  context: MonitorFilterContext,
): Monitor[] {
  const {
    groupIds, name = '', capturing, analysing, recording, status, source = '', monitorIds,
  } = selections;
  const { groupMembership, groups, runtimeById = {} } = context;

  // The monitor ids reachable through the picked groups and their children.
  let groupGate: Set<number> | null = null;
  if (groupIds.length) {
    groupGate = new Set<number>();
    for (const gid of groups ? descendantGroupIds(groupIds, groups) : groupIds) {
      groupMembership.get(gid)?.forEach((id) => groupGate!.add(id));
    }
  }

  const includeDeleted = status.includes(DELETED_TOKEN);
  const runtimeStatuses = status.filter((s) => s !== DELETED_TOKEN);

  return monitors.filter((m) => {
    if (groupGate && !groupGate.has(m.id))                         return false;
    if (!matchesText(name, m.name))                                return false;
    if (capturing.length && !capturing.includes(m.capturing))      return false;
    if (analysing.length && !analysing.includes(m.analysing))      return false;
    if (recording.length && !recording.includes(m.recording))      return false;
    if (monitorIds.length && !monitorIds.includes(m.id))           return false;
    // Legacy tries `Source()` first, then the full `Path`.
    if (source && !matchesText(source, monitorSource(m)) && !matchesText(source, m.path)) {
      return false;
    }

    if (status.length) {
      // Legacy: `(… AND Status IN …) OR Deleted=true`. A deleted monitor
      // shows only while Deleted is picked, whatever else is; a live one
      // needs one of the runtime states.
      if (isDeleted(m)) return includeDeleted;
      if (runtimeStatuses.length === 0) return false;
      // `COALESCE(Status, 'NotRunning')`: no runtime row counts as Not Running.
      const state = runtimeById[m.id]?.status ?? 'NotRunning';
      if (!runtimeStatuses.includes(state)) return false;
    }
    // With no status picked, deleted rows pass like any other: the classic
    // row runs its own `Deleted` logic after this, and the modern hook only
    // puts deleted rows in the pool while Deleted is picked.
    return true;
  });
}

export interface MonitorFilterOutcome {
  /** The Monitor term's options: monitors passing every other term. */
  monitorOptions: Monitor[];
  /** Monitors passing every term. */
  filtered: Monitor[];
}

/**
 * The whole filter as legacy builds it: the Monitor list holds only monitors
 * passing the other terms, and a Monitor pick none of which survives them is
 * dropped (`$found_selected_monitor`) rather than emptying the page.
 */
export function applyMonitorFilter(
  monitors: Monitor[],
  selections: MonitorFilterSelections,
  context: MonitorFilterContext,
): MonitorFilterOutcome {
  const monitorOptions = filterMonitors(monitors, { ...selections, monitorIds: [] }, context);
  const picked = new Set(selections.monitorIds);
  if (picked.size === 0) return { monitorOptions, filtered: monitorOptions };
  const hit = monitorOptions.filter((m) => picked.has(m.id));
  return { monitorOptions, filtered: hit.length ? hit : monitorOptions };
}
