import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * Montage (`/montage`) in both skins. Modern is a resizable tile mosaic with
 * presets and saved layouts; classic is the legacy fixed grid driven by a
 * `Layout` select. The seed ships MontageLayout 9001 `e2e-Wall` in the legacy
 * gridstack shape, so "the saved layout loads" is a real compatibility check.
 */
/**
 * Count `POST /live/{id}/start` requests from now on. The seeded stack has
 * no cameras, so `/start` answers 503 and a live tile keeps retrying: a
 * stopped wall is one that sends none.
 */
function countStarts(page: Page): { total: () => number; reset: () => void } {
  let n = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && /^\/api\/v3\/live\/\d+\/start$/.test(new URL(r.url()).pathname)) n += 1;
  });
  return { total: () => n, reset: () => { n = 0; } };
}

const STOPPED_TILE = {
  classic: (id: number) => `montage-classic-stopped-${id}`,
  modern: (id: number) => `montage-stopped-${id}`,
} as const;

test.describe('Montage', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('modern: presets change the cell count @route:montage', async ({ loggedInPage: page }) => {
    await gotoSkin(page, '/montage', 'modern');

    // Presets and saved layouts live behind the toolbar's Layout disclosure.
    await page.getByRole('button', { name: /^Layout$/ }).click();
    await page.getByRole('button', { name: /^2×2$/ }).click();
    await expect(page.getByText(/4 cells/i)).toBeVisible();

    await page.getByRole('button', { name: /^1×1$/ }).click();
    await expect(page.getByText(/1 cell\b/i)).toBeVisible();

    await expect(page.getByRole('button', { name: /restart/i })).toBeVisible();
  });

  test('modern: the seeded legacy layout is offered and loads @route:montage', async ({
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

  test('modern montage ratio 1:1 squares the tiles @route:montage', async ({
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

  test('classic: the group filter narrows the grid @route:montage', async ({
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
    test(`${skin}: Pause All stops every montage stream @route:montage`, async ({ loggedInPage: page }) => {
      const starts = countStarts(page);
      const firstStart = page.waitForResponse(
        (r) => r.request().method() === 'POST' && /^\/api\/v3\/live\/\d+\/start$/.test(new URL(r.url()).pathname),
        { timeout: 20_000 },
      );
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
      starts.reset();
      await page.waitForTimeout(5_000);
      expect(starts.total()).toBe(0);

      const resumed = page.waitForRequest(
        (r) => r.method() === 'POST' && /^\/api\/v3\/live\/\d+\/start$/.test(new URL(r.url()).pathname),
        { timeout: 20_000 },
      );
      await toggle.click();
      await expect(toggle).toHaveAccessibleName('Pause All');
      await resumed;
      await expect(page.getByTestId(STOPPED_TILE[skin](SEED.monitors.frontDoor))).toHaveCount(0);
    });
  }
});
