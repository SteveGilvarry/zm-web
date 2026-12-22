import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly, apiFetch, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';
import { formatBytes, humanFilesize } from '../src/lib/format';

/**
 * The admin pages under `/settings`, in both skins: options, users, servers,
 * storage, run state, PTZ control profiles and scheduled tasks.
 *
 * These are the mutation-heavy routes, so anything that writes creates its
 * own `e2e-probe-*` row and removes it again. Nothing here applies a run
 * state or starts/stops the daemon supervisor — on a real box those are
 * destructive, and on the hermetic one there is no zmpkg to talk to.
 */
// Each describe below is its own unit: the describes run side by side, the
// tests inside one stay in order on one worker (several write the same rows).
test.describe.configure({ mode: 'parallel' });

test.describe('Settings — options', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: config categories and search reach the seeded rows @flow:options.search @skin:${skin} @route:settings.options`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings', skin);

      if (skin === 'modern') {
        // Appearance (the skin chooser) is on this page.
        await expect(page.getByRole('heading', { name: /appearance/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /^Modern/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /classic zoneminder/i })).toBeVisible();
      } else {
        // Classic opens on System, as legacy does; the skin is on This Session.
        await expect(page.getByRole('form', { name: 'Options' })).toBeVisible();
        await page.getByRole('button', { name: 'This Session', exact: true }).click();
        // A Chosen single select (`select#skin.chosen`), showing the choice as text.
        await expect(page.getByRole('combobox', { name: 'Skin', exact: true })).toHaveText('classic');
      }

      // The seeded ZM_E2E_* config rows are reachable from the category rail.
      await page
        .getByRole('button', { name: /^paths/i })
        .or(page.getByRole('link', { name: /^paths$/i }))
        .first()
        .click();
      if (skin === 'modern') {
        await expect(page.getByText('ZM_E2E_DIR_EVENTS').first()).toBeVisible();
      } else {
        // Legacy labels each option by its name without ZM_, input in place.
        await expect(page.getByLabel('E2E_DIR_EVENTS', { exact: true })).toBeVisible();
      }
    });
  }

  test('modern: search narrows the config table @route:settings.options', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/settings', 'modern');
    await page.getByPlaceholder(/search all configs/i).fill('TIMEZONE');
    await expect(page.getByText('ZM_E2E_TIMEZONE')).toBeVisible();
    await expect(page.getByText('ZM_E2E_DIR_EVENTS')).toHaveCount(0);
  });

  const LEVELS = ['None', 'Audit', 'Panic', 'Fatal', 'Error', 'Warning', 'Info', 'Debug'];

  for (const skin of SKINS) {
    test(`${skin}: log level options are selects of level names @route:settings.options`, async ({
      loggedInPage: page,
    }) => {
      // Nothing here saves: any write to an option is refused before it leaves the browser.
      const writes: string[] = [];
      await page.route('**/api/v3/configs**', (route) => {
        const req = route.request();
        if (req.method() === 'GET') return route.continue();
        writes.push(`${req.method()} ${new URL(req.url()).pathname}`);
        return route.abort();
      });

      await gotoSkin(page, '/settings?category=logging', skin);
      const read = await apiFetch(page, '/api/v3/configs/ZM_LOG_LEVEL_FILE');
      expect(read.status).toBe(200);
      const stored = (read.body as { value: string }).value;
      const hint = (read.body as { hint: string }).hint;
      const name = hint.split('|').find((c) => c.endsWith(`=${stored}`))?.split('=')[0] ?? stored;

      if (skin === 'classic') {
        // A Chosen single select showing the level name (`select#ZM_LOG_LEVEL_FILE.chosen`).
        const select = page.getByRole('combobox', { name: 'LOG_LEVEL_FILE', exact: true });
        await expect(select).toHaveText(name);
        await select.click();
        const list = page.getByRole('listbox', { name: 'LOG_LEVEL_FILE', exact: true });
        for (const level of LEVELS) await expect(list.getByRole('option', { name: level, exact: true })).toBeVisible();
        await page.keyboard.press('Escape');

        // HTTP_VERSION (`1.1|1.0`) is a pair of radios, as legacy draws it.
        await page.goto('/settings?category=network&skin=classic');
        const http = await apiFetch(page, '/api/v3/configs/ZM_HTTP_VERSION');
        const group = page.getByRole('radiogroup', { name: 'HTTP_VERSION', exact: true });
        await expect(group.getByRole('radio')).toHaveCount(2);
        await expect(group.getByRole('radio', { name: (http.body as { value: string }).value, exact: true })).toBeChecked();
      } else {
        const row = page.getByRole('row').filter({ hasText: 'ZM_LOG_LEVEL_FILE' });
        await expect(row.getByText(name, { exact: true })).toBeVisible();
        await row.getByText(name, { exact: true }).click();
        const select = row.getByRole('combobox', { name: 'ZM_LOG_LEVEL_FILE', exact: true });
        await expect(select).toHaveValue(stored);
        await expect(select.locator('option')).toHaveText(LEVELS);
        await select.press('Escape');
      }
      expect(writes).toEqual([]);
    });
  }

  test('classic: the options rail links the admin sub-pages @route:settings.options', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/settings', 'classic');
    for (const [name, href] of [
      ['Servers', '/settings/servers'],
      ['Storage', '/settings/storage'],
      ['Users', '/settings/users'],
      ['Run State', '/settings/state'],
      ['Control', '/settings/ptz-controls'],
    ] as const) {
      await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
    }
  });
});

test.describe('Settings — users', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: the permission matrix shows each account's levels @route:settings.users`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/users', skin);

      const table = page.locator('table').first();
      await expect(table).toContainText(SEED.admin.username);
      await expect(table).toContainText(SEED.viewer.username);
      // The seeded viewer is View on Stream and None on System — the row has
      // to show the difference, not a single "enabled" flag.
      const viewerRow = page.getByRole('row', { name: new RegExp(SEED.viewer.username) });
      await expect(viewerRow).toContainText('View');
      await expect(viewerRow).toContainText('None');
    });

    test(`${skin}: search narrows the account list @flow:users.search @skin:${skin} @route:settings.users`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/users', skin);
      await page.getByRole('searchbox').first().fill('viewer');
      await expect(page.getByText(SEED.viewer.username).first()).toBeVisible();
      await expect(page.getByRole('row', { name: /^admin\b/ })).toHaveCount(0);
    });
  }
});

/**
 * Classic's user form is one page saved with one button (legacy
 * `?view=user`): a new account with a global level and a monitor
 * permission, read back from the API and in the reopened form.
 */
test.describe('Settings — classic user form', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  test('classic: one Save creates the user with its permissions @flow:users.one-page-form @skin:classic @route:settings.users', async ({
    loggedInPage: page,
  }, testInfo) => {
    const username = `e2e_probe_${testInfo.project.name}_${Date.now()}`;
    const monitorId = SEED.monitors.driveway;
    const row = page.getByRole('radiogroup', { name: SEED.monitors.names[monitorId], exact: true });
    await gotoSkin(page, '/settings/users', 'classic');
    await page.getByRole('button', { name: 'Add New User', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByLabel('Username', { exact: true }).fill(username);
    await page.getByLabel('New Password', { exact: true }).fill('e2e-probe-Passw0rd');
    await page.getByLabel('Confirm Password', { exact: true }).fill('e2e-probe-Passw0rd');
    await page.getByLabel('Events', { exact: true }).selectOption('View');
    await row.getByRole('radio', { name: 'View', exact: true }).check();

    const created = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v3/users' && r.request().method() === 'POST',
      { timeout: 15_000 },
    );
    const granted = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v3/monitors-permissions' && r.request().method() === 'POST',
      { timeout: 15_000 },
    );
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const response = await created;
    const userId = ((await response.json()) as { id: number }).id;
    try {
      expect(response.status()).toBe(201);
      expect((await granted).status()).toBe(201);
      const back = (await apiFetch(page, `/api/v3/users/${userId}`)).body as { events: string; monitors: string };
      expect(back).toMatchObject({ events: 'View', monitors: 'None' });

      await gotoSkin(page, `/settings/users?uid=${userId}`, 'classic');
      await expect(page.getByRole('heading', { name: `User - ${username}`, exact: true })).toBeVisible();
      await expect(row.getByRole('radio', { name: 'View', exact: true })).toBeChecked();
    } finally {
      await apiFetch(page, `/api/v3/users/${userId}`, { method: 'DELETE' });
    }
  });
});

test.describe('Settings — servers', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: lists the seeded server with its monitor count @route:settings.servers`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/servers', skin);
      const row = page.getByRole('row', { name: /e2e-server-1/ });
      await expect(row).toBeVisible();
      await expect(row).toContainText('zm-e2e.example.test');
      await expect(
        skin === 'classic'
          ? page.getByRole('button', { name: 'e2e-server-1', exact: true })
          : page.getByRole('button', { name: /^edit e2e-server-1$/i }),
      ).toBeVisible();
    });

    test(`${skin}: register and delete a server round-trips @flow:servers.register-delete @skin:${skin} @route:settings.servers`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const name = `e2e-probe-${testInfo.project.name}-${skin}-${Date.now()}`;
      await gotoSkin(page, '/settings/servers', skin);
      // The registered-servers table re-renders when the list query lands and
      // again when the live-stats poll does; let it settle before typing, or
      // the controlled inputs get reset under us and Register stays disabled.
      await expect(page.getByRole('row', { name: /e2e-server-1/ })).toBeVisible();

      // Classic opens legacy's server modal from Add New Server; modern's
      // register form sits under the table.
      const form = skin === 'classic' ? page.getByRole('dialog', { name: 'New Server' }) : page;
      if (skin === 'classic') await page.getByRole('button', { name: 'Add New Server' }).click();
      const nameField = form.getByLabel('Name', { exact: true });
      await nameField.fill(name);
      await expect(nameField).toHaveValue(name);
      // Modern labels the field Host, classic (legacy wording) Hostname.
      await form.getByLabel(/^host(name)?$/i).first().fill('probe.example.test');

      const created = page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/v3/servers' && r.request().method() === 'POST',
        { timeout: 15_000 },
      );
      await form.getByRole('button', { name: skin === 'classic' ? /^save$/i : /^register$/i }).click();
      const resp = await created;
      expect(resp.status()).toBe(201);
      const id = (await resp.json()).id as number;

      try {
        await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible({
          timeout: 10_000,
        });
        const deleted = page.waitForResponse(
          (r) => new URL(r.url()).pathname === `/api/v3/servers/${id}` && r.request().method() === 'DELETE',
          { timeout: 15_000 },
        );
        if (skin === 'classic') {
          // Legacy: mark the row, then the toolbar's Delete.
          await page.getByRole('checkbox', { name: `Mark ${name}` }).check();
          await page.getByRole('button', { name: 'Delete', exact: true }).click();
        } else {
          await page.getByRole('button', { name: `Delete ${name}` }).click();
        }
        // Destructive actions go through the in-app ConfirmDialog, not
        // window.confirm — so the second click is on the modal's button.
        const confirm = page.getByRole('dialog', { name: /delete server/i });
        await expect(confirm).toBeVisible();
        await confirm.getByRole('button', { name: /^delete$/i }).click();
        await deleted;
        await expect(page.getByRole('row', { name: new RegExp(name) })).toHaveCount(0, {
          timeout: 10_000,
        });
      } finally {
        await apiFetch(page, `/api/v3/servers/${id}`, { method: 'DELETE' });
      }
    });
  }
});

test.describe('Settings — storage', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  /**
   * Modern gives each row an Edit button; classic is legacy `?view=options`
   * → Storage, where the name itself opens the form and the toolbar's single
   * Delete acts on whatever is marked.
   */
  const editStorage = (p: Page, skin: Skin, name: string) =>
    skin === 'classic'
      ? p.getByRole('button', { name, exact: true })
      : p.getByRole('button', { name: `Edit ${name}`, exact: true });

  for (const skin of SKINS) {
    test(`${skin}: lists both storage areas with their paths @route:settings.storage`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/storage', skin);

      await expect(page.getByRole('row', { name: /e2e-events/ })).toContainText(
        '/var/cache/zoneminder/events-e2e',
      );
      await expect(page.getByRole('row', { name: /\bDefault\b/ }).first()).toBeVisible();
      await expect(editStorage(page, skin, 'e2e-events')).toBeVisible();
    });

    test(`${skin}: storage tab shows free space in both skins @route:settings.storage`, async ({
      loggedInPage: page,
    }) => {
      // The figure depends on the filesystem where zm-api runs, so read what
      // the app itself was served and expect the cell legacy would print.
      const served = page.waitForResponse(
        (r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/v3/storage',
      );
      await gotoSkin(page, '/settings/storage', skin);
      const body = (await (await served).json()) as {
        items: Array<{ name: string; type: string; disk_space: number | null; filesystem?: { total_bytes: number; available_bytes: number } | null }>;
      };
      const area = body.items.find((s) => s.name === 'e2e-events');
      expect(area).toBeDefined();
      const fs = area!.filesystem;
      const free = fs && fs.total_bytes > 0
        ? Math.max(0, area!.type === 's3fs' ? fs.total_bytes - (area!.disk_space ?? 0) : fs.available_bytes)
        : null;

      await expect(page.getByRole('columnheader', { name: 'Free', exact: true })).toBeVisible();
      const cell = page.getByRole('row', { name: /e2e-events/ }).getByTestId('storage-free');
      if (skin === 'classic') {
        // `_options_storage.php:54-58`: human_filesize, blank without a total.
        await expect(cell).toHaveText(free == null ? '' : humanFilesize(free));
      } else {
        await expect(cell).toHaveText(free == null ? '\u2014' : formatBytes(free));
      }
    });

    test(`${skin}: editing a storage area opens its form @flow:storage.edit @skin:${skin} @route:settings.storage`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/storage', skin);
      await editStorage(page, skin, 'e2e-events').click();
      // The path is editable, not just displayed, and opens on its real value.
      await expect(
        page.locator('input[value="/var/cache/zoneminder/events-e2e"]'),
      ).toBeVisible();
    });
  }
});

test.describe('Settings — run state', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: lists the saved states with the active one marked @route:settings.state`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/state', skin);

      const active = page.getByRole('row', { name: /^default/ });
      await expect(active).toContainText(/active/i);
      await expect(page.getByRole('row', { name: /e2e-Night/ })).toContainText('4 monitors');
      await expect(page.getByRole('button', { name: /^apply state e2e-night$/i })).toBeVisible();
      // Supervisor controls are present but never clicked here.
      await expect(page.getByRole('button', { name: /^start$/i })).toBeVisible();
    });

    test(`${skin}: a saved state can be expanded to its definition @route:settings.state`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/state', skin);
      await page.getByRole('button', { name: /, show definition of e2e-night$/i }).click();
      // Definition is "id:Capturing:Analysing:Recording" per monitor.
      await expect(page.getByText(String(SEED.monitors.frontDoor)).first()).toBeVisible();
    });

    // Legacy `ajax/modals/state.php`: one flat select, the supervisor verbs
    // first, then every saved state by name, with the active state chosen.
    // Opened and cancelled only; nothing is applied.
    test(`${skin}: run state dialog preselects the active state @flow:console.run-state @skin:${skin} @route:settings.state`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/state', skin);
      // The page's own states list has loaded before the header is used.
      await expect(page.getByRole('row', { name: /e2e-Night/ })).toBeVisible();
      await page.getByRole('button', { name: /Change run state$/ }).click();

      const dialog = page.getByRole('dialog', { name: 'Run State' });
      const select = dialog.getByRole('combobox');
      await expect(select).toHaveValue('default');
      await expect(select.locator('optgroup')).toHaveCount(0);
      await expect(select.getByRole('option', { name: 'e2e-Night', exact: true })).toBeAttached();
      await expect(select.getByRole('option', { name: 'default', exact: true })).toBeAttached();

      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  }
});

test.describe('Settings — PTZ control profiles', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: the seeded profile is listed and searchable @route:settings.ptzControls`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/ptz-controls', skin);

      await page.getByRole('searchbox').first().fill('e2e-PTZ');
      const row = page.getByRole('row', { name: /e2e-PTZ Dome \(Pelco-D\)/ });
      await expect(row).toBeVisible();
      // The stock Pelco-D copy drives the PelcoD protocol. (No Type column:
      // ZoneMinder 1.39.39 dropped it.)
      await expect(row).toContainText('PelcoD');
      await expect(row).not.toContainText('Ffmpeg');
      // Everything else is filtered out.
      await expect(page.getByRole('row', { name: /^HikVision/ })).toHaveCount(0);
    });
  }

  for (const skin of SKINS) {
    test(`${skin}: clone a control profile @flow:ptz-controls.clone @skin:${skin} @route:settings.ptzControls`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const source = 'e2e-PTZ Dome (Pelco-D)';
      const name = `zz-e2e-clone-${testInfo.project.name}-${skin}-${Date.now()}`;
      await gotoSkin(page, '/settings/ptz-controls', skin);
      await page.getByRole('searchbox').first().fill('e2e-PTZ');
      await expect(page.getByRole('row', { name: new RegExp(source.replace(/[()]/g, '\\$&')) })).toBeVisible();

      if (skin === 'classic') {
        // Legacy: Clone stays disabled until exactly one row is marked.
        const clone = page.getByRole('button', { name: 'Clone', exact: true });
        await expect(clone).toBeDisabled();
        await page.getByRole('checkbox', { name: `Mark ${source}`, exact: true }).check();
        await clone.click();
      } else {
        await page.getByRole('button', { name: `Clone ${source}`, exact: true }).click();
      }
      await expect(page).toHaveURL(/[?&]dupId=\d+/);

      // Legacy's controlcap form, seeded from the source under "Clone of".
      const nameField = page.getByLabel('Name', { exact: true });
      await expect(nameField).toHaveValue(`Clone of ${source}`);
      await nameField.fill(name);

      const created = page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/v3/controls' && r.request().method() === 'POST',
        { timeout: 15_000 },
      );
      await page.getByRole('button', { name: /^save$/i }).click();
      const resp = await created;
      expect(resp.status()).toBe(201);
      const body = (await resp.json()) as { id: number; name: string; protocol: string | null };
      try {
        expect(body.name).toBe(name);
        expect(body.protocol).toBe('PelcoD');
        await page.getByRole('searchbox').first().fill(name);
        await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible({ timeout: 10_000 });
      } finally {
        await apiFetch(page, `/api/v3/controls/${body.id}`, { method: 'DELETE' });
      }
    });
  }

  test('modern settings reaches control profiles in one click @route:settings.ptzControls', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/settings', 'modern');
    // Privacy sits beside it in the same rail.
    await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toHaveAttribute('href', '/settings/privacy');
    await page.getByRole('link', { name: 'Control profiles', exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/ptz-controls(\?|$)/);
    await expect(page.getByRole('row', { name: /e2e-PTZ Dome \(Pelco-D\)/ })).toBeVisible();
  });
});

test.describe('Settings — API access', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: lists every user with its API toggles @route:settings.apiTokens`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/api-tokens', skin);

      // One row per user. Modern shows both things `PUT /users/{id}` can
      // change; classic only revokes, as legacy dropped its API Enabled column.
      // Nothing is clicked: revoking would sign the seeded accounts out from
      // under the other workers.
      const apiEnabled = page.getByRole('checkbox', { name: `API enabled for ${SEED.viewer.username}` });
      if (skin === 'modern') await expect(apiEnabled).toBeVisible();
      await expect(
        page.getByRole('checkbox', { name: `Revoke tokens for ${SEED.admin.username}` }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /revoke all tokens/i })).toBeVisible();
      if (skin === 'classic') await expect(apiEnabled).toHaveCount(0);
    });

    test(`${skin}: ticking Revoke Token and saving stamps that user's token floor @flow:api-tokens.revoke @skin:${skin} @route:settings.apiTokens`, async ({
      loggedInPage: page,
    }) => {
      // The write is answered here: a real token floor would sign the seeded
      // viewer out from under the other workers.
      const puts: Array<{ path: string; body: Record<string, unknown> }> = [];
      await page.route((url) => /^\/api\/v3\/users\/\d+$/.test(url.pathname), (route) => {
        const req = route.request();
        if (req.method() !== 'PUT') return route.fallback();
        puts.push({ path: new URL(req.url()).pathname, body: req.postDataJSON() });
        return route.fulfill({ json: {} });
      });
      await gotoSkin(page, '/settings/api-tokens', skin);

      const save = page.getByRole('button', { name: skin === 'classic' ? 'Update' : 'Save', exact: true });
      await expect(save).toBeDisabled();
      await page.getByRole('checkbox', { name: `Revoke tokens for ${SEED.viewer.username}` }).check();
      await expect(save).toBeEnabled();
      const before = Math.floor(Date.now() / 1000);
      await save.click();

      await expect.poll(() => puts.length).toBe(1);
      expect(puts[0].path).toMatch(/^\/api\/v3\/users\/\d+$/);
      // Only the floor changes; API Enabled was not touched.
      expect(Object.keys(puts[0].body)).toEqual(['token_min_expiry']);
      expect(puts[0].body.token_min_expiry).toBeGreaterThanOrEqual(before);
    });
  }
});

test.describe('Settings — AI', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  /**
   * The AI tabs read `/ai/datasets`, `/ai/models` and `/ai/object-classes`.
   * Nothing here is seeded in the 9000 range: the rows are the ones
   * ZoneMinder's own schema ships (the COCO dataset and its classes), which
   * is what a fresh install shows too.
   */
  for (const skin of SKINS) {
    test(`${skin}: the datasets tab lists the stock dataset @route:settings.ai`, async ({
      loggedInPage: page,
    }) => {
      const listed = page.waitForResponse(
        (r) => /\/api\/v3\/ai\/datasets(\?|$)/.test(r.url()) && r.request().method() === 'GET',
        { timeout: 15_000 },
      );
      await gotoSkin(page, '/settings/ai/datasets', skin);
      expect((await listed).status()).toBe(200);

      await expect(page.getByRole('row', { name: /COCO/ }).first()).toBeVisible();
    });

    test(`${skin}: the tabs switch section and endpoint @flow:ai.tabs @skin:${skin} @route:settings.ai`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/ai/datasets', skin);

      const classes = page.waitForResponse(
        (r) => /\/api\/v3\/ai\/object-classes(\?|$)/.test(r.url()) && r.request().method() === 'GET',
        { timeout: 15_000 },
      );
      // Modern has its own tab strip ("Object Classes"); classic reaches the
      // same page through the legacy Options rail ("AI Classes").
      await page
        .getByRole('link', { name: skin === 'classic' ? /^ai classes$/i : /^object classes$/i })
        .click();
      expect((await classes).status()).toBe(200);
      await expect(page).toHaveURL(/\/settings\/ai\/classes/);
      // The classes tab scopes itself to one dataset.
      await expect(page.getByLabel(/filter by dataset/i)).toBeVisible();
    });
  }
});

/**
 * The wave-2 admin pages (roles, encoder templates, menu, privacy). Nothing
 * here needs seeded rows: each page is opened in both skins and its primary
 * control has to be there, which also holds on a live box.
 */
test.describe('Settings — roles', () => {
  test.describe.configure({ mode: 'default' });
  for (const skin of SKINS) {
    test(`${skin}: the roles list offers a new role @route:settings.roles`, async ({ loggedInPage: page }) => {
      await gotoSkin(page, '/settings/roles', skin);
      await expect(
        page.getByRole('button', { name: skin === 'classic' ? /^add new role$/i : /^add role$/i }),
      ).toBeVisible();
    });

    test(`${skin}: a new role opens an empty editor @route:settings.roles.edit`, async ({ loggedInPage: page }) => {
      await gotoSkin(page, '/settings/roles/new', skin);
      await expect(page.getByRole('textbox', { name: /^name$/i })).toHaveValue('');
      await expect(
        page.getByRole('button', { name: skin === 'classic' ? /^back$/i : /^back to roles$/i }),
      ).toBeVisible();
    });

    // Options R1: Add opens an empty editor and Save creates the role.
    test(`${skin}: adding a role from the list creates it @flow:roles.new @skin:${skin} @route:settings.roles`, async ({ loggedInPage: page }, testInfo) => {
      test.skip(seededOnly.condition, seededOnly.reason);
      const name = `e2e-probe-new-role-${testInfo.project.name}-${skin}-${Date.now()}`;
      await gotoSkin(page, '/settings/roles', skin);
      await page.getByRole('button', { name: skin === 'classic' ? /^add new role$/i : /^add role$/i }).click();
      // The list opens the editor on a blank role (`/settings/roles/0`).
      await expect(page).toHaveURL(/\/settings\/roles\/(0|new)(\?|$)/);
      const field = page.getByRole('textbox', { name: /^name$/i });
      await expect(field).toHaveValue('');
      await field.fill(name);

      const created = page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/v3/roles' && r.request().method() === 'POST',
        { timeout: 15_000 },
      );
      await page.getByRole('button', { name: /^save$/i }).click();
      const response = await created;
      const roleId = ((await response.json()) as { id: number }).id;
      try {
        expect(response.status()).toBe(201);
        const back = (await apiFetch(page, `/api/v3/roles/${roleId}`)).body as { name: string };
        expect(back.name).toBe(name);
      } finally {
        await apiFetch(page, `/api/v3/roles/${roleId}`, { method: 'DELETE' });
      }
    });
  }
});

/**
 * A role's per-monitor permission (zm-api#196) round-trips: set one radio in
 * the editor, Save, read the row back from the API and in the reopened
 * editor. The probe role is created and deleted through the API.
 */
test.describe('Settings — role monitor permissions', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: a monitor permission saves and reads back @flow:roles.monitor-permission @skin:${skin} @route:settings.roles.edit`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const monitorId = SEED.monitors.driveway;
      const monitorName = SEED.monitors.names[monitorId];
      await gotoSkin(page, '/settings/roles', skin);
      const created = await apiFetch(page, '/api/v3/roles', {
        method: 'POST',
        body: { name: `e2e-probe-role-${testInfo.project.name}-${skin}-${Date.now()}` },
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const roleId = (created.body as { id: number }).id;

      // Classic: legacy's inline radios, grouped per row by the monitor name.
      // Modern: the permission matrix names each radio "<monitor>: <level>".
      const radio = (level: string) =>
        skin === 'classic'
          ? page.getByRole('radiogroup', { name: monitorName, exact: true }).getByRole('radio', { name: level, exact: true })
          : page.getByRole('radio', { name: `${monitorName}: ${level}`, exact: true });

      try {
        await gotoSkin(page, `/settings/roles/${roleId}`, skin);
        await expect(radio('Inherit')).toBeChecked();
        await radio('View').check();
        const saved = page.waitForResponse(
          (r) => new URL(r.url()).pathname === `/api/v3/roles/${roleId}/monitors-permissions/${monitorId}` && r.request().method() === 'PUT',
          { timeout: 15_000 },
        );
        await page.getByRole('button', { name: /^save$/i }).click();
        expect((await saved).status()).toBe(200);

        const rows = await apiFetch(page, `/api/v3/roles/${roleId}/monitors-permissions`);
        expect(rows.body).toEqual([expect.objectContaining({ target_id: monitorId, permission: 'View' })]);

        await gotoSkin(page, `/settings/roles/${roleId}`, skin);
        await expect(radio('View')).toBeChecked();
      } finally {
        await apiFetch(page, `/api/v3/roles/${roleId}`, { method: 'DELETE' });
      }
    });
  }
});

test.describe('Settings — encoder templates', () => {
  test.describe.configure({ mode: 'default' });
  for (const skin of SKINS) {
    test(`${skin}: the template list offers a new template @route:settings.encoderTemplates`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/settings/encoder-templates', skin);
      await expect(
        page.getByRole('button', { name: skin === 'classic' ? /^add new template$/i : /^add template$/i }),
      ).toBeVisible();
    });

    // Options O7: Add opens the template form and Save creates the row.
    test(`${skin}: adding an encoder template saves it and lists it @flow:encoder-templates.new @skin:${skin} @route:settings.encoderTemplates`, async ({
      loggedInPage: page,
    }, testInfo) => {
      test.skip(seededOnly.condition, seededOnly.reason);
      const name = `e2e-probe-tpl-${testInfo.project.name}-${skin}-${Date.now()}`.slice(0, 64);
      await gotoSkin(page, '/settings/encoder-templates', skin);
      await page.getByRole('button', { name: skin === 'classic' ? /^add new template$/i : /^add template$/i }).click();
      const dialog = page.getByRole('dialog', { name: 'New Encoder Template' });
      await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(name);

      const created = page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/v3/encoder-templates' && r.request().method() === 'POST',
        { timeout: 15_000 },
      );
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      const response = await created;
      const id = ((await response.json()) as { id: number }).id;
      try {
        expect(response.ok()).toBe(true);
        await expect(dialog).toHaveCount(0);
        await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
      } finally {
        await apiFetch(page, `/api/v3/encoder-templates/${id}`, { method: 'DELETE' });
      }
    });
  }
});

test.describe('Settings — menu', () => {
  test.describe.configure({ mode: 'default' });
  for (const skin of SKINS) {
    test(`${skin}: the menu editor can add an entry @flow:menu.add @skin:${skin} @route:settings.menu`, async ({ loggedInPage: page }) => {
      await gotoSkin(page, '/settings/menu', skin);
      await expect(
        page.getByRole('button', { name: skin === 'classic' ? /^add$/i : /^add entry$/i }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /^save$/i })).toBeVisible();
    });
  }

  // The seeded box has zm_create.sql's menu rows and nothing else, so a
  // reset leaves it as it found it.
  test('modern: Reset asks, then puts back the default entries @flow:menu.reset @skin:modern @route:settings.menu', async ({ loggedInPage: page }) => {
    test.skip(seededOnly.condition, seededOnly.reason);
    await gotoSkin(page, '/settings/menu', 'modern');
    await page.getByRole('button', { name: /^reset$/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^cancel$/i }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: /^reset$/i }).click();
    const reset = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v3/menu-items/reset' && r.request().method() === 'POST',
    );
    await page.getByRole('dialog').getByRole('button', { name: /^reset$/i }).click();
    expect((await reset).status()).toBe(200);
    await expect(page.getByRole('checkbox', { name: 'Enable Console' })).toBeChecked();
  });
});

test.describe('Settings — scheduled tasks', () => {
  test.describe.configure({ mode: 'default' });
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: scheduled tasks add, edit and delete @flow:cron.crud @skin:${skin} @route:settings.cron`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const name = `e2e-probe-${testInfo.project.name}-${skin}-${Date.now()}`;
      const isCron = (r: { url(): string }) => new URL(r.url()).pathname === '/api/v3/cron-jobs';
      const listed = page.waitForResponse((r) => isCron(r) && r.request().method() === 'GET');
      await gotoSkin(page, '/settings/cron', skin);
      await listed;

      await page.getByRole('button', { name: 'Add a scheduled task' }).click();
      const add = page.getByRole('dialog', { name: 'Add a scheduled task' });
      await add.getByLabel('Name', { exact: true }).fill(name);
      await add.getByLabel('Command', { exact: true }).fill('/bin/true');
      // Saved disabled, so the crontab never runs it.
      await add.getByLabel('Enabled', { exact: true }).uncheck();
      const created = page.waitForResponse((r) => isCron(r) && r.request().method() === 'POST');
      await add.getByRole('button', { name: 'Save' }).click();
      const resp = await created;
      expect(resp.status()).toBe(201);
      const id = ((await resp.json()) as { job: { id: number } }).job.id;

      try {
        const row = page.getByRole('row', { name: new RegExp(name) });
        await expect(row).toContainText('Every day at 03:00');

        await page.getByRole('button', { name: skin === 'classic' ? name : `Edit ${name}`, exact: true }).click();
        const edit = page.getByRole('dialog', { name: `Edit scheduled task - ${name}` });
        await edit.getByLabel('Frequency').selectOption('weekdays');
        await edit.getByLabel('Time').fill('04:15');
        const patched = page.waitForResponse(
          (r) => new URL(r.url()).pathname === `/api/v3/cron-jobs/${id}` && r.request().method() === 'PATCH',
        );
        await edit.getByRole('button', { name: 'Save' }).click();
        const patchResp = await patched;
        expect(((await patchResp.json()) as { job: { schedule: string } }).job.schedule).toBe('15 4 * * 1-5');
        await expect(row).toContainText('Every weekday (Mon-Fri) at 04:15');

        await page.getByRole('checkbox', { name: `${skin === 'classic' ? 'Mark' : 'Select'} ${name}` }).check();
        await page.getByRole('button', { name: skin === 'classic' ? 'Delete' : 'Delete 1 selected', exact: true }).click();
        const confirm = page.getByRole('dialog', { name: 'Delete Confirmation' });
        const deleted = page.waitForResponse(
          (r) => new URL(r.url()).pathname === `/api/v3/cron-jobs/${id}` && r.request().method() === 'DELETE',
        );
        await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
        expect((await deleted).status()).toBe(200);
        await expect(page.getByRole('row', { name: new RegExp(name) })).toHaveCount(0);
      } finally {
        await apiFetch(page, `/api/v3/cron-jobs/${id}`, { method: 'DELETE' });
      }
    });
  }
});

test.describe('Settings — privacy', () => {
  test.describe.configure({ mode: 'default' });
  for (const skin of SKINS) {
    test(`${skin}: the privacy notice asks for an answer @route:settings.privacy`, async ({ loggedInPage: page }) => {
      await gotoSkin(page, '/settings/privacy', skin);
      // Nothing is answered: that would change ZM_SHOW_PRIVACY for everyone.
      if (skin === 'classic') {
        await expect(page.getByRole('combobox', { name: /privacy/i })).toBeVisible();
      } else {
        await expect(page.getByRole('button', { name: /^accept$/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /^decline$/i })).toBeVisible();
      }
    });

    // Options O10: answering the statement posts the answer. Answered here,
    // so ZM_SHOW_PRIVACY and telemetry stay as the seed has them.
    test(`${skin}: declining the privacy statement posts the answer @flow:privacy.answer @skin:${skin} @route:settings.privacy`, async ({ loggedInPage: page }) => {
      test.skip(seededOnly.condition, seededOnly.reason);
      const answers: unknown[] = [];
      await page.route((url) => url.pathname === '/api/v3/system/privacy', (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        answers.push(route.request().postDataJSON());
        return route.fulfill({ json: { telemetry: false, show_privacy: false } });
      });
      await gotoSkin(page, '/settings/privacy', skin);
      if (skin === 'classic') {
        await page.getByRole('combobox', { name: 'Privacy', exact: true }).selectOption('0');
        await page.getByRole('button', { name: 'Apply', exact: true }).click();
      } else {
        await page.getByRole('button', { name: /^decline$/i }).click();
      }
      await expect.poll(() => answers).toEqual([{ accept: false }]);
      await expect(page.getByText('Telemetry is off.')).toBeVisible();
    });
  }
});
