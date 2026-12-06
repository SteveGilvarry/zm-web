import type { Page, Request } from '@playwright/test';
import { test, expect, gotoSkin, hideDevtools, seededOnly, ANONYMOUS, type Skin } from './fixtures';
import { ROUTES, type RouteEntry } from './routes';

/**
 * Visual baselines: one screenshot per page key per look, compared against
 * the PNGs in `visual.spec.ts-snapshots/`.
 *
 * The baselines are rendered by Linux Chromium in CI. A macOS run renders
 * fonts differently and would fail every page, so this spec skips itself
 * unless E2E_VISUAL=1, which only the `e2e (seeded)` CI job sets. To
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
 *   - existing hooks: classic's stat bar (polled load, CPU, DB, disk), its
 *     log table, and the Log item in both skins' navigation, which is
 *     coloured by how many errors the log holds.
 */
const VISUAL = process.env.E2E_VISUAL === '1';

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

/** Count the page's own API calls in flight, so a screenshot waits for them. */
function trackRequests(page: Page): () => number {
  const inFlight = new Set<Request>();
  page.on('request', (r) => {
    if (countsTowardsQuiet(r)) inFlight.add(r);
  });
  const done = (r: Request) => inFlight.delete(r);
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return () => inFlight.size;
}

/**
 * Wait until the page has settled: web fonts loaded, no API call in flight,
 * and none of the page's own loading indicators showing.
 */
async function waitForSettled(page: Page, inFlight: () => number): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect
    .poll(
      async () => {
        if (inFlight() > 0) return `${inFlight()} request(s) in flight`;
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
 * every run. Date fields get a fixed value for the same reason.
 */
async function markVolatileText(page: Page): Promise<void> {
  await page.evaluate(() => {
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
    const FIXED_INPUT_VALUES: Record<string, string> = {
      date: '2000-01-01',
      time: '00:00:00',
      'datetime-local': '2000-01-01T00:00:00',
      month: '2000-01',
      week: '2000-W01',
    };
    const maxArea = window.innerWidth * window.innerHeight * 0.25;
    const mark = (el: Element | null): boolean => {
      if (!el || el === document.body || el === document.documentElement) return false;
      const box = el.getBoundingClientRect();
      if (box.width * box.height > maxArea) return false;
      el.setAttribute('data-visual-mask', 'date');
      return true;
    };

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const hits: Text[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent && volatile(node.textContent)) hits.push(node as Text);
    }
    for (const node of hits) {
      if (mark(node.parentElement)) node.textContent = '00:00';
    }
    for (const input of Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))) {
      const value = input instanceof HTMLSelectElement ? (input.selectedOptions[0]?.text ?? '') : input.value;
      const fixed = FIXED_INPUT_VALUES[input.type];
      if (fixed !== undefined) {
        // A date field's width follows its digits, so it gets a fixed value
        // too. Assigning the DOM property fires no event: the app keeps its own.
        input.value = fixed;
        mark(input);
      } else if (volatile(value)) {
        mark(input);
      }
    }
  });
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

test.describe('Visual baselines', () => {
  test.skip(!VISUAL, 'set E2E_VISUAL=1 (the e2e (seeded) CI job does); baselines are rendered on Linux');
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
            const inFlight = trackRequests(page);

            await open(page, route, look);
            await waitForSettled(page, inFlight);
            await markVolatileText(page);

            await expect(page).toHaveScreenshot(`${look.id}-${route.key}.png`, { mask: masks(page) });
          });
        });
      }
    });
  }
});
