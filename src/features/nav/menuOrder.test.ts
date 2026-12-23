import { describe, expect, it } from 'vitest';
import { isMenuReordered, menuLinks, orderAcrossGroups, orderByMenu } from './menuOrder';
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

describe('isMenuReordered', () => {
  const wiki = entry('Wiki', { builtin: false, link: '/wiki' });

  it('is false for the default order, with rows hidden, relabelled or added at the end', () => {
    expect(isMenuReordered(null)).toBe(false);
    expect(isMenuReordered([])).toBe(false);
    expect(isMenuReordered(['Console', 'Montage', 'Events'].map((k) => entry(k)))).toBe(false);
    expect(isMenuReordered([entry('Console'), entry('Events', { customLabel: 'Recordings' }), wiki])).toBe(false);
  });

  it('is true once a row moved ahead of an earlier one, or an added row sits among them', () => {
    expect(isMenuReordered([entry('Events'), entry('Console')])).toBe(true);
    expect(isMenuReordered([entry('Console'), wiki, entry('Events')])).toBe(true);
  });
});

describe('orderAcrossGroups', () => {
  const nav = (path: string, menuKey?: string) => ({ label: path, path, menuKey });
  const sections = [
    { items: [nav('/', 'Console')] },
    { heading: 'Live', items: [nav('/monitors'), nav('/montage', 'Montage')] },
    { heading: 'Admin', items: [nav('/settings', 'Options'), nav('/storage')] },
    { heading: 'Records', items: [nav('/events', 'Events')] },
  ];
  const links = new Map([['Wiki', nav('/wiki')]]);
  const paths = (out: typeof sections) => out.map((s) => [s.heading, s.items.map((i) => i.path)]);

  it('lists menu entries and added links in one run of menu order, and the rest in its group below', () => {
    const wiki = entry('Wiki', { builtin: false, link: '/wiki' });
    const menu = [entry('Events'), entry('Options'), entry('Console'), wiki, entry('Montage', { customLabel: 'Wall' })];
    const out = orderAcrossGroups(sections, menu, links, '/monitors');
    expect(paths(out as typeof sections)).toEqual([
      [undefined, ['/events', '/settings', '/', '/monitors', '/wiki', '/montage']],
      ['Admin', ['/storage']],
    ]);
    expect(out[0].items.at(-1)!.label).toBe('Wall');
  });

  it('puts Monitors first when Console is hidden', () => {
    const out = orderAcrossGroups(sections, [entry('Options'), entry('Montage')], links, '/monitors');
    expect(out[0].items.map((i) => i.path)).toEqual(['/monitors', '/settings', '/montage']);
  });
});
