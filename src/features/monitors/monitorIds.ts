/** `?ids=1,2` of `/monitors/edit`: `4`, `'4,7'` or `[4, 7]` as a list, malformed entries dropped. */
export function parseMonitorIds(raw: unknown): number[] {
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [raw];
  const ids = parts.map((p) => (typeof p === 'number' ? p : typeof p === 'string' && p.trim() !== '' ? Number(p) : NaN));
  return [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
}

/** The list as the URL carries it: `1,2`, or a bare number (a digits-only string would be quoted). */
export function monitorIdsParam(ids: number[]): string | number | undefined {
  if (ids.length === 0) return undefined;
  return ids.length === 1 ? ids[0] : ids.join(',');
}
