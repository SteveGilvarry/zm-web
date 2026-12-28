import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page, Request } from '@playwright/test';
import { test, expect, gotoSkin, hideDevtools, seededOnly, ANONYMOUS, type Skin } from './fixtures';
import { ROUTES, type RouteEntry } from './routes';

/**
 * Visual baselines: one screenshot per page key per look, compared against
 * the PNGs in `visual.spec.ts-snapshots/`.
 *
 * The baselines are rendered by Linux Chromium in CI. A macOS run renders
 * fonts differently and would fail every page, so this spec skips itself
 * unless E2E_VISUAL=1, which only CI's `visual` job sets. To
 * regenerate after a deliberate UI change, run the CI workflow by hand with
 * `update_visual_baselines` ticked and commit the PNGs from its artifact
 * (see e2e/seed/README.md).
 *
 * What changes between runs is masked rather than tolerated with a looser
 * threshold:
 *
 *   - every date, time and "ago" printed from seeded rows, because the seed
 *     writes event times relative to when it was loaded. These are found by
 *     their text (`markVolatileText`), so no page needs a hook for them;
 *   - live video, canvases and camera images, which are absent or broken on
 *     the seeded stack and change as streams retry;
 *   - `data-clock` and `data-visual-mask` in `src/`: the header clock, the
 *     cycle stage and countdown, the timeline and review-timeline charts
 *     (bars placed by time), and the log tables and summaries (a live tail);
 *   - zm-web's own version on the login page, which changes at every release
 *     (`markVolatileText` prints the one the baselines show);
 *   - existing hooks: classic's stat bar (polled load, CPU, DB, disk), its
 *     log table, and the Log item in both skins' navigation, which is
 *     coloured by how many errors the log holds.
 */
const VISUAL = process.env.E2E_VISUAL === '1';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const STYLE_PATH = path.join(HERE, 'visual.css');
/** This build's version, and the one drawn in the login baselines. */
const VERSIONS = {
  current: (JSON.parse(readFileSync(path.join(HERE, '../package.json'), 'utf8')) as { version: string }).version,
  drawn: '0.9.0',
};

interface Look {
  id: string;
  skin: Skin;
  /** The operating-system preference the browser reports. */
  colorScheme: 'light' | 'dark';
}

/**
 * Modern follows `prefers-color-scheme` while the theme preference is left on
 * "system" (the default), so the browser's emulated scheme picks the look the
 * way an operator's OS setting does. Classic is light-only.
 */
const LOOKS: Look[] = [
  { id: 'classic', skin: 'classic', colorScheme: 'light' },
  { id: 'modern-dark', skin: 'modern', colorScheme: 'dark' },
  { id: 'modern-light', skin: 'modern', colorScheme: 'light' },
];

/** Media, live endpoints and long polls never "finish"; ignore them when waiting for quiet. */
function countsTowardsQuiet(request: Request): boolean {
  const url = request.url();
  if (!url.includes('/api/')) return false;
  if (url.includes('/api/v3/live/')) return false;
  if (/\.(m3u8|ts|m4s|mp4|jpg|jpeg|png)(\?|$)/.test(url)) return false;
  const type = request.resourceType();
  return type === 'fetch' || type === 'xhr';
}

interface Traffic {
  /** API calls in flight now. */
  inFlight: () => number;
  /** Milliseconds since the last API call started or ended. */
  quietFor: () => number;
}

/** Follow the page's own API calls, so a screenshot waits for them. */
function trackRequests(page: Page): Traffic {
  const inFlight = new Set<Request>();
  let last = Date.now();
  page.on('request', (r) => {
    if (!countsTowardsQuiet(r)) return;
    inFlight.add(r);
    last = Date.now();
  });
  const done = (r: Request) => {
    if (inFlight.delete(r)) last = Date.now();
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return { inFlight: () => inFlight.size, quietFor: () => Date.now() - last };
}

/**
 * How long the network must stay quiet. A query that depends on another (the
 * event's monitor, after the event) starts a moment after the first one
 * answers, so "nothing in flight" alone can land in that gap.
 */
const QUIET_MS = 500;

/**
 * Wait until the page has settled: web fonts loaded, no API call in flight
 * for QUIET_MS, and none of the page's own loading indicators showing.
 */
async function waitForSettled(page: Page, traffic: Traffic): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect
    .poll(
      async () => {
        if (traffic.inFlight() > 0) return `${traffic.inFlight()} request(s) in flight`;
        if (traffic.quietFor() < QUIET_MS) return 'network quiet for less than QUIET_MS';
        const busy = await page
          .locator('[aria-busy="true"], .animate-spin, .animate-pulse, [role="progressbar"]:not([aria-valuenow])')
          .filter({ visible: true })
          .count();
        if (busy > 0) return `${busy} loading indicator(s) showing`;
        const loading = await page.getByText(/^loading\b/i).filter({ visible: true }).count();
        if (loading > 0) return `${loading} "Loading" label(s) showing`;
        return 'settled';
      },
      { message: 'the page never settled', timeout: 20_000, intervals: [100, 250, 500] },
    )
    .toBe('settled');
}

/**
 * Find every text that is a date, a time, a duration or a relative age, and
 * replace it with a fixed placeholder inside an element tagged
 * `data-visual-mask`. The seed writes event times relative to when it was
 * loaded, so these differ on every run. Masking alone is not enough: "9:05"
 * and "10:05" are different widths, so an auto-sized table column moves and
 * shifts everything beside it. The placeholder keeps the layout the same on
 * every run. Date fields are masked, and `visual.css` pins their width for
 * the same reason.
 */
async function markVolatileText(page: Page): Promise<void> {
  await page.evaluate((versions) => {
    const patterns = [
      /\b\d{4}-\d{2}-\d{2}\b/, // 2026-12-06
      /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/, // 12/06/2026, 06/12/26
      /\b\d{1,2}:\d{2}\b/, // 10:15, 10:15:30, 00:01:30
      /\b(ago|just now)\b/i,
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}\b/,
      /\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/,
      /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? /,
    ];
    const volatile = (text: string) => patterns.some((p) => p.test(text));
    const DATE_INPUT = /^(date|time|datetime-local|month|week)$/;
    const maxArea = window.innerWidth * window.innerHeight * 0.25;
    const mark = (el: Element | null): boolean => {
      if (!el || el === document.body || el === document.documentElement) return false;
      const box = el.getBoundingClientRect();
      if (box.width * box.height > maxArea) return false;
      el.setAttribute('data-visual-mask', 'date');
      return true;
    };

    const PLACEHOLDER = '00:00';
    const sweep = () => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const hits: Text[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent;
        if (text && volatile(text)) hits.push(node as Text);
        else if (text === versions.current && text !== versions.drawn) node.textContent = versions.drawn;
      }
      for (const node of hits) {
        // The app can print "00:00" itself (midnight on an axis): mask it,
        // and skip the rewrite so the observer does not wake again.
        if (mark(node.parentElement) && node.textContent !== PLACEHOLDER) node.textContent = PLACEHOLDER;
      }
      for (const input of Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))) {
        const value = input instanceof HTMLSelectElement ? (input.selectedOptions[0]?.text ?? '') : input.value;
        // A date field's width is pinned by visual.css; its contents are masked.
        if (DATE_INPUT.test(input.type) || volatile(value)) mark(input);
      }
    };
    sweep();
    // Text that arrives later (a "file not found" notice after a media probe,
    // a row refetched) is caught as it lands, before the next frame paints.
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        sweep();
      });
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  }, VERSIONS);
}

/** What a screenshot hides: see the header comment. */
function masks(page: Page) {
  return [
    page.locator('video, canvas, [data-visual-mask], [data-clock]'),
    page.locator('img[src*="/api/"], img[src^="blob:"]'),
    // Existing hooks: classic's polled host figures, its log table (a live
    // tail), and the Log item in both skins' navigation, coloured by how many
    // errors the log has collected.
    page.locator('[data-testid="classic-stat-bar"], [data-testid="log-table"], [data-log-state]'),
    page.locator('aside nav a[href="/logs"]'),
  ];
}

async function open(page: Page, route: RouteEntry, look: Look): Promise<void> {
  // Date.now() stays put for the life of the page so nothing printed from it
  // ticks between the two frames toHaveScreenshot compares. The instant is
  // the real time, so the session token is still valid at the page's clock.
  await page.clock.setFixedTime(new Date());
  await gotoSkin(page, route.path, look.skin, { shell: route.auth });
}

// Every test only reads, so they run side by side. In order on one worker,
// the 102 screenshots took five minutes, longer than the rest of CI.
test.describe.configure({ mode: 'parallel' });

test.describe('Visual baselines', () => {
  test.skip(!VISUAL, 'set E2E_VISUAL=1 (CI\'s visual job does); baselines are rendered on Linux');
  test.skip(seededOnly.condition, seededOnly.reason);
  test.skip(({ browserName }) => browserName !== 'chromium', 'baselines are recorded on Chromium');

  for (const look of LOOKS) {
    test.describe(look.id, () => {
      test.use({ colorScheme: look.colorScheme });

      for (const route of ROUTES) {
        test.describe(route.key, () => {
          // Login is the one page seen signed out.
          if (!route.auth) test.use({ storageState: ANONYMOUS });

          test(`${look.id}: ${route.key}`, async ({ page }) => {
            await hideDevtools(page);
            const traffic = trackRequests(page);

            await open(page, route, look);
            await waitForSettled(page, traffic);
            await markVolatileText(page);

            await expect(page).toHaveScreenshot(`${look.id}-${route.key}.png`, {
              mask: masks(page),
              stylePath: STYLE_PATH,
            });
          });
        });
      }
    });
  }
});
