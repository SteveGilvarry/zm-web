/**
 * The `?group=` search value of Montage, Montage Review and Cycle: one group
 * id, or several as `1,2` (legacy `GroupId[]=1&GroupId[]=2`). Junk is dropped;
 * undefined when nothing is left.
 */
export function parseGroupSearch(value: unknown): number | string | undefined {
  const ids = groupIdsFromSearchValue(value);
  if (ids.length === 0) return undefined;
  return ids.length === 1 ? ids[0] : ids.join(',');
}

/** The same value as a list of ids. */
export function groupIdsFromSearchValue(value: unknown): number[] {
  if (typeof value !== 'number' && typeof value !== 'string') return [];
  const ids = String(value).split(',').map((v) => (v.trim() === '' ? NaN : Number(v)));
  return [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
}
