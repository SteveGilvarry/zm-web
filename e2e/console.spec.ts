import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly, apiFetch, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';
import { expectPath } from './helpers/url';
import { expectNoRequest } from './helpers/requests';

/**
 * Console — the landing page, in both skins. Modern is a status line over a
 * camera wall that fills the frame; classic is the legacy dense table with
 * the SCAN/ADD/CLONE toolbar. Both read the same `useConsoleData`, so the
 * counts they show are the assertion that matters.
 */
test.describe('Console', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('modern: status line, and the whole fleet on the wall @route:console', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/', 'modern');

    const status = page.getByRole('region', { name: 'Console status' });
    for (const label of [/cameras/i, /events \(24h\)/i, /recording/i, /alarms/i, /disk/i]) {
      await expect(status.getByText(label).first()).toBeVisible();
    }
    const wall = page.getByRole('region', { name: 'Cameras' });
    for (const id of SEED.monitors.all) {
      await expect(wall.locator(`a[href="/monitors/${id}"]`).first()).toBeVisible();
    }

    // Daemon detail is one click away rather than taking a third of the page.
    await expect(page.getByText('Daemons', { exact: true })).toHaveCount(0);
    await status.getByRole('button', { name: /, System detail$/ }).click();
    await expect(page.getByText('Daemons', { exact: true })).toBeVisible();
  });

  test('classic: the legacy table lists every monitor with its event counts @route:console', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/', 'classic');

    const table = page.getByTestId('console-classic-table');
    await expect(table).toBeVisible();
    await expect(table.locator('tbody tr')).toHaveCount(SEED.monitors.all.length);

    const row = page.getByTestId(`console-row-${SEED.monitors.frontDoor}`);
    await expect(row).toContainText('e2e-Front Door');
    // Event counts are links into a pre-filtered events list, as in legacy.
    await expect(
      row.locator(`a[href*="/events?monitor_id=${SEED.monitors.frontDoor}"]`).first(),
    ).toBeVisible();
    // …and the zone count links to the zone editor.
    await expect(row.locator(`a[href="/monitors/${SEED.monitors.frontDoor}/zones"]`)).toBeVisible();
    // Runtime status per row, plus the totals line the legacy footer shows.
    await expect(page.getByTestId(`console-runtime-${SEED.monitors.frontDoor}`)).toContainText('15');
    await expect(page.getByTestId('console-runtime-totals')).toBeVisible();
    // Legacy operator toolbar.
    for (const name of [/^add$/i, /^clone$/i, /^edit$/i, /^delete$/i]) {
      await expect(page.getByRole('button', { name })).toBeVisible();
    }
  });

  test('classic console prints 0.00B for a period without events @route:console', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/', 'classic');
    // Front Door's newest seeded event is 95 minutes old, so its Hour cell
    // counts none. 1.39.59 prints `0 / 0.00B` there, never `null`.
    const row = page.getByTestId(`console-row-${SEED.monitors.frontDoor}`);
    await expect(row).toContainText('e2e-Front Door');
    await expect(row).toContainText('0.00B');
    await expect(row).not.toContainText('null');
  });

  test('classic Restart posts a daemon restart for the selected monitor @flow:monitors.restart @skin:classic @route:console', async ({
    loggedInPage: page,
  }) => {
    // The seeded zm_api supervises no capture daemons, so the daemon list
    // and the restart are both answered here and never reach the backend.
    const zmc = `zmc -m ${SEED.monitors.frontDoor}`;
    await page.route((url) => url.pathname === '/api/v3/daemons', (route) => route.fulfill({
      json: { daemons: [{ id: zmc, name: zmc, state: 'running', restart_count: 0, monitor_id: SEED.monitors.frontDoor }] },
    }));
    const restarts: string[] = [];
    await page.route((url) => /^\/api\/v3\/daemons\/[^/]+\/restart$/.test(url.pathname), (route) => {
      restarts.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
      return route.fulfill({ json: { success: true, message: 'restarted' } });
    });

    await gotoSkin(page, '/', 'classic');
    const row = page.getByTestId(`console-row-${SEED.monitors.frontDoor}`);
    await expect(row).toContainText('e2e-Front Door');

    const restart = page.getByRole('button', { name: 'Restart', exact: true });
    await expect(restart).toBeDisabled();
    await row.getByRole('checkbox').check();
    await expect(restart).toBeEnabled();

    // console.js `restartMonitor` submits at once: no confirm dialog.
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => { dialogs.push(dialog.message()); void dialog.dismiss(); });
    await restart.click();
    await expect.poll(() => restarts).toEqual([`POST /api/v3/daemons/${encodeURIComponent(zmc)}/restart`]);
    expect(dialogs).toEqual([]);
  });

  // Both skins filter by group; e2e-Front holds only the front door. Modern
  // uses a listbox popover, classic the legacy Chosen box (ClassicChosen).
  const pickFrontGroup = {
    modern: async (page: Page) => {
      // The chips live behind the status line's Filters disclosure.
      await page.getByRole('button', { name: /^Filters/ }).click();
      await page.getByRole('button', { name: 'Groups All groups' }).click();
      // The popover is a listbox of checkboxes, one per group.
      await page.getByRole('checkbox', { name: 'e2e-Front', exact: true }).check();
      await page.keyboard.press('Escape');
    },
    classic: async (page: Page) => {
      await page.getByRole('combobox', { name: 'Group', exact: true }).click();
      await page.getByRole('option', { name: 'e2e-Front', exact: true }).click();
    },
  } satisfies Record<Skin, (page: Page) => Promise<void>>;

  for (const skin of SKINS) {
    test(`${skin}: the monitor filter bar narrows the list @flow:console.filter-bar @skin:${skin} @route:console`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/', skin);
      await expect(page.locator(`a[href="/monitors/${SEED.monitors.garage}"]`).first())
        .toBeVisible();

      await pickFrontGroup[skin](page);

      await expect(page.locator(`a[href="/monitors/${SEED.monitors.frontDoor}"]`).first())
        .toBeVisible();
      await expect(page.locator(`a[href="/monitors/${SEED.monitors.garage}"]`)).toHaveCount(0);
    });
  }

  test('modern Filters name regex narrows the wall @flow:console.name-regex @skin:modern @route:console', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/', 'modern');
    const wall = page.getByRole('region', { name: 'Cameras' });
    // The wall has painted from the monitors list before the filter is touched.
    for (const id of SEED.monitors.all) {
      await expect(wall.locator(`a[href="/monitors/${id}"]`).first()).toBeVisible();
    }

    await page.getByRole('button', { name: /^Filters/ }).click();
    // Legacy's Name term: a regular expression, anchored here, so
    // "e2e-Front Door" and the rest drop and only the driveway stays.
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('^e2e-Drive');

    await expect(wall.locator(`a[href="/monitors/${SEED.monitors.driveway}"]`).first()).toBeVisible();
    for (const id of SEED.monitors.all.filter((m) => m !== SEED.monitors.driveway)) {
      await expect(wall.locator(`a[href="/monitors/${id}"]`)).toHaveCount(0);
    }
  });
  // Legacy's SORT on the modern Monitors page: the move buttons (the
  // keyboard and touch path beside the drag) save each moved monitor's
  // sequence. It swaps the last two seeded monitors, so the first rows other
  // checks read stay put, and puts both sequences back however it ends.
  test('modern sort mode saves the new monitor order @flow:monitors.sort-order @skin:modern @route:monitors.list', async ({
    loggedInPage: page,
  }) => {
    const [upper, lower] = [SEED.monitors.garage, SEED.monitors.ptzDome];
    const lowerName = SEED.monitors.names[lower];
    const firstList = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v3/monitors');
    await gotoSkin(page, '/monitors', 'modern');
    await firstList;

    const sequenceOf = async (id: number) =>
      ((await apiFetch(page, `/api/v3/monitors/${id}`)).body as { sequence: number | null }).sequence;
    const before = { [upper]: await sequenceOf(upper), [lower]: await sequenceOf(lower) };
    const patches: Array<{ path: string; body: unknown }> = [];
    const monitorRow = (url: URL) => /^\/api\/v3\/monitors\/\d+$/.test(url.pathname);
    await page.route(monitorRow, (route) => {
      const req = route.request();
      if (req.method() !== 'PATCH') return route.fallback();
      patches.push({ path: new URL(req.url()).pathname, body: req.postDataJSON() });
      return route.continue();
    });

    try {
      const table = page.getByRole('table');
      await expect(table.locator(`tbody tr[data-monitor-id="${lower}"]`)).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Sort', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Sort', exact: true })).toHaveAttribute('aria-pressed', 'true');

      const ids = async () =>
        (await table.locator('tbody tr[data-monitor-id]').evaluateAll((rows) => rows.map((r) => Number(r.getAttribute('data-monitor-id')))))
          .filter((id) => id === upper || id === lower);
      await expect.poll(ids).toEqual([upper, lower]);

      const saved = page.waitForResponse((r) =>
        r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/v3/monitors/${lower}`);
      await table.getByRole('button', { name: `Move ${lowerName} up`, exact: true }).click();
      expect((await saved).status()).toBe(200);
      await expect.poll(() => patches.map((p) => p.path).sort()).toEqual(
        [`/api/v3/monitors/${upper}`, `/api/v3/monitors/${lower}`].sort());
      // Each takes the sequence the other held.
      expect(patches.find((p) => p.path.endsWith(`/${lower}`))?.body).toEqual({ sequence: before[upper] });
      expect(patches.find((p) => p.path.endsWith(`/${upper}`))?.body).toEqual({ sequence: before[lower] });

      // The box kept it: a reload reads the new order back.
      await page.reload();
      await expect(table.locator(`tbody tr[data-monitor-id="${lower}"]`)).toBeVisible({ timeout: 15_000 });
      await expect.poll(async () => [await sequenceOf(lower), await sequenceOf(upper)]).toEqual([before[upper], before[lower]]);
    } finally {
      await page.unroute(monitorRow);
      for (const id of [upper, lower]) {
        await apiFetch(page, `/api/v3/monitors/${id}`, { method: 'PATCH', body: { sequence: before[id] } });
      }
    }
  });
});

/**
 * The monitors table: classic `/monitors` renders the console table, modern
 * its Monitors page. Writes the flows would make (a daemon restart, a new
 * monitor) are answered in the browser or cancelled.
 */
test.describe('Monitors table', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  const row = (page: Page, skin: Skin, id: number) =>
    skin === 'classic' ? page.getByTestId(`console-row-${id}`) : page.locator(`tbody tr[data-monitor-id="${id}"]`);

  for (const skin of SKINS) {
    // Console C7 (#102, #130): each group segment opens Montage Review on that group.
    test(`${skin}: a group link opens Montage Review on that group's monitors @flow:monitors.group-link-to-review @skin:${skin} @route:monitors.list`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/monitors', skin);
      const front = row(page, skin, SEED.monitors.frontDoor);
      await front.getByRole('link', { name: 'e2e-Front', exact: true }).first().click();

      await expectPath(page, '/montagereview', { group: String(SEED.groups.front) });
      const visible = (name: string) => page.getByText(name, { exact: true }).filter({ visible: true });
      await expect(visible(SEED.monitors.names[SEED.monitors.frontDoor]).first()).toBeVisible({ timeout: 15_000 });
      for (const id of SEED.monitors.all.filter((m) => m !== SEED.monitors.frontDoor)) {
        await expect(visible(SEED.monitors.names[id])).toHaveCount(0);
      }
    });

    // Console C2 and C5 (#130): a name links to watch only when the monitor
    // streams. The list is answered with the dome's capture switched off.
    test(`${skin}: a monitor's name opens watch, and a monitor that does not capture has no link @flow:monitors.open-watch @skin:${skin} @route:monitors.list`, async ({
      loggedInPage: page,
    }) => {
      const dome = SEED.monitors.ptzDome;
      await page.route((url) => url.pathname === '/api/v3/monitors', async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as { items?: Array<{ id: number; capturing: string }> };
        for (const m of body.items ?? []) if (m.id === dome) m.capturing = 'None';
        await route.fulfill({ response, json: body });
      });
      await gotoSkin(page, '/monitors', skin);

      const domeRow = row(page, skin, dome);
      await expect(domeRow.getByText(SEED.monitors.names[dome], { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(domeRow.locator(`a[href="/monitors/${dome}"]`)).toHaveCount(0);

      const name = SEED.monitors.names[SEED.monitors.frontDoor];
      await row(page, skin, SEED.monitors.frontDoor).getByRole('link', { name, exact: true }).click();
      await expectPath(page, `/monitors/${SEED.monitors.frontDoor}`);
    });

    // Console T6: several ticked rows open the multi-monitor page. The
    // PATCHes are answered here, one of them refused, so the seed stays as is.
    test(`${skin}: Edit with two monitors ticked sets both, and names the one that failed @flow:monitors.bulk-edit @skin:${skin} @route:monitors.edit`, async ({
      loggedInPage: page,
    }) => {
      const { frontDoor, driveway, names } = SEED.monitors;
      const patched: Array<{ path: string; body: unknown }> = [];
      await page.route((url) => /^\/api\/v3\/monitors\/\d+$/.test(url.pathname), async (route) => {
        const request = route.request();
        if (request.method() !== 'PATCH') return route.fallback();
        const path = new URL(request.url()).pathname;
        patched.push({ path, body: request.postDataJSON() });
        if (path.endsWith(`/${driveway}`)) await route.fulfill({ status: 422, json: { message: 'refused by the test' } });
        else await route.fulfill({ json: { id: frontDoor } });
      });
      await gotoSkin(page, '/monitors', skin);
      for (const id of [frontDoor, driveway]) await row(page, skin, id).getByRole('checkbox').check();
      const verbs = skin === 'modern' ? page.getByRole('toolbar', { name: 'Selected monitors' }) : page;
      await verbs.getByRole('button', { name: 'Edit', exact: true }).click();
      await expectPath(page, '/monitors/edit', { ids: `${frontDoor},${driveway}` });

      await page.getByRole('combobox', { name: 'Importance' }).selectOption('Not');
      await page.getByRole('button', { name: 'Save', exact: true }).click();

      const alert = page.getByRole('alert').filter({ hasText: 'These monitors were not updated' });
      await expect(alert).toContainText(names[driveway]);
      await expect(alert).not.toContainText(names[frontDoor]);
      expect(patched).toEqual([frontDoor, driveway].map((id) => ({ path: `/api/v3/monitors/${id}`, body: { importance: 'Not' } })));
    });
  }

  // Console T2: Scan Network is legacy's add_monitors page. The scan is
  // answered here, so no packet leaves the stack; nothing is saved.
  test('classic Scan Network lists the cameras found and Add opens the editor filled in @flow:monitors.scan-network @skin:classic @route:monitors.list', async ({
    loggedInPage: page,
  }) => {
    const xaddr = 'http://192.0.2.77/onvif/device_service';
    await page.route((url) => url.pathname === '/api/v3/discovery/probe', (route) => route.fulfill({
      json: [{ endpoint_reference: 'urn:e2e', xaddrs: [xaddr], types: [], name: 'zz-r4-Porch', hardware: null, location: null, monitor_id: null }],
    }));
    await page.route((url) => url.pathname === '/api/v3/discovery/inspect', (route) => route.fulfill({
      json: {
        device_service: xaddr, manufacturer: 'Acme', model: 'A1',
        profiles: [{ token: 'main', name: 'main', encoding: 'H264', width: 1280, height: 720, stream_uri: 'rtsp://192.0.2.77:554/main' }],
      },
    }));
    await gotoSkin(page, '/monitors', 'classic');
    await page.getByRole('button', { name: 'Scan Network' }).click();

    const table = page.getByRole('table', { name: 'Add Monitors' });
    await expect(table.getByRole('cell', { name: 'rtsp://192.0.2.77:554/main' })).toBeVisible();
    await table.getByRole('button', { name: 'Add zz-r4-Porch' }).click();
    const editor = page.getByTestId('monitor-editor');
    await expect(editor.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('zz-r4-Porch');
  });

  // Console T4 and monitor row 144 in classic (#79, #102): Clone needs
  // exactly one ticked row and opens the editor filled from it; nothing is
  // created until Save.
  test('classic Clone needs one ticked row and opens the editor without creating a monitor @flow:monitors.clone @skin:classic @route:monitors.list', async ({
    loggedInPage: page,
  }) => {
    const posts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/api\/v3\/monitors\/?$/.test(new URL(r.url()).pathname)) posts.push(r.url());
    });
    const name = SEED.monitors.names[SEED.monitors.frontDoor];
    await gotoSkin(page, '/monitors', 'classic');

    const clone = page.getByRole('button', { name: 'Clone', exact: true });
    await expect(clone).toBeDisabled();
    await row(page, 'classic', SEED.monitors.frontDoor).getByRole('checkbox').check();
    await row(page, 'classic', SEED.monitors.driveway).getByRole('checkbox').check();
    await expect(clone).toBeDisabled();
    await row(page, 'classic', SEED.monitors.driveway).getByRole('checkbox').uncheck();
    await expect(clone).toBeEnabled();
    await clone.click();

    const editor = page.getByTestId('monitor-editor');
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await expect(editor.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(`Clone of ${name}`);
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(editor).toBeHidden();
    expect(posts).toEqual([]);
  });

  // Console T20 in modern (#112): Restart asks first, then restarts the
  // checked monitors' capture daemons. Classic posts at once (see Console).
  test('modern Restart asks first, then posts a daemon restart for the checked monitor @flow:monitors.restart @skin:modern @route:monitors.list', async ({
    loggedInPage: page,
  }) => {
    const zmc = `zmc -m ${SEED.monitors.frontDoor}`;
    await page.route((url) => url.pathname === '/api/v3/daemons', (route) => route.fulfill({
      json: { daemons: [{ id: zmc, name: zmc, state: 'running', restart_count: 0, monitor_id: SEED.monitors.frontDoor }] },
    }));
    const restarts: string[] = [];
    await page.route((url) => /^\/api\/v3\/daemons\/[^/]+\/restart$/.test(url.pathname), (route) => {
      restarts.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
      return route.fulfill({ json: { success: true, message: 'restarted' } });
    });
    const name = SEED.monitors.names[SEED.monitors.frontDoor];
    await gotoSkin(page, '/monitors', 'modern');
    await page.getByRole('checkbox', { name: `Select ${name}`, exact: true }).check();
    const restart = page.getByRole('toolbar', { name: 'Selected monitors' }).getByRole('button', { name: 'Restart', exact: true });

    const dialogs: string[] = [];
    let answer = false;
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void (answer ? dialog.accept() : dialog.dismiss());
    });
    await restart.click();
    await expect.poll(() => dialogs).toEqual([`Restart capture on ${name}?`]);
    await expectNoRequest(page, (r) => /\/restart$/.test(new URL(r.url()).pathname), 1_000, 'restart after a dismissed confirm');

    answer = true;
    await restart.click();
    await expect.poll(() => restarts).toEqual([`POST /api/v3/daemons/${encodeURIComponent(zmc)}/restart`]);
  });

  // Options G1 and console T3 in modern (#130): a user who can view monitors
  // but not edit them gets no Add, Clone, Delete or Sort, and can still open one.
  test('modern view-only user gets no edit controls on the Monitors page and can still open a monitor @flow:monitors.view-only @skin:modern @route:monitors.list', async ({
    viewerPage: page,
  }) => {
    await gotoSkin(page, '/monitors', 'modern');
    const name = SEED.monitors.names[SEED.monitors.frontDoor];
    const link = page.locator(`tbody tr[data-monitor-id="${SEED.monitors.frontDoor}"]`).getByRole('link', { name, exact: true });
    await expect(link).toBeVisible({ timeout: 20_000 });
    for (const verb of [/^Clone /, /^Delete /]) {
      await expect(page.getByRole('button', { name: verb })).toHaveCount(0);
    }
    await expect(page.getByRole('button', { name: /add monitor/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sort', exact: true })).toHaveCount(0);
    await link.click();
    await expectPath(page, `/monitors/${SEED.monitors.frontDoor}`);
  });
});
