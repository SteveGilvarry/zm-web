import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { readFile } from 'node:fs/promises';
import { SEED } from './seed/seed-data';
import { expectPath } from './helpers/url';

/**
 * The two per-frame views off an event, in both skins: legacy
 * `?view=stats&eid=&fid=` (`/events/$id/stats`) and `?view=frame&eid=&fid=`
 * (`/events/$id/frames/$fid`). The seed has frames but no frame JPEGs on
 * disk, so the frame spec asserts the image request goes out, not that it
 * decodes.
 */
const EVENT = SEED.events.withFrames[0]; // 9002 — 10 frames

test.describe('Event stats and frame views', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: the stats page shows the stats table @route:events.stats`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/events/${EVENT}/stats?fid=1`, skin);

      const table = page.getByTestId('stats-table');
      await expect(table).toBeVisible({ timeout: 15_000 });
      // stats.php's columns, Zone first and Score last.
      await expect(table.getByRole('columnheader', { name: 'Zone', exact: true })).toBeVisible();
      await expect(table.getByRole('columnheader', { name: 'Pixel Diff', exact: true })).toBeVisible();
      await expect(table.getByRole('columnheader', { name: 'Score', exact: true })).toBeVisible();
    });

    test(`${skin}: the frame viewer shows the frame and walks First/Prev/Next/Last @flow:events-frame.walk @skin:${skin} @route:events.frame`, async ({
      loggedInPage: page,
    }) => {
      const image = page.waitForRequest((r) => /\/api\/v3\/events\/\d+\/frames\/\d+\/image/.test(r.url()), {
        timeout: 15_000,
      });
      await gotoSkin(page, `/events/${EVENT}/frames/1`, skin);
      await image;

      // The frame box holds the image, or legacy's text once it fails to load.
      await expect(
        page.getByTestId('frame-image').or(page.getByText('No stored image for this frame.')),
      ).toBeVisible();

      // Modern draws the four as buttons; classic as links, greyed with no
      // href where they lead nowhere (frame.php #controls).
      const nav = (name: string) =>
        skin === 'modern'
          ? page.getByRole('button', { name, exact: true })
          : page.locator('#controls').getByText(name, { exact: true });
      for (const name of ['First', 'Prev', 'Next', 'Last']) await expect(nav(name)).toBeVisible();

      // Frame 1 cannot go back, only forward.
      if (skin === 'modern') {
        await expect(nav('First')).toBeDisabled();
        await expect(nav('Next')).toBeEnabled();
      } else {
        await expect(nav('First')).toHaveAttribute('aria-disabled', 'true');
      }
      await nav('Next').click();
      await expect(page).toHaveURL(new RegExp(`/events/${EVENT}/frames/2(\\?|$)`));
    });
  }

  for (const skin of SKINS) {
    // Event view F13: a frame's Score opens the stats page for that frame.
    test(`${skin}: a frame's Score opens its stats page @flow:events-stats.open-from-frames @skin:${skin} @route:events.stats`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/events/${EVENT}/frames`, skin);
      await page.getByTestId('frame-score-5').click();
      await expectPath(page, `/events/${EVENT}/stats`, { fid: '5' });
      await expect(page.getByTestId('stats-table')).toBeVisible({ timeout: 15_000 });
    });

    // Event view F7 (#97, #132): the frames export writes the rows newest
    // first. Classic offers legacy's six formats; modern's button writes CSV.
    test(`${skin}: the frames export downloads the event's frames newest first @flow:events-frames.export @skin:${skin} @route:events.frames`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/events/${EVENT}/frames`, skin);
      await expect(page.getByTestId('frame-score-10')).toBeVisible({ timeout: 15_000 });

      if (skin === 'classic') {
        await page.getByRole('button', { name: /export/i }).first().click();
        await expect(page.getByRole('menuitem')).toHaveText(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
        const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'JSON' }).click()]);
        expect(download.suggestedFilename()).toBe(`event-${EVENT}-frames.json`);
        const body = JSON.parse(await readFile(await download.path(), 'utf8')) as { data: Array<Record<string, unknown>> };
        const ids = body.data.map((r) => Number(r['Frame Id']));
        expect(ids).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
      } else {
        const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
        expect(download.suggestedFilename()).toBe(`event-${EVENT}-frames.csv`);
        const lines = (await readFile(await download.path(), 'utf8')).trim().split(/\r?\n/);
        expect(lines[0]).toMatch(/Frame Id/);
        expect(lines.slice(1).map((l) => Number(l.split(',')[0].replace(/"/g, '')))).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
      }
    });
  }
});
