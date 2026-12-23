import { readFile } from 'node:fs/promises';
import type { Page, Response } from '@playwright/test';
import { test, expect, eventLink, gotoSkin, SKINS, seededOnly, apiFetch, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';
import { expectNoRequest } from './helpers/requests';
import { expectPath } from './helpers/url';

/**
 * Events list — the highest-traffic page, in both skins. Every assertion is
 * either a role/accessible name or the HTTP request that goes out, so the
 * page can be restyled underneath without touching this file.
 *
 * The list opens on "the last hour" by default, which on the seed shows a
 * single event; each test clears that first so it works against the whole
 * 32-row fixture set.
 */

/** Skin-specific handles for the same controls. */
const UI = {
  modern: {
    // Modern's Monitor filter is a chip popover of checkboxes, not a
    // <select>; legacy's multi-select became one control per skin.
    pickMonitor: async (p: Page, name: string) => {
      await p.getByRole('button', { name: 'Monitor All Monitors' }).click();
      await p.getByRole('checkbox', { name, exact: true }).check();
      await p.keyboard.press('Escape');
    },
    sortByDuration: (p: Page) => p.getByRole('button', { name: /^sort by duration$/i }),
    perPage: (p: Page) => p.getByLabel(/per page/i).first(),
    archivedOnly: async (p: Page) => p.getByRole('button', { name: /^archived$/i }).click(),
  },
  classic: {
    // Legacy's chosen multi-select labels each option `Id Name` (Filter.php:1332).
    // One pick still goes through `GET /events?monitor_id=`; several go
    // through `/filters/preview`.
    pickMonitor: async (p: Page, name: string) => {
      const id = Object.entries(SEED.monitors.names).find(([, n]) => n === name)?.[0];
      await p.getByRole('combobox', { name: 'Monitor', exact: true }).click();
      await p.getByRole('option', { name: `${id} ${name}`, exact: true }).click();
    },
    sortByDuration: (p: Page) => p.getByRole('button', { name: /^duration/i }),
    perPage: (p: Page) => p.getByLabel(/rows per page/i).first(),
    // Legacy's Archive Status is a Chosen single select.
    archivedOnly: async (p: Page) => {
      await p.getByRole('combobox', { name: 'Archive Status', exact: true }).click();
      await p.getByRole('option', { name: 'Archived Only', exact: true }).click();
    },
  },
} satisfies Record<Skin, unknown>;

/**
 * The events list request the page fires, ignoring the counts endpoints.
 * `match` picks out the request a test is waiting for: the page may still
 * have its first (default-window) fetch in flight when a test arms the
 * waiter, and matching on the parameter under test skips it.
 */
function eventsList(p: Page, match: (params: URLSearchParams) => boolean = () => true) {
  return p.waitForResponse(
    (r) =>
      /\/api\/v3\/events(\?|$)/.test(r.url()) &&
      r.request().method() === 'GET' &&
      match(new URL(r.url()).searchParams),
    { timeout: 15_000 },
  );
}

async function total(resp: Response): Promise<number> {
  return (await resp.json()).total as number;
}

/** Open /events on `skin` and drop the default "last hour" window. */
async function openAllEvents(page: Page, skin: Skin): Promise<Response> {
  await gotoSkin(page, '/events', skin);
  const hint = page.getByTestId('default-hour-hint');
  await expect(hint).toBeVisible();
  // The window is gone once a request goes out without a start_time bound.
  const pending = eventsList(page, (q) => !q.has('start_time'));
  await hint.getByRole('button', { name: /clear/i }).click();
  return pending;
}

// Nothing here writes to the stack, so its tests run side by side instead of
// one after another on a single worker.
test.describe.configure({ mode: 'parallel' });

test.describe('Events list', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: clearing the default hour window shows every seeded event @flow:events.clear-default-window @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      const resp = await openAllEvents(page, skin);
      expect(await total(resp)).toBe(SEED.events.count);
      await expect(page.getByTestId('default-hour-hint')).toHaveCount(0);
      await expect(eventLink(page, SEED.events.last).first()).toBeVisible();
    });

    test(`${skin}: a term list in the URL sends one preview request @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      // The page waits for the server's zone before resolving the dates,
      // instead of asking once in the viewer's zone and again in the server's.
      let previews = 0;
      page.on('request', (r) => {
        if (new URL(r.url()).pathname.endsWith('/api/v3/filters/preview')) previews += 1;
      });
      const terms = JSON.stringify([{ attr: 'StartDateTime', op: '>=', val: '-50 years' }]);
      const listed = page.waitForResponse(
        (r) => new URL(r.url()).pathname.endsWith('/api/v3/filters/preview'),
        { timeout: 15_000 },
      );
      await gotoSkin(page, `/events?terms=${encodeURIComponent(terms)}`, skin);
      expect((await total(await listed))).toBe(SEED.events.count);
      // A second request would show up within this window if the page were still sending one.
      await expectNoRequest(
        page,
        (r) => new URL(r.url()).pathname.endsWith('/api/v3/filters/preview'),
        1_500,
        'second preview request',
      );
      expect(previews).toBe(1);
    });

    test.describe('in a browser far east of UTC', () => {
      // Kiritimati is UTC+14. Before the fix the page sent the viewer's wall
      // clock with `Z` stuck on, 14 hours off the real instant zm-api
      // compares; run here, that mistake cannot hide behind a UTC runner.
      test.use({ timezoneId: 'Pacific/Kiritimati' });

      test(`${skin}: List Matches terms with a relative date resolve when listed @flow:events.list-matches-relative-date @skin:${skin} @route:events.list`, async ({
        loggedInPage: page,
      }) => {
        // Legacy saves `-7 days` and resolves it with strtotime at query time.
        // The seed's events are old, so -50 years matches them all and
        // -1 minute matches none; either way the request must go out.
        // Each preview is read as it passes through a route, so its body is
        // in hand before any later navigation. WebKit drops the body of a
        // response once the page that asked for it has been navigated away.
        const previews: Array<{ sent: number; raw: string; total: number }> = [];
        await page.route(
          (url) => url.pathname.endsWith('/api/v3/filters/preview'),
          async (route) => {
            try {
              const response = await route.fetch();
              const rule = (route.request().postDataJSON() as { where: { rules: Array<{ value: string }> } })
                .where.rules[0];
              const body = (await response.json()) as { total: number };
              previews.push({ sent: Date.parse(rule.value), raw: rule.value, total: body.total });
              await route.fulfill({ response });
            } catch {
              // The page moved on while this one was in flight; nothing to record.
            }
          },
        );
        // A preview counts for a term only when it went out after that term
        // was opened and its value is near the instant the term names. The
        // page waits for the server's zone and asks once; matching by value
        // still tells terms apart if an earlier page's request lands late.
        const open = async (val: string, expected: number, tolerance: number) => {
          const terms = JSON.stringify([{ attr: 'StartDateTime', op: '>=', val }]);
          const from = previews.length;
          await gotoSkin(page, `/events?terms=${encodeURIComponent(terms)}`, skin);
          const mine = () =>
            previews.slice(from).findLast((p) => Math.abs(p.sent - expected) <= tolerance);
          await expect.poll(() => mine() !== undefined, { timeout: 15_000 }).toBe(true);
          const hit = mine()!;
          expect(hit.raw).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
          return hit;
        };
        const DAY = 86_400_000;
        const fiftyYears = Date.now() - 50 * 365.25 * DAY;
        expect((await open('-50 years', fiftyYears, 3 * DAY)).total).toBe(SEED.events.count);
        await expect(page.getByText(/this list cannot show them/i)).toHaveCount(0);
        expect((await open('-1 minute', Date.now() - 60_000, 30_000)).total).toBe(0);
        // The value sent is the real instant two hours ago, not a wall clock
        // (which this browser, at UTC+14, would put 14 hours away).
        await open('-2 hours', Date.now() - 2 * 3_600_000, 30_000);
      });
    });

    test(`${skin}: events export offers six formats and downloads JSON @flow:events.export @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);
      await expect(eventLink(page, SEED.events.last).first()).toBeVisible();
      await page.getByRole('button', { name: 'Export data' }).click();
      await expect(page.getByRole('menuitem')).toHaveText(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('menuitem', { name: 'JSON' }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/^zm-events-[\dT-]+Z\.json$/);
      const path = await download.path();
      const body = JSON.parse(await readFile(path, 'utf8')) as { header: string[][]; data: Array<Record<string, unknown>> };
      expect(body.header[0]).toContain('Id');
      expect(body.data.length).toBeGreaterThan(0);
      expect(body.data.map((r) => Number(r.Id))).toContain(SEED.events.last);
    });

    test(`${skin}: filtering by monitor narrows the request and the result @flow:events.monitor-filter @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);

      const pending = eventsList(page, (q) => q.has('monitor_id'));
      await UI[skin].pickMonitor(page, SEED.monitors.names[SEED.monitors.driveway]);
      const resp = await pending;

      expect(new URL(resp.url()).searchParams.get('monitor_id')).toBe(
        String(SEED.monitors.driveway),
      );
      expect(await total(resp)).toBe(8);
      // The URL carries the filter, so the view is shareable and reloadable.
      await expect(page).toHaveURL(new RegExp(`monitor_id=${SEED.monitors.driveway}`));
    });

    test(`${skin}: sorting by duration re-asks the backend @flow:events.sort @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);

      const pending = eventsList(page, (q) => q.get('sort') !== 'start_time');
      await UI[skin].sortByDuration(page).click();
      const params = new URL((await pending).url()).searchParams;

      expect(params.get('sort')).toBe('length');
      expect(params.get('direction')).toMatch(/^(asc|desc)$/);
    });

    test(`${skin}: paging asks for the next page @flow:events.paging @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);

      // Pin the page size so there is definitely more than one page of 32.
      const sized = eventsList(page, (q) => q.get('page_size') === '10');
      await UI[skin].perPage(page).selectOption('10');
      expect(new URL((await sized).url()).searchParams.get('page_size')).toBe('10');

      const paged = eventsList(page, (q) => q.get('page') === '2');
      await page.getByRole('button', { name: /^next page$/i }).first().click();
      const params = new URL((await paged).url()).searchParams;
      expect(params.get('page')).toBe('2');
      expect(params.get('page_size')).toBe('10');
    });

    test(`${skin}: the archived filter asks for archived events only @flow:events.archived-filter @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);

      const pending = eventsList(page, (q) => q.has('archived'));
      await UI[skin].archivedOnly(page);
      const resp = await pending;

      expect(new URL(resp.url()).searchParams.get('archived')).toBe('true');
      // At least the six the seed archives. Not exactly six: the archive
      // round-trip specs run in parallel and have rows archived meanwhile.
      expect(await total(resp)).toBeGreaterThanOrEqual(SEED.events.archived.length);
      for (const id of SEED.events.archived) {
        await expect(eventLink(page, id).first()).toBeVisible();
      }
    });

    test(`${skin}: the name search asks the backend and narrows the rows @flow:events.name-search @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);

      // Seeded event names are "Event-<id>", so the id is a unique substring.
      const needle = `Event-${SEED.events.last}`;
      // The toolbar box is free-text search now (`q`, zm-api#136), not a Name term.
      const pending = eventsList(page, (q) => q.get('q') === needle);
      await page.getByLabel('Search events', { exact: true }).fill(needle);
      const resp = await pending;

      expect(await total(resp)).toBe(1);
      await expect(eventLink(page, SEED.events.last).first()).toBeVisible();
      await expect(eventLink(page, SEED.events.open)).toHaveCount(0);
    });

    test(`${skin}: events strip remembers the monitor across visits @flow:events.strip-remembers @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      // Each test has its own browser context, so what this one remembers
      // cannot reach another; the pick below is the only thing stored.
      await openAllEvents(page, skin);
      const picked = eventsList(page, (q) => q.has('monitor_id'));
      await UI[skin].pickMonitor(page, SEED.monitors.names[SEED.monitors.driveway]);
      await picked;

      // Leave (for a page that lists no events), then come back to a bare /events.
      await gotoSkin(page, '/groups', skin);
      const lists: URL[] = [];
      page.on('request', (r) => {
        const url = new URL(r.url());
        if (url.pathname === '/api/v3/events' || url.pathname === '/api/v3/filters/preview') lists.push(url);
      });
      const restored = eventsList(page, (q) => q.has('monitor_id'));
      await gotoSkin(page, '/events', skin);
      await restored;
      await expect(page).toHaveURL(new RegExp(`monitor_id=${SEED.monitors.driveway}`));
      // One list request, already narrowed: not a bare one first, nor a second after it.
      await expectNoRequest(page, (r) => {
        const path = new URL(r.url()).pathname;
        return path === '/api/v3/events' || path === '/api/v3/filters/preview';
      }, 1_500, 'second list request');
      expect(lists.map((u) => `${u.pathname}?monitor_id=${u.searchParams.get('monitor_id')}`))
        .toEqual([`/api/v3/events?monitor_id=${SEED.monitors.driveway}`]);

      // A link that names a monitor shows that monitor, not the remembered one.
      const linked = eventsList(page, (q) => q.has('monitor_id'));
      await gotoSkin(page, `/events?monitor_id=${SEED.monitors.garage}`, skin);
      expect(new URL((await linked).url()).searchParams.get('monitor_id')).toBe(String(SEED.monitors.garage));
      await expect(page).toHaveURL(new RegExp(`monitor_id=${SEED.monitors.garage}`));
    });

    test(`${skin}: double-clicking a row opens the event @flow:events.double-click-opens @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);
      const row = page.locator('tbody tr', { has: eventLink(page, SEED.events.last) }).first();
      // A cell with no link or control in it: those keep their own clicks.
      await row.locator('td').filter({ hasNot: page.locator('a, button, input') }).first().dblclick();
      await expectPath(page, `/events/${SEED.events.last}`);
    });

    test(`${skin}: a filter's terms fill the strip and an edit takes them over @flow:events.terms-in-strip @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      const terms = JSON.stringify([{ attr: 'MonitorId', op: '=', val: String(SEED.monitors.driveway) }]);
      const listed = eventsList(page, (q) => q.has('monitor_id'));
      await gotoSkin(page, `/events?terms=${encodeURIComponent(terms)}`, skin);
      expect(await total(await listed)).toBe(8);
      await expect(page.getByTestId('events-terms-banner')).toHaveCount(0);

      const narrowed = eventsList(page, (q) => q.has('archived'));
      await UI[skin].archivedOnly(page);
      expect(new URL((await narrowed).url()).searchParams.get('monitor_id')).toBe(String(SEED.monitors.driveway));
      await expect(page).toHaveURL(new RegExp(`monitor_id=${SEED.monitors.driveway}`));
      await expect(page).not.toHaveURL(/terms=/);
    });

    test(`${skin}: the paging switch lists every event @flow:events.show-all-rows @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      await openAllEvents(page, skin);
      await expect(UI[skin].perPage(page).locator('option').last()).toHaveText('All');
      const checkboxes = page.getByRole('checkbox', { name: /^Select event \d+$/ });
      await page.getByRole('button', { name: skin === 'classic' ? 'Hide pagination' : 'Show all rows' }).click();
      await expect(checkboxes).toHaveCount(SEED.events.count);
      await expect(page).toHaveURL(/page_size=0/);
      await page.getByRole('button', { name: skin === 'classic' ? 'Show pagination' : 'Show all rows' }).click();
      await expect(page).not.toHaveURL(/page_size=0/);
    });

    test(`${skin}: hovering a thumbnail opens the large preview @flow:events.hover-preview @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }) => {
      // The seed has no image files; a one-pixel stand-in keeps the
      // thumbnail on screen, where a missing one hides itself.
      await page.route(/\/api\/v3\/events\/\d+\/thumbnail/, (route) => route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90"/></svg>',
      }));
      await openAllEvents(page, skin);
      const id = SEED.events.last;
      await page.getByTestId(`event-thumb-${id}`).hover();
      const popup = page.getByTestId(`event-thumb-popup-${id}`);
      await expect(popup).toBeVisible();
      // The last event is from a camera mounted on its side, which modern turns
      // upright: whichever way round, the still fills its frame and no more.
      const still = popup.locator('img');
      const box = (await still.boundingBox())!;
      const frame = (await still.locator('..').boundingBox())!;
      expect(Math.max(box.width, box.height)).toBeGreaterThan(page.viewportSize()!.height * 0.6);
      expect(Math.abs(box.width - frame.width)).toBeLessThan(2);
      expect(Math.abs(box.height - frame.height)).toBeLessThan(2);
      await page.mouse.move(0, 0);
      await expect(popup).toHaveCount(0);
    });
  }
});

test.describe('Manage Tags and the Export page', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: Manage Tags renames a tag and deletes an unused one @flow:events.manage-tags @skin:${skin} @route:events.tags`, async ({
      loggedInPage: page,
    }, testInfo) => {
      // Its own tag, so no other test sees the change.
      const name = `e2e-tmp-${testInfo.project.name}-${skin}-${Date.now()}`.slice(0, 60);
      const renamed = `${name}-b`;
      const made = await apiFetch(page, '/api/v3/tags', { method: 'POST', body: { name } });
      expect(made.status).toBeLessThan(300);
      const { id } = made.body as { id: number };
      try {
        await gotoSkin(page, '/events', skin);
        await page.getByRole('link', { name: 'Manage Tags' }).click();
        await expectPath(page, '/events/tags');
        // Seeded tags carry events, so they link to them and cannot be deleted.
        await expect(page.getByRole('link', { name: /events tagged e2e-person$/ })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Delete tag e2e-person' })).toHaveCount(0);

        await page.getByRole('textbox', { name: `Name of tag ${name}`, exact: true }).fill(renamed);
        await page.getByRole('button', { name: `Save tag ${name}`, exact: true }).click();
        await expect(page.getByRole('textbox', { name: `Name of tag ${renamed}`, exact: true })).toHaveValue(renamed);

        page.once('dialog', (dialog) => void dialog.accept());
        await page.getByRole('button', { name: `Delete tag ${renamed}`, exact: true }).click();
        await expect(page.getByRole('textbox', { name: `Name of tag ${renamed}`, exact: true })).toHaveCount(0);
      } finally {
        await apiFetch(page, `/api/v3/tags/${id}`, { method: 'DELETE' });
      }
    });

    test(`${skin}: the Export page lists the picked events and asks for the ticked parts @flow:events.export-page @skin:${skin} @route:events.export`, async ({
      loggedInPage: page,
    }) => {
      const id = SEED.events.withFrames[0];
      if (skin === 'classic') {
        // Legacy's way in: Export on the event itself.
        await gotoSkin(page, `/events/${id}`, skin);
        await page.getByRole('link', { name: 'Export', exact: true })
          .or(page.getByRole('button', { name: 'Export', exact: true })).first().click();
        await expectPath(page, '/events/export');
      } else {
        await gotoSkin(page, `/events/export?eids=${id}`, skin);
      }
      await expect(page.getByTestId('export-events').locator(`a[href^="/events/${id}"]`).first()).toBeVisible();

      // The seed has no media, so the archive itself is stood in for.
      let sent: { ids: number[]; include: string[] } | null = null;
      await page.route('**/api/v3/events/export', async (route) => {
        sent = route.request().postDataJSON() as typeof sent;
        await route.fulfill({ contentType: 'application/zip', body: 'PK' });
      });
      await page.getByRole('checkbox', { name: 'Export Image Files' }).uncheck();
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      await expect(page.getByText(/Export Succeeded/)).toBeVisible();
      expect(sent!.ids).toEqual([id]);
      expect(sent!.include).not.toContain('images');
    });
  }
});

test('modern: the toolbar keeps to one line on a 1280 px laptop @skin:modern @route:events.list', async ({
  loggedInPage: page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await gotoSkin(page, '/events', 'modern');
  const search = page.getByRole('searchbox', { name: 'Search events' });
  const refresh = page.getByRole('button', { name: 'Refresh events' });
  await expect(refresh).toBeVisible();
  const top = async (l: typeof search) => { const b = (await l.boundingBox())!; return b.y + b.height / 2; };
  expect(Math.abs((await top(refresh)) - (await top(search)))).toBeLessThan(8);
});
