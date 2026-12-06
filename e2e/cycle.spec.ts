import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';

/**
 * Cycle (`/cycle`) in both skins — one camera at a time, advancing on a
 * timer. The specs drive the transport by hand rather than waiting out the
 * interval, so they do not depend on wall-clock timing.
 */
test.describe('Cycle', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: steps through the cameras with the transport @flow:cycle.transport @skin:${skin} @route:cycle`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/cycle', skin);

      // Cycling starts on the first camera; pause so the timer cannot move it
      // underneath the assertions.
      // WebKit lets the video stage sit over the transport bar, so the hit
      // test finds the stage; the button itself is visible and enabled.
      await page.getByRole('button', { name: /^pause cycl(e|ing)$/i }).click({ force: true });
      await expect(visibleText(page, 'e2e-Front Door')).toBeVisible();

      await page.getByRole('button', { name: /^next monitor$/i }).click({ force: true });
      await expect(visibleText(page, 'e2e-Driveway')).toBeVisible();

      await page.getByRole('button', { name: /^previous monitor$/i }).click({ force: true });
      await expect(visibleText(page, 'e2e-Front Door')).toBeVisible();
    });

    test(`${skin}: picking a camera from the rail jumps straight to it @flow:cycle.pick @skin:${skin} @route:cycle`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/cycle', skin);
      // WebKit lets the video stage sit over the transport bar, so the hit
      // test finds the stage; the button itself is visible and enabled.
      await page.getByRole('button', { name: /^pause cycl(e|ing)$/i }).click({ force: true });

      await page.getByRole('button', { name: 'e2e-Garage', exact: true }).click({ force: true });
      await expect(visibleText(page, 'e2e-Garage')).toBeVisible();
    });
  }
});

test.describe('Cycle pause', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('classic cycle stays paused across Next @flow:cycle.pause-persists @skin:classic @route:cycle', async ({ loggedInPage: page }) => {
    // The page's own timers run on Playwright's clock, so the dwell
    // (ZM_WEB_REFRESH_CYCLE) passes without waiting for it.
    await page.clock.install();
    await gotoSkin(page, '/cycle', 'classic');
    const pause = page.getByRole('button', { name: 'Pause Cycle', exact: true });
    const play = page.getByRole('button', { name: 'Play Cycle', exact: true });
    const rail = page.getByRole('navigation', { name: 'Monitors' });

    await expect(rail.getByRole('button', { name: 'e2e-Front Door', exact: true })).toHaveAttribute('aria-current', 'true');
    await pause.click({ force: true });
    await page.getByRole('button', { name: 'Next Monitor', exact: true }).click({ force: true });
    const driveway = rail.getByRole('button', { name: 'e2e-Driveway', exact: true });
    await expect(driveway).toHaveAttribute('aria-current', 'true');
    await expect(pause).toBeDisabled();
    await expect(play).toBeEnabled();

    // Well past the dwell: still on the camera Next chose, still paused.
    await page.clock.runFor(30_000);
    await expect(driveway).toHaveAttribute('aria-current', 'true');
    await expect(pause).toBeDisabled();

    // The clock does move the cycle once it plays again.
    await play.click({ force: true });
    await page.clock.runFor(30_000);
    await expect(driveway).not.toHaveAttribute('aria-current', 'true');
  });
});

/**
 * The classic filter bar renders every camera as an <option>, which
 * `getByText` happily matches even though it is not visible. Restrict to
 * what an operator can actually see.
 */
function visibleText(page: Page, text: string) {
  return page.getByText(text, { exact: true }).filter({ visible: true }).first();
}
