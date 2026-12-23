import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * Zones (`/monitors/$id/zones`) in both skins. The seed gives every monitor
 * one full-frame Active zone in **pixel** coordinates with the legacy default
 * thresholds, which is what makes the coordinate assertion here worth having:
 * a past bug rewrote pixel coords as percentages and saved them.
 *
 * This route is also the one the flat-file router used to swallow — the URL
 * rendered the Watch page instead of the editor — so "the editor is what
 * loads" is a regression test, not a formality.
 */
const MON = SEED.monitors.frontDoor;
const MON_NAME = SEED.monitors.names[MON];

/** Opens the seeded zone in the editor. */
async function openZone(page: Page, skin: Skin) {
  await gotoSkin(page, `/monitors/${MON}/zones`, skin);
  // Both skins list the zones in a table whose name cell opens the editor.
  await page
    .getByRole('table', { name: 'Zones' })
    .getByRole('button', { name: 'e2e-All', exact: true })
    .click();
  await expect(page.getByLabel('Point 1 X', { exact: true })).toBeVisible({ timeout: 10_000 });
}

test.describe('Zones', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: lists the monitor's zones over its frame @route:monitors.zones`, async ({
      loggedInPage: page,
    }) => {
      const zones = page.waitForResponse(
        (r) => r.url().includes(`/api/v3/monitors/${MON}/zones`) && r.request().method() === 'GET',
      );
      await gotoSkin(page, `/monitors/${MON}/zones`, skin);
      const body = (await (await zones).json()) as { items: Array<{ name: string; units: string }> };
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({ name: 'e2e-All', units: 'Pixels' });

      // The zone shows up in the list, labelled with its type. (Classic also
      // paints the name into an SVG <title> on the frame, which is hidden —
      // hence the role, not a bare text match.)
      await expect(
        page
          .getByRole('button', { name: /^e2e-All/ })
          .or(page.getByRole('cell', { name: 'e2e-All', exact: true }))
          .first(),
      ).toBeVisible();
      await expect(page.getByText(/active/i).first()).toBeVisible();
      // Breadcrumb back to the camera it belongs to.
      await expect(page.locator(`a[href="/monitors/${MON}"]`).first()).toBeVisible();
    });

    test(`${skin}: opening a zone keeps its pixel coordinates and saves them unchanged @flow:zones.save @skin:${skin} @route:monitors.zones`, async ({
      loggedInPage: page,
    }) => {
      await openZone(page, skin);

      // The seeded polygon is full-frame in pixels. Modern's point table shows
      // those integers; classic's shows percent of the frame, as legacy's does.
      const seeded = skin === 'classic'
        ? [['0.00', '0.00'], ['99.95', '0.00'], ['99.95', '99.91'], ['0.00', '99.91']]
        : [[0, 0], [1919, 0], [1919, 1079], [0, 1079]];
      for (const [i, [x, y]] of seeded.entries()) {
        await expect(page.getByLabel(`Point ${i + 1} X`, { exact: true })).toHaveValue(String(x), {
          timeout: 10_000,
        });
        await expect(page.getByLabel(`Point ${i + 1} Y`, { exact: true })).toHaveValue(String(y));
      }

      // Saving sends the same integer pixels back, labelled as pixels,
      // whichever way the table shows them. The PUT is answered here so the
      // seed row stays as it is for the other specs.
      let sent: { coords?: string; units?: string } | null = null;
      await page.route(`**/api/v3/zones/9001`, async (route) => {
        if (route.request().method() !== 'PUT') return route.fallback();
        sent = route.request().postDataJSON();
        await route.fulfill({ json: { id: 9001, monitor_id: MON, name: 'e2e-All', ...sent } });
      });
      await page.getByRole('button', { name: /^save$/i }).first().click();
      await expect.poll(() => sent, { timeout: 10_000 }).not.toBeNull();
      expect(sent).toMatchObject({ coords: '0,0 1919,0 1919,1079 0,1079', units: 'Pixels' });
    });

    test(`${skin}: arrow keys move the selected point and Undo takes it back @flow:zones.undo @skin:${skin} @route:monitors.zones`, async ({
      loggedInPage: page,
    }) => {
      await openZone(page, skin);
      const x1 = page.getByLabel('Point 1 X', { exact: true });
      const loaded = await x1.inputValue();
      const undo = page.getByRole('button', { name: 'Undo', exact: true });
      await expect(undo).toBeDisabled();

      // 1% of the 1920 px frame, 10% with Shift.
      await page.getByRole('button', { name: 'Point 1', exact: true }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(x1).toHaveValue(skin === 'classic' ? '1.00' : '19.2');
      await page.keyboard.press('Shift+ArrowRight');
      await expect(x1).toHaveValue(skin === 'classic' ? '11.00' : '211.2');
      await page.keyboard.press('Control+z');
      await expect(x1).toHaveValue(loaded);

      // Adding a point, then the button.
      await page.getByRole('button', { name: 'Add a point after point 1' }).click();
      await expect(page.getByLabel('Point 5 X', { exact: true })).toBeVisible();
      await undo.click();
      await expect(page.getByLabel('Point 5 X', { exact: true })).toHaveCount(0);
      await expect(undo).toBeDisabled();
    });

    test(`${skin}: saves the settings as a preset and deletes it again @flow:zones.presets @skin:${skin} @route:monitors.zones`, async ({
      loggedInPage: page,
    }) => {
      const name = `e2e-preset-${skin}-${Date.now()}`;
      const answers: string[] = [];
      page.on('dialog', (dialog) => {
        answers.push(dialog.type());
        void dialog.accept(dialog.type() === 'prompt' ? name : undefined);
      });
      await openZone(page, skin);

      await page
        .getByRole('button', { name: skin === 'classic' ? 'Save current zone detection settings as a preset' : 'Save as preset' })
        .click();
      const preset = page.getByLabel('Preset', { exact: true });
      const option = preset.locator('option', { hasText: name });
      await expect(option).toHaveCount(1);
      // The new preset is the chosen one, so Delete acts on it.
      await expect(preset).toHaveValue((await option.getAttribute('value')) ?? '');

      await page.getByRole('button', { name: skin === 'classic' ? 'Delete selected user preset' : 'Delete preset' }).click();
      await expect(option).toHaveCount(0);
      expect(answers).toEqual(['prompt', 'confirm']);
    });

    test(`${skin}: every monitor's zones are on one page and open on their own monitor @flow:zones.all-open-zone @skin:${skin} @route:zones.all`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/zones', skin);
      for (const id of SEED.monitors.all) {
        await expect(page.getByRole('region', { name: SEED.monitors.names[id], exact: true })).toBeVisible();
      }
      await page
        .getByRole('table', { name: `Zones of ${MON_NAME}` })
        .getByRole('button', { name: 'e2e-All', exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`/monitors/${MON}/zones\\?.*zid=9001`));
      await expect(page.getByLabel('Point 1 X', { exact: true })).toBeVisible({ timeout: 10_000 });
    });
  }
});
