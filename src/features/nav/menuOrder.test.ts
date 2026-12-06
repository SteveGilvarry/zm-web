import { describe, expect, it } from 'vitest';
import { menuLinks, orderByMenu } from './menuOrder';
import type { SystemMenuEntry } from './useSystemMenu';

const entry = (key: string, over: Partial<SystemMenuEntry> = {}): SystemMenuEntry => ({
  id: 0, key, builtin: true, label: key, customLabel: null, link: `/${key.toLowerCase()}`,
  external: false, icon: 'menu', iconType: 'material', ...over,
});

interface Item { id: string; label: string; menuKey?: string }
const items: Item[] = [
  { id: 'monitors', label: 'Monitors' },
  { id: 'cycle', label: 'Cycle', menuKey: 'Watch' },
  { id: 'montage', label: 'Montage', menuKey: 'Montage' },
  { id: 'review', label: 'Review', menuKey: 'MontageReview' },
];

describe('orderByMenu', () => {
  it('keeps the list as it is while the menu has not answered', () => {
    expect(orderByMenu(items, null)).toEqual(items);
  });

  it('keeps the list when the menu has no rows, as legacy falls back to its defaults', () => {
    expect(orderByMenu(items, [])).toEqual(items);
  });

  it('puts menu entries in menu order in the slots they hold, and leaves the rest where they are', () => {
    const out = orderByMenu(items, [entry('MontageReview'), entry('Montage'), entry('Watch')]);
    expect(out.map((i) => i.id)).toEqual(['monitors', 'review', 'montage', 'cycle']);
  });

  it('drops an entry the menu leaves out (a hidden row)', () => {
    const out = orderByMenu(items, [entry('Watch'), entry('MontageReview')]);
    expect(out.map((i) => i.id)).toEqual(['monitors', 'cycle', 'review']);
  });

  it("shows an operator's label as stored and keeps the shell's own caption otherwise", () => {
    const out = orderByMenu(items, [entry('Watch'), entry('Montage', { customLabel: 'Wall' }), entry('MontageReview')]);
    expect(out.map((i) => i.label)).toEqual(['Monitors', 'Cycle', 'Wall', 'Review']);
  });
});

describe('menuLinks', () => {
  it('lists operator-added rows that go to a route or an http(s) link, in menu order', () => {
    const out = menuLinks([
      entry('Console'),
      entry('Wiki', { builtin: false, link: 'https://wiki.example.com', external: true }),
      entry('Status', { builtin: false, link: '?view=Status' }),
      entry('Mine', { builtin: false, link: '/events' }),
    ]);
    expect(out.map((e) => e.key)).toEqual(['Wiki', 'Mine']);
  });

  it('is empty until the menu answers', () => {
    expect(menuLinks(null)).toEqual([]);
  });
});
