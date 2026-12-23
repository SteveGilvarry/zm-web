import { BUILTIN_MENU_KEYS } from '@/features/menu/menuDefaults';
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

/**
 * Whether the operator changed the menu's order: a built-in row stands
 * before one the default menu puts ahead of it, or a row they added stands
 * among the built-ins. Hiding or relabelling rows is not a new order.
 */
export function isMenuReordered(entries: SystemMenuEntry[] | null): boolean {
  const rank = (e: SystemMenuEntry) =>
    (e.builtin ? (BUILTIN_MENU_KEYS as readonly string[]).indexOf(e.key) : BUILTIN_MENU_KEYS.length);
  return (entries ?? []).some((e, i, all) => i > 0 && rank(e) < rank(all[i - 1]));
}

/**
 * A grouped nav list in the menu's own order. The entries with a menu row,
 * and the operator's `links`, make one list with no heading, exactly as the
 * menu has them. `afterConsole` names the one page legacy has no row for but
 * whose place is beside the console. Everything else without a row keeps its
 * group, below.
 */
export function orderAcrossGroups<T extends { label: string; path: string; menuKey?: string }>(
  sections: Array<{ heading?: string; items: T[] }>,
  entries: SystemMenuEntry[] | null,
  links: Map<string, T>,
  afterConsole: string,
): Array<{ heading?: string; items: T[] }> {
  const items = sections.flatMap((s) => s.items);
  const byKey = new Map(items.flatMap((i) => (i.menuKey != null ? [[i.menuKey, i] as const] : [])));
  const list = (entries ?? []).flatMap((e): T[] => {
    const item = e.builtin ? byKey.get(e.key) : links.get(e.key);
    if (!item) return [];
    return [e.builtin && e.customLabel != null ? { ...item, label: e.customLabel } : item];
  });
  const beside = items.find((i) => i.path === afterConsole);
  if (beside) list.splice(list.findIndex((i) => i.menuKey === 'Console') + 1, 0, beside);
  const rest = sections
    .map((s) => ({ ...s, items: s.items.filter((i) => i.menuKey == null && i.path !== afterConsole) }))
    .filter((s) => s.items.length > 0);
  return [{ items: list }, ...rest];
}
