import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly, apiFetch, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';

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

  test('classic Restart posts a daemon restart for the selected monitor @route:console', async ({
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
    test(`${skin}: the monitor filter bar narrows the list @route:console`, async ({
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

  test('modern Filters name regex narrows the wall @route:console', async ({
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
  test('modern sort mode saves the new monitor order @route:monitors.list', async ({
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
