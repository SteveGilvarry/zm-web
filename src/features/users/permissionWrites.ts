/** Which table a row belongs to: the owner's group rows or its monitor rows. */
export type PermissionKind = 'group' | 'monitor';

/** The part of a stored row these rules need, whoever owns it (a role or a user). */
export interface StoredPermission {
  target_id: number;
  permission: string;
}

/** One request the save sends: PUT a level, or DELETE the row to go back to Inherit. */
export interface PermissionWrite {
  kind: PermissionKind;
  targetId: number;
  op: 'put' | 'delete';
  /** The level the row ends at; `Inherit` for a delete. */
  permission: string;
}

/** target id → stored row. A target with no row is `Inherit`. */
export function rowsByTarget<R extends StoredPermission>(rows: readonly R[] | undefined): Map<number, R> {
  return new Map((rows ?? []).map((r) => [r.target_id, r]));
}

export function storedLevel(stored: ReadonlyMap<number, StoredPermission>, targetId: number): string {
  return stored.get(targetId)?.permission || 'Inherit';
}

/**
 * The writes that take `stored` to `draft`, and nothing else: a draft level
 * equal to the stored one sends nothing, `Inherit` over a stored row deletes
 * it, any other change PUTs. Legacy `actions/role.php` saves an `Inherit`
 * row instead of deleting; with no row zm-api reads `Inherit` too, so the
 * effect is the same and the table stays free of rows that say nothing.
 */
export function permissionWrites(
  kind: PermissionKind,
  stored: ReadonlyMap<number, StoredPermission>,
  draft: Readonly<Record<number, string>>,
): PermissionWrite[] {
  const out: PermissionWrite[] = [];
  for (const [key, level] of Object.entries(draft)) {
    const targetId = Number(key);
    if (level === storedLevel(stored, targetId)) continue;
    if (level === 'Inherit') out.push({ kind, targetId, op: 'delete', permission: 'Inherit' });
    else out.push({ kind, targetId, op: 'put', permission: level });
  }
  return out;
}

/** `rows` after the writes that went through: PUT replaces or adds, DELETE drops. */
export function applyWrites<R extends StoredPermission>(
  rows: readonly R[] | undefined,
  done: ReadonlyArray<{ write: PermissionWrite; saved?: R }>,
): R[] {
  const byTarget = rowsByTarget(rows);
  for (const { write, saved } of done) {
    if (write.op === 'delete') byTarget.delete(write.targetId);
    else if (saved) byTarget.set(write.targetId, saved);
  }
  return [...byTarget.values()];
}
