import type { Page } from '@playwright/test';
import {
  test,
  expect,
  gotoSkin,
  SKINS,
  seededOnly,
  scratchEvent,
  apiFetch,
} from './fixtures';
import { SEED } from './seed/seed-data';
import { expectPath } from './helpers/url';

/**
 * Event detail and its frames table, in both skins. The seeded stack has no
 * video files on disk, so these specs assert the controls, the navigation and
 * the requests that go out — not that pixels move. Real playback stays in the
 * live suite (`events-playback.spec.ts`), which runs against a box with media.
 */

const EVENT = SEED.events.withFrames[0]; // 9002 — 10 frames, tagged, mid-list

function eventPatch(p: Page, id: number) {
  return p.waitForResponse(
    (r) => new URL(r.url()).pathname === `/api/v3/events/${id}` && r.request().method() === 'PATCH',
    { timeout: 15_000 },
  );
}

/** Archive is a button in modern and a toolbar button in classic — same name. */
function archiveButton(p: Page) {
  return p.getByRole('button', { name: /^(archive|unarchive)$/i }).first();
}

// Each describe below is its own unit: the describes run side by side, the
// tests inside one stay in order on one worker (several write the same rows).
test.describe.configure({ mode: 'parallel' });

test.describe('Event detail', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: shows the playback surface, stats and tags @route:events.detail`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/events/${EVENT}`, skin);

      await expect(page.locator('video')).toHaveCount(1);
      await expect(page.getByText(/frame scrubber/i)).toBeVisible();
      // Replay mode and speed are the two controls every legacy operator uses.
      await expect(page.getByLabel(/replay/i).first()).toBeVisible();
      await expect(page.getByLabel('Playback speed')).toBeVisible();
      // The seeded tag link renders and can be removed (we do not click it).
      await expect(page.getByRole('button', { name: /remove tag e2e-person/i })).toBeVisible();
      // Frames link points at the sibling route.
      await expect(page.locator(`a[href="/events/${EVENT}/frames"]`).first()).toBeVisible();
    });

    test(`${skin}: prev/next walk the monitor's events @flow:event.prev-next @skin:${skin} @route:events.detail`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/events/${EVENT}`, skin);

      // 9002 is the newest event on its monitor, so Next is at the end of
      // the walk. Modern disables it; classic keeps it live as legacy does
      // and says "No more events" when pressed (event.js streamNext).
      // Then step back and forward again.
      // Modern's Prev is named "Prev, Previous event" (its visible text leads,
      // WCAG 2.5.3; Chrome puts a space before the comma, jsdom does not);
      // classic's icon button is still just "Previous event".
      const prev = page.getByRole('button', { name: /^(prev ?, )?previous event$/i });
      const next = page.getByRole('button', { name: /^next event$/i });
      if (skin === 'modern') {
        await expect(next).toBeDisabled();
      } else {
        await next.click();
        await expect(page.getByTestId('event-replay-message')).toHaveText('No more events');
        await expect(page).toHaveURL(new RegExp(`/events/${EVENT}(\\?|$)`));
      }
      await expect(prev).toBeEnabled();

      await prev.click();
      await expect(page).toHaveURL(/\/events\/\d+/);
      const older = Number(new URL(page.url()).pathname.split('/').pop());
      expect(older).not.toBe(EVENT);

      await page.getByRole('button', { name: /^next event$/i }).click();
      await expect(page).toHaveURL(new RegExp(`/events/${EVENT}(\\?|$)`));
    });

    test(`${skin}: an event still recording asks for its playlist, not the mp4 @flow:event.in-progress-hls @skin:${skin} @route:events.detail`, async ({
      loggedInPage: page,
    }) => {
      // /info answers in_progress, playable_direct false, recommended_mode
      // "event" for an open event even with no files on disk; the mp4 does
      // not exist until the event closes.
      const mp4: string[] = [];
      page.on('request', (r) => { if (r.url().includes('/stream/video.mp4')) mp4.push(r.url()); });
      const playlist = page.waitForRequest((r) => r.url().includes(`/events/${SEED.events.open}/stream/playlist.m3u8`));
      await gotoSkin(page, `/events/${SEED.events.open}`, skin);
      await playlist;
      expect(mp4).toEqual([]);
    });

    test(`${skin}: archive round-trips through PATCH @flow:event.archive @skin:${skin} @route:events.detail`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const id = scratchEvent(testInfo.project.name, skin);
      await gotoSkin(page, `/events/${id}`, skin);

      const pending = eventPatch(page, id);
      await archiveButton(page).click();
      const resp = await pending;
      expect(resp.status()).toBe(200);
      expect(resp.request().postDataJSON()).toMatchObject({ archived: true });

      // The backend really holds it, not just the cache.
      const after = await apiFetch(page, `/api/v3/events/${id}`);
      expect((after.body as { archived: number }).archived).toBe(1);

      // Put it back the way the fixture set expects.
      const undo = await apiFetch(page, `/api/v3/events/${id}`, {
        method: 'PATCH',
        body: { archived: false },
      });
      expect(undo.status).toBe(200);
    });

    test(`${skin}: Edit saves the notes field @flow:event.edit @skin:${skin} @route:events.detail`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const id = scratchEvent(testInfo.project.name, skin);
      const before = await apiFetch(page, `/api/v3/events/${id}`);
      const originalNotes = (before.body as { notes: string | null }).notes ?? '';
      const notes = `e2e-probe ${testInfo.project.name} ${skin} ${Date.now()}`;

      await gotoSkin(page, `/events/${id}`, skin);
      await page.getByRole('button', { name: /^edit$/i }).first().click();

      const form = page.getByTestId('event-edit-form');
      await expect(form).toBeVisible();
      await form.getByLabel(/event notes/i).fill(notes);

      const pending = eventPatch(page, id);
      await form.getByRole('button', { name: /^save$/i }).click();
      const resp = await pending;
      expect(resp.status()).toBe(200);
      expect(resp.request().postDataJSON()).toMatchObject({ notes });

      await expect(form).toHaveCount(0);
      const after = await apiFetch(page, `/api/v3/events/${id}`);
      expect((after.body as { notes: string }).notes).toBe(notes);

      await apiFetch(page, `/api/v3/events/${id}`, {
        method: 'PATCH',
        body: { notes: originalNotes },
      });
    });

    test(`${skin}: the frames link opens the per-frame table @flow:event.open-frames @skin:${skin} @route:events.frames`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/events/${EVENT}`, skin);
      await page.locator(`a[href="/events/${EVENT}/frames"]`).first().click();

      await expect(page).toHaveURL(new RegExp(`/events/${EVENT}/frames`));
      const table = page.getByTestId('frames-table');
      await expect(table).toBeVisible();
      // The seed gives 9002 ten frames, of which 4-6 are Alarm.
      await expect(table.locator('tbody tr')).toHaveCount(10);
      await expect(page.getByTestId('frame-row-5')).toContainText('Alarm');
      // Newest first, legacy's FrameId DESC default (ajax/frames.php).
      await expect(table.locator('tbody tr').first()).toHaveAttribute('data-testid', 'frame-row-10');
      await expect(table.locator('tbody tr').last()).toHaveAttribute('data-testid', 'frame-row-1');

      // And back where the operator came from. Legacy's Back is history, not
      // a link to the event, so both skins render a button that pops the
      // stack — here, straight back to the event page.
      await page.getByRole('button', { name: /^back$/i }).click();
      await expect(page).toHaveURL(new RegExp(`/events/${EVENT}(\\?|$)`));
    });
  }
});

/**
 * `stamp` moved by `ms`, written the way it came: with its zone suffix when
 * it has one, otherwise as the same zoneless form the API sent.
 */
function shiftStamp(stamp: string, ms: number): string {
  const zone = /(Z|[+-]\d\d:?\d\d)$/.exec(stamp)?.[1];
  if (zone) return new Date(Date.parse(stamp) + ms).toISOString();
  const moved = new Date(Date.parse(`${stamp.replace(' ', 'T')}Z`) + ms).toISOString();
  return moved.slice(0, 19).replace('T', stamp.includes('T') ? 'T' : ' ');
}

test.describe('Event detail, end of an event', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  // On Front Door, 9002 is the next event after 9006, about six hours later.
  const OLDER = 9006;
  const NEWER = 9002;

  for (const skin of SKINS) {
    // Event view H3 (#77): Replay All waits out the real gap to the next
    // event, then plays it. The seeded events have no video, so the end of
    // playback is the player's own `ended` event, sent here. The seeded gap
    // is about six hours; jumping the page clock that far makes every token
    // look expired and the app goes to the login page, so the older event's
    // end is answered here as 20 seconds before the next one starts and the
    // clock only moves that far.
    test(`${skin}: Replay All moves on to the next event once the gap has passed @flow:event.replay-all @skin:${skin} @route:events.detail`, async ({
      loggedInPage: page,
    }) => {
      const GAP_MS = 20_000;
      await page.route((url) => url.pathname === `/api/v3/events/${OLDER}`, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const headers = route.request().headers();
        const [older, newer] = await Promise.all([
          route.fetch(),
          page.request.get(route.request().url().replace(`/events/${OLDER}`, `/events/${NEWER}`), { headers }),
        ]);
        const body = await older.json() as { end_date_time: string };
        const nextStart = (await newer.json() as { start_date_time: string }).start_date_time;
        body.end_date_time = shiftStamp(nextStart, -GAP_MS);
        return route.fulfill({ response: older, json: body });
      });
      await page.clock.install();
      await gotoSkin(page, `/events/${OLDER}`, skin);
      await expect(page.locator('video')).toHaveCount(1);
      await page.getByLabel(/replay/i).first().selectOption('all');

      // The next event is looked up after the page opens. An `ended` sent
      // before that answer lands reads as "No more events", and that line
      // then stays up, so wait until the page knows its next event.
      const knowsNext = skin === 'modern'
        ? page.getByRole('button', { name: 'Next event' }).first()
        : page.getByRole('button', { name: 'Apply the last tag, then play the next event' });
      await expect(knowsNext).toBeEnabled();
      await page.locator('video').dispatchEvent('ended');
      await expect(page.getByText(/to next event\./)).toBeVisible();
      // Still here: All counts the gap down, where Gapless would go at once.
      await page.clock.runFor(5_000);
      await expectPath(page, `/events/${OLDER}`);

      await page.clock.runFor(GAP_MS);
      await expectPath(page, `/events/${NEWER}`);
    });

    // Event view T12: after a delete the next event opens. The delete is
    // answered here so the seeded row stays.
    test(`${skin}: deleting an event asks first, then opens the next one @flow:event.delete-then-next @skin:${skin} @route:events.detail`, async ({
      loggedInPage: page,
    }) => {
      const deletes: string[] = [];
      await page.route((url) => url.pathname === `/api/v3/events/${OLDER}`, (route) => {
        if (route.request().method() !== 'DELETE') return route.fallback();
        deletes.push(route.request().url());
        return route.fulfill({ status: 204, body: '' });
      });
      await gotoSkin(page, `/events/${OLDER}`, skin);

      await page.getByRole('button', { name: /^delete( event)?$/i }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Delete Event' });
      await expect(dialog).toContainText(`Delete event #${OLDER}`);
      await dialog.getByRole('button', { name: /^cancel$/i }).click();
      await expect(dialog).toHaveCount(0);
      expect(deletes).toEqual([]);

      await page.getByRole('button', { name: /^delete( event)?$/i }).first().click();
      await dialog.getByRole('button', { name: /^delete( event)?$/i }).click();
      await expectPath(page, `/events/${NEWER}`);
      expect(deletes).toHaveLength(1);
    });
  }
});

test.describe('Event frames', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: an event with no frames shows an empty table, not an error @route:events.frames`, async ({
      loggedInPage: page,
    }) => {
      // 9001 is the still-open Continuous event; the seed gives it no Frames.
      await gotoSkin(page, `/events/${SEED.events.open}/frames`, skin);
      await expect(page.getByRole('alert')).toHaveCount(0);
      const emptyOrTable = page
        .getByTestId('frames-table')
        .or(page.locator('[data-state="empty"]'));
      await expect(emptyOrTable.first()).toBeVisible();
    });
  }

  test('classic Back is disabled on a direct load and enabled after navigating in @flow:event.classic-back @skin:classic @route:events.detail', async ({
    loggedInPage: page,
  }) => {
    // `page.goto` is a typed URL: no referrer, so legacy's event.js greys
    // Back. The tab already has the fixture's landing page behind it, which
    // is the history.length case that used to leave Back live.
    await gotoSkin(page, `/events/${EVENT}`, 'classic');
    const back = page.getByRole('button', { name: 'Back', exact: true });
    await expect(back).toBeDisabled();

    // An in-app move (Prev) puts an entry of ours behind the page.
    await page.getByRole('button', { name: /^previous event$/i }).click();
    await expect(page).not.toHaveURL(new RegExp(`/events/${EVENT}(\\?|$)`));
    await expect(back).toBeEnabled();

    // And Back returns to the event we came from, inside the app.
    await back.click();
    await expect(page).toHaveURL(new RegExp(`/events/${EVENT}(\\?|$)`));
  });
});

test('modern: the player controls stay on a picture narrower than one row of them @skin:modern @route:events.detail', async ({
  loggedInPage: page,
}) => {
  test.skip(seededOnly.condition, seededOnly.reason);
  // A portrait camera, which the seed has none of.
  const id = SEED.events.withFrames[0];
  await page.route(new RegExp(`/api/v3/events/${id}(\\?|$)`), async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), width: 1080, height: 1920 } });
  });
  await page.setViewportSize({ width: 1280, height: 760 });
  await gotoSkin(page, `/events/${id}`, 'modern');

  const button = page.getByRole('button', { name: 'Fullscreen', exact: true });
  await expect(button).toBeVisible();
  const cut = await button.evaluate((el) => {
    const box = el.closest('.group')!.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return { right: b.right - box.right, bottom: b.bottom - box.bottom };
  });
  expect(cut.right).toBeLessThanOrEqual(0);
  expect(cut.bottom).toBeLessThanOrEqual(0);
});
