import { test, expect, gotoSkin, SKINS, seededOnly, apiFetch } from './fixtures';
import { SEED } from './seed/seed-data';
import { expectPath } from './helpers/url';

/**
 * Timeline (`/timeline`, legacy `?view=timeline`) in both skins. The seeded
 * events sit relative to NOW(), so the default window draws them: the chart,
 * at least one event bar, and the key of monitor colours.
 */
test.describe('Timeline', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: draws the seeded events and the monitor key @route:timeline`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/timeline', skin);

      const chart = page.getByTestId('timeline-chart');
      await expect(chart).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('[data-testid^="timeline-event-"]').first()).toBeVisible();
      await expect(page.getByTestId('timeline-range')).not.toBeEmpty();
      // The key names the cameras the bars belong to.
      const key = skin === 'classic' ? page.locator('#key') : chart;
      await expect(key).toContainText(SEED.monitors.names[SEED.monitors.frontDoor]);
    });
  }

  for (const skin of SKINS) {
    // Events L7: hovering a bar previews it, a click opens that event.
    test(`${skin}: hovering an event bar previews it and a click opens the event @flow:timeline.open-event @skin:${skin} @route:timeline`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/timeline', skin);
      // A closed event: the open one's bar is redrawn as it grows, and a
      // hover on a moving bar can wait out the whole test in Firefox.
      const bar = page
        .locator(`[data-testid^="timeline-event-"]:not([data-testid="timeline-event-${SEED.events.open}"])`)
        .first();
      await expect(bar).toBeVisible({ timeout: 15_000 });
      const id = Number((await bar.getAttribute('data-testid'))?.replace('timeline-event-', ''));
      expect(SEED.events.first <= id && id <= SEED.events.last).toBe(true);

      // Events sent to the bar itself, not a pointer moved to where it is. The
      // bars are a few pixels wide and the range ends at "now", so they creep:
      // a real hover waited the whole test for one to hold still in Firefox
      // and WebKit, and a forced click landed beside it.
      await bar.dispatchEvent('mouseover');
      if (skin === 'modern') await expect(page.getByTestId('timeline-readout')).toBeVisible();
      await bar.dispatchEvent('click');
      await expectPath(page, `/events/${id}`);
    });

    // Events L9: Any Tag keeps the bars of tagged events only.
    test(`${skin}: tag=any draws tagged events only @flow:timeline.any-tag @skin:${skin} @route:timeline`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/timeline?tag=any', skin);
      const bars = page.locator('[data-testid^="timeline-event-"]');
      await expect(bars.first()).toBeVisible({ timeout: 15_000 });
      const listed = (await apiFetch(page, '/api/v3/events?tag_id=any&page=1&page_size=500')).body as { items: Array<{ id: number }> };
      const tagged = new Set(listed.items.map((e) => `timeline-event-${e.id}`));
      expect(tagged.size).toBeLessThan(SEED.events.count);
      const drawn = await bars.evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')!));
      for (const testId of drawn) expect(tagged).toContain(testId);
    });
  }
});
