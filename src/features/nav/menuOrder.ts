import type { SystemMenuEntry } from './useSystemMenu';

/**
 * A shell's own nav list against the operator's menu (Options → Menu).
 * Items tied to a `MenuItems` key take the menu's order among the slots
 * such items hold, so a shell keeps its own grouping; items with no key
 * (pages legacy keeps off the navbar) stay where they are. A key the menu
 * leaves out is a hidden row: the item goes, its page stays reachable by
 * URL. A custom label replaces the caption exactly as stored.
 *
 * `entries` null (loading, failed) or empty (no rows, where legacy renders
 * its defaults) leaves the list untouched.
 */
export function orderByMenu<T extends { label: string; menuKey?: string }>(
  items: T[],
  entries: SystemMenuEntry[] | null,
): T[] {
  if (!entries || entries.length === 0) return items;
  const index = new Map(entries.map((e, i) => [e.key, i]));
  const kept = items
    .filter((i) => i.menuKey != null && index.has(i.menuKey))
    .sort((a, b) => index.get(a.menuKey!)! - index.get(b.menuKey!)!);
  const out: T[] = [];
  for (const item of items) {
    if (item.menuKey == null) {
      out.push(item);
      continue;
    }
    const next = kept.shift();
    if (!next) continue;
    const custom = entries[index.get(next.menuKey!)!].customLabel;
    out.push(custom != null ? { ...next, label: custom } : next);
  }
  return out;
}

/**
 * Rows the operator added that lead somewhere: one of the dashboard's
 * routes or an http(s) link. A custom key with neither (legacy's
 * `?view=<key>`) has no page here.
 */
export function menuLinks(entries: SystemMenuEntry[] | null): SystemMenuEntry[] {
  return (entries ?? []).filter(
    (e) => !e.builtin && e.link != null && (e.external || e.link.startsWith('/')),
  );
}
