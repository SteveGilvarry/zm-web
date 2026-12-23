import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, reviewTransport, SKINS, seededOnly, apiFetch, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';
import { withSeconds } from './helpers/datetime';
import { expectPath } from './helpers/url';

/**
 * Montage Review (`/montagereview`) in both skins — the scrubbing timeline
 * over recorded events, one lane per camera. The seed spreads 32 events over
 * ~46 h, so widening the window has to pull more of them in.
 */

/** Both skins ship the same ranges; only the wording differs. */
const RANGE_24H: Record<Skin, RegExp> = {
  modern: /^24 hours$/i,
  classic: /^24 hour$/i,
};


test.describe('Montage Review', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: draws a lane per monitor and a transport @route:montagereview`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/montagereview', skin);

      await expect(reviewTransport(page, skin)).toBeVisible();
      // Legacy's timeline has no caption; the lane itself is the proof.
      await expect(page.getByTestId('review-timeline')).toBeVisible();
      for (const name of ['e2e-Front Door', 'e2e-Driveway', 'e2e-Garage', 'e2e-PTZ Dome']) {
        await expect(visibleText(page, name)).toBeVisible();
      }
    });

    test(`${skin}: widening the range asks the backend for a bigger window @flow:review.range-buttons @skin:${skin} @route:montagereview`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/montagereview', skin);

      // The request carries no end bound and looks back a day before the
      // window start, so events that run into the window are found (legacy's
      // MAX_EVENT_DAYS). The 1 h window therefore asks from about 25 h ago
      // and the 24 h window from about 48 h ago. The page's own 1 h load may
      // still be answering when the click lands, so wait for the wide one.
      const reach = (url: string) => Date.now() - Date.parse(new URL(url).searchParams.get('start_time') ?? '');
      const DAY = 24 * 60 * 60 * 1000;
      const pending = page.waitForResponse(
        (r) => /\/api\/v3\/events(\?|$)/.test(r.url()) && r.request().method() === 'GET'
          && reach(r.url()) > 1.8 * DAY,
        { timeout: 20_000 },
      );
      await page.getByRole('button', { name: RANGE_24H[skin] }).click();
      const url = (await pending).url();

      // Allow slop for the clock; the point is "a day plus the look-back".
      expect(reach(url)).toBeGreaterThan(1.8 * DAY);
      expect(reach(url)).toBeLessThan(2.2 * DAY);
      expect(new URL(url).searchParams.has('end_time'), 'no end bound, or in-progress events are dropped').toBe(false);
    });

    test(`${skin}: a monitor's audit link lands here pre-scoped @route:montagereview`, async ({
      loggedInPage: page,
    }) => {
      // The Audit report links each row into Review with the window applied;
      // this is that URL contract, not a click-through.
      await gotoSkin(
        page,
        `/montagereview?monitor_id=${SEED.monitors.driveway}`,
        skin,
      );
      await expect(page).toHaveURL(new RegExp(`monitor_id=${SEED.monitors.driveway}`));
      await expect(visibleText(page, 'e2e-Driveway')).toBeVisible();
    });
  }

  for (const skin of SKINS) {
    test(`${skin}: review Events button lists the window's events @flow:review.events-button @skin:${skin} @route:montagereview`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/montagereview', skin);
      await expect(visibleText(page, 'e2e-Front Door')).toBeVisible();
      await page.getByRole('button', { name: RANGE_24H[skin] }).click();

      // Classic is legacy's button; modern a link. Both carry the window.
      const control = skin === 'classic'
        ? page.getByRole('toolbar', { name: 'Review range' }).getByRole('button', { name: 'Events', exact: true })
        : page.getByRole('link', { name: 'Events in this window' });
      await expect(control).toBeVisible();
      const startBox = skin === 'classic' ? (await page.getByRole('textbox', { name: 'Date Time >=' }).inputValue()).replace(' ', 'T') : null;
      const href = skin === 'modern' ? await control.getAttribute('href') : null;
      const expectedStart = startBox ?? new URL(href ?? '', page.url()).searchParams.get('start') ?? '';
      expect(expectedStart).not.toBe('');

      // The list's own query, bounded at the window start. With one monitor
      // it is GET /events; with several it goes through POST /filters/preview.
      // The review page's track queries look back a day further, so they
      // cannot match.
      const near = (v: unknown) =>
        typeof v === 'string' && Math.abs(Date.parse(v) - Date.parse(expectedStart)) < 1000;
      type Rule = { field?: string; value?: unknown; rules?: Rule[] };
      const startRule = (r: Rule): boolean =>
        (r.field === 'start_time' && near(r.value)) || (r.rules ?? []).some(startRule);
      const listed = page.waitForResponse((r) => {
        const u = new URL(r.url());
        const method = r.request().method();
        if (u.pathname === '/api/v3/events' && method === 'GET') {
          return near(u.searchParams.get('start_time')) && u.searchParams.get('page_size') !== '1';
        }
        if (u.pathname === '/api/v3/filters/preview' && method === 'POST') {
          return startRule((r.request().postDataJSON() as { where: Rule }).where);
        }
        return false;
      }, { timeout: 20_000 });
      await control.click();

      await expectPath(page, '/events');
      const target = new URL(page.url()).searchParams;
      expect(withSeconds(target.get('start') ?? '')).toBe(withSeconds(expectedStart));
      expect(target.get('end')).toBeTruthy();
      for (const id of SEED.monitors.all) {
        expect(target.get('monitor_id') ?? '').toContain(String(id));
      }
      expect((await listed).ok()).toBe(true);
    });
  }

  for (const skin of SKINS) {
    // Montage rows R34 (#78) and R26. Garage event 9004 starts 275 minutes
    // before the seed was loaded and runs ten minutes; the window below starts
    // inside it. The event is drawn, its cell holds it at the playhead, and a
    // click on the cell opens it. Event 9005, wholly before the window, is not
    // drawn.
    test(`${skin}: an event that began before the window is drawn and opens from its cell @flow:review.overlapping-events @skin:${skin} @route:montagereview`, async ({
      loggedInPage: page,
    }) => {
      const event = (await apiFetch(page, '/api/v3/events/9004')).body as { start_date_time: string; end_date_time: string };
      const start = Date.parse(event.start_date_time);
      const end = Date.parse(event.end_date_time);
      const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const search = new URLSearchParams({
        min_time: iso(start + (end - start) / 2),
        max_time: iso(end + 60 * 60_000),
        current: iso(start + (end - start) * 0.75),
      });
      await gotoSkin(page, `/montagereview?${search}`, skin);

      await expect(page.getByTestId('review-event-bar-9004')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('review-event-bar-9005')).toHaveCount(0);

      const cell = page.getByTestId(`review-cell-${SEED.monitors.garage}`);
      await expect(cell).toBeVisible();
      await expect(cell).not.toContainText('No Event');
      await expect(page.getByTestId(`review-cell-${SEED.monitors.frontDoor}`)).toContainText('No Event');

      // The centre of the cell, clear of the corner zoom marks.
      await cell.click();
      await expectPath(page, '/events/9004');
    });
  }

  test('modern: Size swaps Fit for a Scale slider @flow:review.fit-and-scale @skin:modern @route:montagereview', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/montagereview', 'modern');
    const cell = page.getByTestId(`review-cell-${SEED.monitors.frontDoor}`);
    await expect(cell).toBeVisible();

    await page.getByRole('button', { name: /^Size/ }).click();
    const fit = page.getByRole('checkbox', { name: 'Fit all monitors on screen' });
    const scale = page.getByRole('slider', { name: 'Scale', exact: true });
    await expect(fit).toBeChecked();
    await expect(scale).toHaveCount(0);

    await fit.uncheck();
    await expect(scale).toBeVisible();
    // The keyboard steps a range input; Home is the smallest scale.
    await scale.press('Home');
    const small = (await cell.boundingBox())!.width;
    await scale.press('End');
    await expect.poll(async () => (await cell.boundingBox())!.width).toBeGreaterThan(small);
  });

  test('classic review filter has one Monitor select @route:montagereview', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/montagereview', 'classic');
    // The page has loaded its monitors once a lane is drawn.
    await expect(visibleText(page, 'e2e-Front Door')).toBeVisible();

    // Legacy keeps the Monitor select with the event terms and leaves it out
    // of the folded monitor filter bar, so opening the bar adds no second one.
    await page.getByRole('button', { name: 'Monitor Filters' }).click();
    const bar = page.getByRole('group', { name: 'Monitor filter bar' });
    await expect(bar.getByRole('combobox', { name: 'Group', exact: true })).toBeVisible();
    await expect(bar.getByRole('combobox', { name: 'Monitor', exact: true })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Monitor', exact: true })).toHaveCount(1);
  });
});

/** See cycle.spec.ts — the classic filter bar hides camera names in <option>s. */
function visibleText(page: Page, text: string) {
  return page.getByText(text, { exact: true }).filter({ visible: true }).first();
}
