import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, reviewTransport, SKINS, seededOnly, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';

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

    test(`${skin}: widening the range asks the backend for a bigger window @route:montagereview`, async ({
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
    test(`${skin}: review Events button lists the window's events @route:montagereview`, async ({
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
      const startBox = skin === 'classic' ? await page.getByLabel('Date Time >=').inputValue() : null;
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

      await expect.poll(() => new URL(page.url()).pathname).toBe('/events');
      const target = new URL(page.url()).searchParams;
      // A datetime-local box drops `:00` when the window starts on a whole
      // minute; the URL always carries the seconds.
      const withSeconds = (v: string) => (v.length === 16 ? `${v}:00` : v);
      expect(withSeconds(target.get('start') ?? '')).toBe(withSeconds(expectedStart));
      expect(target.get('end')).toBeTruthy();
      for (const id of SEED.monitors.all) {
        expect(target.get('monitor_id') ?? '').toContain(String(id));
      }
      expect((await listed).ok()).toBe(true);
    });
  }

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
