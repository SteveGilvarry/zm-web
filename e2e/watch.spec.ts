import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';
import { expectNoRequest } from './helpers/requests';
import { waitForStreamStart } from './helpers/stream';
import { expectPath } from './helpers/url';
import { overrideConfig } from './helpers/config';
import { readFile } from 'node:fs/promises';

/**
 * Watch (`/monitors/$id`) in both skins.
 *
 * The seeded backend has no zmc, so `/live/{id}/start` answers 503 with
 * `Retry-After: 2` (zm-api master, 2026-12) and `/monitors/{id}/alarm` answers 503 ("shared
 * memory not found"). That is on purpose: these specs assert the control
 * surface and the requests it sends — the shapes that broke silently in the
 * past — while the live suite asserts that pixels actually move.
 */

const MON = SEED.monitors.frontDoor;

const UI = {
  modern: {
    selectHls: (p: Page) => p.getByRole('button', { name: /^hls$/i }).first().click(),
    selectWebRtc: (p: Page) => p.getByRole('button', { name: /^webrtc$/i }).first().click(),
    stills: (p: Page) => p.getByRole('button', { name: /^stills$/i }).first().click(),
  },
  classic: {
    // The <label> wraps the <select>, so its accessible name carries the
    // option text too; match on the caption prefix.
    selectHls: (p: Page) => p.getByLabel(/^player/i).selectOption('hls'),
    selectWebRtc: (p: Page) => p.getByLabel(/^player/i).selectOption('webrtc'),
  },
} satisfies Record<Skin, unknown>;

// The stack has no cameras and every write here is answered by a route mock,
// so nothing is shared between these tests and they run side by side. Left
// in order, this file alone held a Firefox shard for 95 s.
test.describe.configure({ mode: 'parallel' });

test.describe('Watch', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: shows the camera's runtime status and controls @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/monitors/${MON}`, skin);

      // Runtime strip carries the capture/analysis FPS from Monitor_Status.
      await expect(page.getByTestId('watch-runtime')).toContainText('15.0');
      await expect(page.locator('video')).toHaveCount(1);
      // Both skins expose the legacy alarm controls and a scale picker.
      // Classic has legacy's single toggle (watch.js forceAlarm/cancelAlarm),
      // which reads "Cancel Forced Alarm" only while an alarm is forced; the
      // hermetic stack has no zmc, so it never is. Modern keeps a separate
      // Cancel Alarm.
      await expect(page.getByRole('button', { name: /^force alarm$/i })).toBeVisible();
      if (skin === 'modern') {
        await expect(page.getByRole('button', { name: /^cancel alarm$/i })).toBeVisible();
      } else {
        await expect(page.getByRole('button', { name: /cancel/i })).toHaveCount(0);
      }
      await expect(page.getByLabel(/^scale/i).first()).toBeVisible();
      // …and a way back to the monitor's events.
      await expect(page.locator(`a[href*="/events?monitor_id=${MON}"]`).first()).toBeVisible();
    });

    test(`${skin}: switching the protocol re-starts the stream over HLS @flow:watch.protocol-switch @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/monitors/${MON}`, skin);

      const hls = waitForStreamStart(page, MON, { protocol: 'enable_hls' });
      await UI[skin].selectHls(page);
      expect(await hls, 'HLS must be asked for explicitly').toMatchObject({ enable_hls: true });

      const rtc = waitForStreamStart(page, MON, { protocol: 'enable_webrtc' });
      await UI[skin].selectWebRtc(page);
      expect(await rtc, 'WebRTC must be asked for explicitly').toMatchObject({ enable_webrtc: true });
    });

    // The route reuses the page when only $monitorId changes, and that path
    // once sent no /start for the new monitor, leaving the stage black.
    test(`${skin}: switching monitor in place starts the new monitor's stream @flow:watch.switch-monitor @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/monitors/${MON}`, skin);
      // Pin HLS so the request the switch sends is known: the seeded WebRTC
      // start fails and could fall back to HLS on its own. Wait for that
      // start, so the switch below happens after this monitor has started
      // rather than inside the auto-start delay.
      const first = waitForStreamStart(page, MON, { protocol: 'enable_hls' });
      await UI[skin].selectHls(page);
      await first;

      let target: number;
      let started: Promise<unknown>;
      if (skin === 'modern') {
        const next = page.getByRole('link', { name: /^next monitor$/i }).first();
        target = Number((await next.getAttribute('href'))?.match(/\/monitors\/(\d+)/)?.[1]);
        started = waitForStreamStart(page, target, { protocol: 'enable_hls' });
        await next.click();
      } else {
        target = SEED.monitors.driveway;
        await page.getByRole('button', { name: 'Toggle cycle sidebar' }).click();
        const pill = page.getByTestId('watch-cycle-sidebar').getByRole('button', { name: SEED.monitors.names[target] });
        started = waitForStreamStart(page, target, { protocol: 'enable_hls' });
        await pill.click();
      }
      await expect(page).toHaveURL(new RegExp(`/monitors/${target}(\\?|$)`));
      expect(await started, 'the new monitor must be started').toMatchObject({ enable_hls: true });
    });

    // Legacy watch.js:1202-1217 (#8195).
    test(`${skin}: ArrowRight moves to the next monitor and starts its stream @flow:watch.arrow-keys @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/monitors/${MON}`, skin);
      // Pin HLS and wait for this monitor's start, as the in-place switch
      // test does, so the key press lands after the auto-start.
      const first = waitForStreamStart(page, MON, { protocol: 'enable_hls' });
      await UI[skin].selectHls(page);
      await first;
      // Classic's player is a <select>, which keeps arrows for itself.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

      const started = page.waitForRequest((r) => {
        if (r.method() !== 'POST') return false;
        const m = new URL(r.url()).pathname.match(/^\/api\/v3\/live\/(\d+)\/start$/);
        if (!m || Number(m[1]) === MON) return false;
        try {
          return r.postDataJSON()?.enable_hls === true;
        } catch {
          return false;
        }
      }, { timeout: 20_000 });
      await page.keyboard.press('ArrowRight');
      const req = await started;
      const target = Number(new URL(req.url()).pathname.split('/')[4]);
      expect(SEED.monitors.all).toContain(target);
      await expect(page).toHaveURL(new RegExp(`/monitors/${target}(\\?|$)`));
    });

    // Legacy watch.php:289-293 (#8199): System viewers can draw the zones.
    test(`${skin}: Show Zones draws the monitor's zones over the stage @flow:watch.show-zones @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/monitors/${MON}`, skin);
      // Modern's zone panel may already hold the zones, so no request wait:
      // the polygon on the stage is what matters.
      await page.getByRole('button', { name: 'Show Zones' }).click();
      const overlay = page.getByTestId('watch-stage').getByTestId('zones-overlay');
      await expect(overlay.locator('polygon')).toHaveCount(1);
      await page.getByRole('button', { name: 'Hide Zones' }).click();
      await expect(overlay).toHaveCount(0);
    });

    test(`${skin}: Force Alarm sends the legacy alarm action @flow:watch.force-alarm @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, `/monitors/${MON}`, skin);

      const pending = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === `/api/v3/monitors/${MON}/alarm` &&
          r.request().method() === 'PATCH' &&
          r.request().postDataJSON()?.action === 'on',
        { timeout: 15_000 },
      );
      // Forcing an alarm writes an event, so both skins confirm first.
      page.once('dialog', (d) => void d.accept());
      await page.getByRole('button', { name: /^force alarm$/i }).click();
      const resp = await pending;

      // No zmc on the hermetic stack, so the trigger cannot succeed. What
      // matters here is that the page says so instead of pretending: the
      // backend's reason is surfaced in an alert, not swallowed.
      expect(resp.status()).toBe(503);
      await expect(page.getByRole('alert').filter({ hasText: /alarm/i }).first()).toBeVisible();
    });


    test(`${skin}: a portrait camera's stage fits the frame @route:monitors.watch`, async ({
    loggedInPage: page,
  }) => {
    // 9002 is ROTATE_90: 1280×720 stored, 720×1280 displayed. Sized by width
    // it would be roughly a frame and a half tall, and the app frame does not
    // scroll — you could not see the bottom of the picture. It must be sized
    // by height instead, which is what a measured fit buys.
    await gotoSkin(page, `/monitors/${SEED.monitors.driveway}`, skin);

    const video = page.locator('video').first();
    await expect(video).toBeAttached();
    const viewport = page.viewportSize()!;
    await expect
      .poll(async () => {
        const b = await video.boundingBox();
        if (!b) return 'no box';
        const insideY = b.y >= -1 && b.y + b.height <= viewport.height + 1;
        const insideX = b.x >= -1 && b.x + b.width <= viewport.width + 1;
        // Portrait: taller than wide, and inside the frame on both axes.
        return insideX && insideY && b.height > b.width ? 'fits' : `${Math.round(b.width)}x${Math.round(b.height)}@${Math.round(b.y)}`;
      }, { timeout: 15_000 })
      .toBe('fits');
  });
  }

  for (const skin of SKINS) {
    // Watch rows 41 to 43 (#75, #128). The seeded stack has no cameras, so
    // every start fails; a running cycle moves on from a camera that will not
    // start, which is the only way it advances here. A pick from the monitor
    // list is the operator choosing a camera: the cycle stops and stays on it,
    // even once that camera fails too.
    test(`${skin}: a running cycle moves on, and picking a monitor stops it there @flow:watch.cycle-advances @flow:watch.cycle-pick-stops @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      test.setTimeout(90_000);
      const isStart = (url: URL) => /^\/api\/v3\/live\/\d+\/start$/.test(url.pathname);
      // Aborted rather than 503: the player gives up in seconds, not after backoff.
      await page.route(isStart, (route) => route.abort());
      await gotoSkin(page, `/monitors/${MON}?cycle=true`, skin);
      await expect(page.getByRole('button', { name: 'Pause Cycle', exact: true })).toBeVisible();

      const onMonitor = () => Number(new URL(page.url()).pathname.match(/^\/monitors\/(\d+)$/)?.[1]);
      await expect.poll(onMonitor, { timeout: 45_000, message: 'the cycle should leave the first camera' }).not.toBe(MON);

      const picked = SEED.monitors.all.find((id) => id !== MON && id !== onMonitor())!;
      const name = SEED.monitors.names[picked];
      if (skin === 'modern') {
        await page.getByRole('button', { name: /^Filters/ }).click();
        await page.getByRole('list', { name: 'Monitors' }).getByRole('link', { name, exact: true }).click();
      } else {
        await page.getByTestId('watch-cycle-sidebar').getByRole('button', { name, exact: true }).click();
      }
      await expectPath(page, `/monitors/${picked}`);
      await expect(page.getByRole('button', { name: 'Play Cycle', exact: true })).toBeVisible();

      // The picked camera fails as well; a stopped cycle does not skip it.
      await expect(page.getByTestId('stream-error')).toBeVisible({ timeout: 30_000 });
      await expect.poll(onMonitor, { timeout: 3_000 }).toBe(picked);
      await expectPath(page, `/monitors/${picked}`);
    });

    // Watch row 71. The seed sets no timeout, so this page alone is told the
    // high-bandwidth profile's is 2 s. A stream counts as watched while it
    // is trying to connect, which is all a seeded stream does.
    test(`${skin}: the viewing timeout stops the stream and asks, and the answer starts it again @flow:watch.viewing-timeout @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }) => {
      await overrideConfig(page, { ZM_BANDWIDTH_DEFAULT: 'high', ZM_WEB_H_VIEWING_TIMEOUT: '2' });
      const first = waitForStreamStart(page, MON);
      await gotoSkin(page, `/monitors/${MON}`, skin);
      await first;

      const dialog = page.getByRole('dialog', { name: 'Are you still watching?' });
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      await expect(dialog).toContainText('Video paused. Continue watching?');
      // Stopped: the player no longer retries its start while the prompt is up.
      await expectNoRequest(
        page,
        (r) => r.method() === 'POST' && new URL(r.url()).pathname === `/api/v3/live/${MON}/start`,
        3_000,
        'stream start while the prompt is up',
      );

      const resumed = waitForStreamStart(page, MON);
      await dialog.getByRole('button', { name: skin === 'classic' ? 'Yes' : 'Continue watching', exact: true }).click();
      await expect(dialog).toBeHidden();
      await resumed;
    });
  }

  // Watch row 2 (#95): legacy greys Back when `document.referrer` is empty.
  test(`classic Back is greyed on a direct load and returns to the console after opening watch from it @flow:watch.classic-back @skin:classic @route:monitors.watch`, async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, `/monitors/${MON}`, 'classic');
    const back = page.getByRole('button', { name: 'Back', exact: true });
    await expect(back).toBeDisabled();

    await gotoSkin(page, '/', 'classic');
    await page.getByTestId(`console-row-${MON}`).locator(`a[href="/monitors/${MON}"]`).first().click();
    await expectPath(page, `/monitors/${MON}`);
    await expect(back).toBeEnabled();
    await back.click();
    await expectPath(page, '/');
  });

  // Watch rows 61 to 67 in classic (#97): legacy's events table under the
  // stream. The delete is answered here, so the open event stays.
  test(`classic watch events table deletes after the confirm and exports JSON @flow:watch.events-table @skin:classic @route:monitors.watch`, async ({
    loggedInPage: page,
  }) => {
    const garage = SEED.monitors.garage;
    const deletes: string[] = [];
    await page.route((url) => /^\/api\/v3\/events\/\d+$/.test(url.pathname), (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      deletes.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 204, body: '' });
    });
    await gotoSkin(page, `/monitors/${garage}`, 'classic');

    const table = page.locator('section[aria-labelledby="watch-events-heading"] table');
    const del = table.getByRole('button', { name: 'Delete event 9001', exact: true });
    await expect(del).toBeVisible({ timeout: 15_000 });

    // The trash icon asks first; Cancel sends nothing, Delete sends the one.
    await del.click();
    const dialog = page.getByRole('dialog', { name: 'Delete Confirmation' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(deletes).toEqual([]);
    await del.click();
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(() => deletes).toEqual(['/api/v3/events/9001']);

    await page.getByRole('button', { name: 'Export data' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'JSON' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^zm-events-[\dT-]+Z\.json$/);
    const body = JSON.parse(await readFile(await download.path(), 'utf8')) as { data: Array<Record<string, unknown>> };
    expect(body.data.length).toBeGreaterThan(0);
  });

  // Legacy watch.php:534-580. The garage monitor holds the open event (9001,
  // no EndDateTime). Other specs delete scratch events, so this asserts the
  // request, the order and the open row rather than a row count.
  test(`modern watch lists 20 events with delete and export @flow:watch.events-table @skin:modern @route:monitors.watch`, async ({
    loggedInPage: page,
  }) => {
    const garage = SEED.monitors.garage;
    const asked = page.waitForRequest((r) => {
      const url = new URL(r.url());
      return url.pathname === '/api/v3/events' && url.searchParams.get('monitor_id') === String(garage);
    });
    const deletes: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'DELETE') deletes.push(new URL(r.url()).pathname);
    });
    await gotoSkin(page, `/monitors/${garage}`, 'modern');

    const params = new URL((await asked).url()).searchParams;
    expect(params.get('page_size')).toBe('20');
    expect(params.get('sort')).toBe('id');
    expect(params.get('direction')).toBe('desc');

    // Located by its label reference, with the accessible name asserted once,
    // not with getByRole('table', { name }). Playwright 1.65's Firefox 159
    // build crashes its content process (SIGSEGV) when two role-and-name
    // queries run against a table named through aria-labelledby: getByRole
    // >> 'tbody tr' and then getByRole >> 'td' kills the tab even on a static
    // page with one row. Firefox 157 (Playwright 1.64) does not. Chromium
    // and WebKit are unaffected.
    const table = page.locator('table[aria-labelledby="watch-events-heading"]');
    await expect(table).toHaveAccessibleName('Events');
    const open =table.locator('tr[data-in-progress="true"]').filter({ hasText: 'Event-9001' });
    await expect(open).toBeVisible({ timeout: 15_000 });
    await expect(open).toContainText('In progress');
    await expect(open.getByRole('link', { name: '9001', exact: true })).toHaveAttribute('href', '/events/9001');

    // Ids run newest first.
    const ids = (await table.locator('tbody tr td:nth-child(2)').allTextContents()).map(Number);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.length).toBeLessThanOrEqual(20);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));

    // Delete asks first; cancel it and nothing is sent.
    await open.getByRole('button', { name: 'Delete event 9001' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete Confirmation' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(deletes).toEqual([]);

    await page.getByRole('button', { name: 'Export data' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
    await page.keyboard.press('Escape');
  });

  // control_functions.php `controlPanTilt`: the pad's centre on a
  // continuous camera is `moveStop`. The seeded dome is Pelco-D with
  // CanMoveCon; every PTZ command is answered here, so nothing reaches the
  // backend, and the Set Preset modal is only opened and cancelled.
  test(`classic PTZ centre button sends stop @flow:watch.ptz-stop @skin:classic @route:monitors.watch`, async ({
    loggedInPage: page,
  }) => {
    const dome = SEED.monitors.ptzDome;
    // Camera control follows ZM_OPT_CONTROL; make sure the seed's table has it on.
    await page.route((url) => url.pathname === '/api/v3/configs', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      for (const row of body.items ?? []) if (row.name === 'ZM_OPT_CONTROL') row.value = '1';
      await route.fulfill({ response: res, json: body });
    });
    const commands: string[] = [];
    await page.route((url) => url.pathname.startsWith(`/api/v3/ptz/monitors/${dome}/`) && !url.pathname.endsWith('/capabilities'), async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      commands.push(new URL(route.request().url()).pathname);
      await route.fulfill({ json: { success: true, message: 'ok' } });
    });
    await gotoSkin(page, `/monitors/${dome}`, 'classic');

    const panel = page.getByRole('complementary', { name: 'Camera control' });
    const pad = panel.getByRole('group', { name: 'Pan/Tilt' });
    await expect(pad).toBeVisible({ timeout: 15_000 });
    const stop = page.waitForRequest((r) =>
      r.method() === 'POST' && new URL(r.url()).pathname === `/api/v3/ptz/monitors/${dome}/move/stop`);
    await pad.getByRole('button', { name: 'Stop moving' }).click();
    await stop;
    // Polled: the request is seen leaving before the route handler above
    // has recorded it, and Firefox lost that race once.
    await expect.poll(() => commands).toEqual([`/api/v3/ptz/monitors/${dome}/move/stop`]);

    // The power buttons sit under legacy's "Control" heading.
    await expect(panel.getByRole('group', { name: 'Control' }).getByRole('button', { name: 'Wake' })).toBeVisible();

    // SET opens the Set Preset modal; Cancel sends nothing.
    await panel.getByRole('button', { name: 'Set', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Set Preset' });
    await expect(dialog.getByLabel('New Label')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(commands).toHaveLength(1);
  });

  // Classic has no Stream/Stills toggle: 1.39.41's watch page has none.
  test(`modern: the stills view stops asking for a live stream @flow:watch.stills @skin:modern @route:monitors.watch`, async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, `/monitors/${MON}`, 'modern');
    await page.getByRole('button', { name: /^stills$/i }).first().click();

    // Snapshot mode swaps the <video> for a refreshing <img> pointed at
    // /snapshot. Assert the swap, not that the picture renders: a hermetic
    // stack has no capture daemon, so the endpoint answers 404 (no shared
    // memory) or 503, and the app deliberately hides an image that fails to
    // load. This used to pass only because `.first()` sometimes matched a
    // different image that did load.
    const still = page.locator('img[src*="/snapshot"]').first();
    await expect(still).toHaveAttribute('src', /\/snapshot/, { timeout: 15_000 });

    // …and stops asking for a live one. The modern skin keeps both stream
    // hooks mounted and only starts the active protocol, so the <video>
    // element staying in the DOM is by design — what must stop is the
    // traffic.
    await expectNoRequest(
      page,
      (r) => r.url().includes('/api/v3/live/') && r.method() === 'POST',
      2_000,
      'live stream request',
    );
  });
});
