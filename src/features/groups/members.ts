import type { Group } from '@/api/groups';
import { getDescendantIds } from './tree';

/**
 * Group id → the monitors a permission on it covers: its own and those of
 * the groups below it, each once (legacy `Group::MonitorIds()`; zm-api's
 * monitor ACL reads grants the same way).
 */
export function monitorIdsByGroup(
  groups: Group[],
  links: ReadonlyArray<{ group_id: number; monitor_id: number }>,
): Map<number, number[]> {
  const own = new Map<number, number[]>();
  for (const l of links) own.set(l.group_id, [...(own.get(l.group_id) ?? []), l.monitor_id]);
  return new Map(
    groups.map((g) => [
      g.id,
      [...new Set([g.id, ...getDescendantIds(groups, g.id)].flatMap((id) => own.get(id) ?? []))],
    ]),
  );
}
