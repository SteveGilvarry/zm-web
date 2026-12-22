import type { Request } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';
import { expectNoRequest } from './helpers/requests';
import { overrideConfig } from './helpers/config';
import { expectPath } from './helpers/url';

/**
 * Montage (`/montage`) in both skins. Modern is a resizable tile mosaic with
 * presets and saved layouts; classic is the legacy fixed grid driven by a
 * `Layout` select. The seed ships MontageLayout 9001 `e2e-Wall` in the legacy
 * gridstack shape, so "the saved layout loads" is a real compatibility check.
 */
/**
 * A `POST /live/{id}/start`. The seeded stack has no cameras, so `/start`
 * answers 503 and a live tile keeps retrying: a stopped wall is one that
 * sends none.
 */
const isStart = (r: Request) =>
  r.method() === 'POST' && /^\/api\/v3\/live\/\d+\/start$/.test(new URL(r.url()).pathname);

const STOPPED_TILE = {
  classic: (id: number) => `montage-classic-stopped-${id}`,
  modern: (id: number) => `montage-stopped-${id}`,
} as const;

test.describe('Montage', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('modern: presets change the cell count @flow:montage.layout-preset @skin:modern @route:montage', async ({ loggedInPage: page }) => {
    await gotoSkin(page, '/montage', 'modern');

    // Presets and saved layouts live behind the toolbar's Layout disclosure.
    await page.getByRole('button', { name: /^Layout$/ }).click();
    await page.getByRole('button', { name: /^2×2$/ }).click();
    await expect(page.getByText(/4 cells/i)).toBeVisible();

    await page.getByRole('button', { name: /^1×1$/ }).click();
    await expect(page.getByText(/1 cell\b/i)).toBeVisible();

    await expect(page.getByRole('button', { name: /restart/i })).toBeVisible();
  });

  test('modern: the seeded legacy layout is offered and loads @flow:montage.saved-layout @skin:modern @route:montage', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/montage', 'modern');

    await page.getByRole('button', { name: /^Layout$/ }).click();
    const layouts = page.getByLabel(/saved layouts/i).first();
    await expect(layouts).toBeVisible();
    await layouts.selectOption(String(SEED.montageLayout));

    // e2e-Wall places all four cameras on a 12-column grid.
    await expect(page.getByText(/4 cells/i)).toBeVisible();
  });

  test('modern montage ratio 1:1 squares the tiles @flow:montage.ratio @skin:modern @route:montage', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/montage', 'modern');

    // The wall seeds a cell per capturing camera from the monitor list.
    const tiles = page.locator('[data-testid^="montage-tile-"]');
    await expect(tiles.first()).toBeVisible();

    await page.getByRole('button', { name: /^Display$/ }).click();
    await page.getByRole('combobox', { name: 'Ratio', exact: true }).selectOption('1:1');

    const count = await tiles.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await expect.poll(async () => {
        const box = await tiles.nth(i).boundingBox();
        return box ? Math.abs(box.width - box.height) : Infinity;
      }).toBeLessThanOrEqual(1);
    }
  });

  test('classic: one grid cell per monitor @route:montage', async ({ loggedInPage: page }) => {
    await gotoSkin(page, '/montage', 'classic');

    await expect(page.getByTestId('montage-classic-grid')).toBeVisible();
    for (const id of SEED.monitors.all) {
      await expect(page.getByTestId(`montage-classic-cell-${id}`)).toBeVisible();
    }
    // Legacy layout picker, not the modern preset rail.
    await expect(page.getByLabel(/^layout/i).first()).toBeVisible();
  });

  test('classic: the group filter narrows the grid @flow:montage.group-filter @skin:classic @route:montage', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/montage', 'classic');

    // Legacy's monitor filter row is a Chosen box, not a bare <select>.
    await page.getByRole('combobox', { name: 'Group', exact: true }).click();
    await page.getByRole('option', { name: 'e2e-Front', exact: true }).click();
    await expect(page.getByTestId(`montage-classic-cell-${SEED.monitors.frontDoor}`)).toBeVisible();
    await expect(page.getByTestId(`montage-classic-cell-${SEED.monitors.garage}`)).toHaveCount(0);
  });

  for (const skin of SKINS) {
    test(`${skin}: a legacy GroupId[] link opens the wall on that group @flow:montage.legacy-group-link @skin:${skin} @route:montage`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/?view=montage&GroupId%5B%5D=${SEED.groups.front}`, skin);
      await expectPath(page, '/montage');

      // e2e-Front holds the front door only. Classic drops the other tiles;
      // modern keeps their cells and says they are filtered.
      if (skin === 'classic') {
        await expect(page.getByTestId(`montage-classic-cell-${SEED.monitors.frontDoor}`)).toBeVisible();
        await expect(page.getByTestId(`montage-classic-cell-${SEED.monitors.garage}`)).toHaveCount(0);
      } else {
        await expect(page.getByTestId(`montage-tile-${SEED.monitors.frontDoor}`)).toBeVisible();
        await expect(page.getByText('e2e-Garage (filtered)')).toBeVisible();
      }
    });
  }

  for (const skin of SKINS) {
    test(`${skin}: Pause All stops every montage stream @flow:montage.pause-all @skin:${skin} @route:montage`, async ({ loggedInPage: page }) => {
      const firstStart = page.waitForResponse((r) => isStart(r.request()), { timeout: 20_000 });
      await gotoSkin(page, '/montage', skin);
      // The wall is live: at least one tile asked for its stream.
      await firstStart;

      const toggle = page.getByTestId('montage-pause-all');
      await expect(toggle).toHaveAccessibleName('Pause All');
      await toggle.click();
      await expect(toggle).toHaveAccessibleName('Resume All');
      for (const id of SEED.monitors.all) {
        await expect(page.getByTestId(STOPPED_TILE[skin](id))).toBeAttached();
      }

      // Nothing on the wall asks for a stream while paused.
      await expectNoRequest(page, isStart, 5_000, 'stream start while paused');

      const resumed = page.waitForRequest(isStart, { timeout: 20_000 });
      await toggle.click();
      await expect(toggle).toHaveAccessibleName('Pause All');
      await resumed;
      await expect(page.getByTestId(STOPPED_TILE[skin](SEED.monitors.frontDoor))).toHaveCount(0);
    });
  }

  for (const skin of SKINS) {
    // Montage row M24 (#107, #108). The seed sets no timeout, so this page
    // alone is told the high-bandwidth profile's is 2 s.
    test(`${skin}: the viewing timeout stops the wall and asks, and the answer starts it again @flow:montage.viewing-timeout @skin:${skin} @route:montage`, async ({ loggedInPage: page }) => {
      await overrideConfig(page, { ZM_BANDWIDTH_DEFAULT: 'high', ZM_WEB_H_VIEWING_TIMEOUT: '2' });
      const firstStart = page.waitForRequest(isStart, { timeout: 20_000 });
      await gotoSkin(page, '/montage', skin);
      await firstStart;

      const dialog = page.getByRole('dialog', { name: 'Are you still watching?' });
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      for (const id of SEED.monitors.all) {
        await expect(page.getByTestId(STOPPED_TILE[skin](id))).toBeAttached();
      }
      await expectNoRequest(page, isStart, 3_000, 'stream start while the prompt is up');

      const resumed = page.waitForRequest(isStart, { timeout: 20_000 });
      await dialog.getByRole('button', { name: 'Yes', exact: true }).click();
      await expect(dialog).toBeHidden();
      await resumed;
    });
  }
});
