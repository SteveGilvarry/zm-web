import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { FLOWS } from './flows';
import { ALL_PAGE_KEYS } from './routes';

/**
 * Every operator flow in `e2e/flows.ts` has a tagged test in each skin it
 * lists. The route guard (`route-coverage.spec.ts`) proves a page has a
 * spec; this proves the flows on it are exercised.
 *
 * A test claims a flow with `@flow:<id>` in its title and names its skin
 * with `@skin:classic`, `@skin:modern`, or `@skin:${skin}` inside a
 * `for (const skin of SKINS)` loop, which counts for both skins. Titles are
 * read from the source, one line each, the way the route guard reads them.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FLOW_TAG = /@flow:([a-z0-9.-]+)/g;
const SKIN_TAG = /@skin:(classic|modern|\$\{skin\})/g;
const LOOP = /for \(const skin of ([A-Za-z_][\w.]*)\)/g;
const SKINS = ['classic', 'modern'] as const;

interface Claim {
  flow: string;
  skins: string[];
  where: string;
}

function collectClaims(): { claims: Claim[]; untagged: string[]; badLoops: string[] } {
  const claims: Claim[] = [];
  const untagged: string[] = [];
  const badLoops: string[] = [];
  for (const file of fs.readdirSync(HERE)) {
    if (!file.endsWith('.spec.ts') || file === 'flow-coverage.spec.ts') continue;
    const source = fs.readFileSync(path.join(HERE, file), 'utf8');
    if (source.includes('@skin:${skin}')) {
      for (const [, list] of source.matchAll(LOOP)) {
        if (list !== 'SKINS') badLoops.push(`${file} loops over ${list}`);
      }
    }
    source.split('\n').forEach((line, i) => {
      const flows = [...line.matchAll(FLOW_TAG)].map((m) => m[1]);
      if (flows.length === 0) return;
      const where = `${file}:${i + 1}`;
      const skins = [...line.matchAll(SKIN_TAG)].flatMap((m) => (m[1] === '${skin}' ? [...SKINS] : [m[1]]));
      if (skins.length === 0) untagged.push(where);
      for (const flow of flows) claims.push({ flow, skins, where });
    });
  }
  return { claims, untagged, badLoops };
}

test.describe('Flow coverage', () => {
  test('every flow has a tagged test in each skin it lists', () => {
    const { claims } = collectClaims();
    const missing = FLOWS.flatMap((flow) =>
      flow.skins
        .filter((skin) => !claims.some((c) => c.flow === flow.id && c.skins.includes(skin)))
        .map((skin) => `${flow.id} (${skin})`),
    );
    expect(
      missing,
      'These flows have no test in the named skin. Write one (seeded, in the spec for its page) and put `@flow:<id> @skin:<skin>` in its title, or `@skin:${skin}` inside a SKINS loop.',
    ).toEqual([]);
  });

  test('every @flow tag names a flow in the manifest', () => {
    const known = new Set(FLOWS.map((f) => f.id));
    const unknown = collectClaims()
      .claims.filter((c) => !known.has(c.flow))
      .map((c) => `${c.flow} (in ${c.where})`);
    expect(unknown, 'Unknown @flow: tags. Fix the typo, or add the flow to e2e/flows.ts if it is a real operator flow.').toEqual([]);
  });

  test('every @flow tag says which skin it covers', () => {
    const { untagged, badLoops } = collectClaims();
    expect(untagged, 'These titles carry @flow: with no @skin: tag. Add @skin:classic, @skin:modern, or @skin:${skin} in a SKINS loop.').toEqual([]);
    expect(badLoops, '@skin:${skin} counts as both skins, so it may only sit in files whose skin loops are over SKINS.').toEqual([]);
  });

  test('every flow names a real page and a unique id, and only a flow with a note lists no skins', () => {
    const pages = new Set<string>(ALL_PAGE_KEYS);
    expect(
      FLOWS.filter((f) => !pages.has(f.page)).map((f) => `${f.id}: ${f.page}`),
      'These flows name a page key the app does not have (see src/skins/pageKeys.ts).',
    ).toEqual([]);
    const ids = FLOWS.map((f) => f.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), 'Duplicate flow ids in e2e/flows.ts.').toEqual([]);
    expect(
      FLOWS.filter((f) => f.skins.length === 0 && !f.note?.trim()).map((f) => f.id),
      'A flow with no skins must say in `note` why the seeded stack cannot run it.',
    ).toEqual([]);
  });
});
