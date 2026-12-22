import {
  test,
  expect,
  gotoSkin,
  SKINS,
  seededOnly,
  scratchMonitor,
  apiFetch,
} from './fixtures';
import { SEED } from './seed/seed-data';
import { expectPath } from './helpers/url';

/**
 * The monitor editor, reached from the Watch page in both skins. It PATCHes
 * only the fields that changed, so the assertion that matters is the request
 * body, not just that something was saved.
 *
 * `notes` is the field under test: free-form metadata no other spec reads.
 * The monitor is picked per browser project so two projects never edit the
 * same row, and the original value is restored through the API.
 */
test.describe('Monitor editor', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: editing notes PATCHes just that field and persists @flow:monitor-editor.save-field @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const id = scratchMonitor(testInfo.project.name);
      const before = await apiFetch(page, `/api/v3/monitors/${id}`);
      const originalNotes = (before.body as { notes: string | null }).notes ?? '';
      const notes = `e2e-probe ${testInfo.project.name} ${skin} ${Date.now()}`;

      await gotoSkin(page, `/monitors/${id}`, skin);

      try {
        await page
          .getByRole('button', { name: /edit configuration|^edit monitor$|^edit$/i })
          .first()
          .click();

        // Scope everything to the editor overlay: the watch page underneath
        // has its own Save (PTZ presets), which is what `.first()` used to
        // find in WebKit.
        const editor = page.getByTestId('monitor-editor');
        await expect(editor).toBeVisible({ timeout: 15_000 });

        const notesField = editor.getByRole('textbox', { name: /notes/i }).first();
        await expect(notesField).toBeVisible();
        await notesField.fill(notes);

        const saved = page.waitForResponse(
          (r) => new URL(r.url()).pathname === `/api/v3/monitors/${id}` && r.request().method() === 'PATCH',
          { timeout: 30_000 },
        );
        await editor.getByRole('button', { name: /^save( \d+)?$/i }).first().click();
        const resp = await saved;

        expect(resp.status()).toBe(200);
        // Only the dirty field goes over the wire — a full-row PUT here would
        // stamp defaults over everything the editor does not render.
        expect(resp.request().postDataJSON()).toEqual({ notes });

        const after = await apiFetch(page, `/api/v3/monitors/${id}`);
        expect((after.body as { notes: string }).notes).toBe(notes);
      } finally {
        await apiFetch(page, `/api/v3/monitors/${id}`, {
          method: 'PATCH',
          body: { notes: originalNotes },
        });
      }
    });
  }

  // ONVIF tab, legacy `monitor.php:727`: the checkbox (classic) or switch
  // (modern) round-trips `onvif_event_tags` and nothing else.
  for (const skin of SKINS) {
    test(`${skin}: editor saves Tag Events From ONVIF @flow:monitor-editor.onvif-tags @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const id = scratchMonitor(testInfo.project.name);
      const before = await apiFetch(page, `/api/v3/monitors/${id}`);
      const original = Number((before.body as { onvif_event_tags?: number | null }).onvif_event_tags ?? 0);
      const want = original === 1 ? 0 : 1;

      await gotoSkin(page, `/monitors/${id}`, skin);
      try {
        await page
          .getByRole('button', { name: /edit configuration|^edit monitor$|^edit$/i })
          .first()
          .click();
        const editor = page.getByTestId('monitor-editor');
        await expect(editor).toBeVisible({ timeout: 15_000 });
        await editor
          .getByRole('navigation', { name: /monitor tabs|edit sections/i })
          .getByRole('button', { name: /^onvif\b/i })
          .click();
        if (skin === 'classic') {
          await editor.getByRole('checkbox', { name: 'Tag Events From ONVIF' }).click();
        } else {
          await editor
            .getByText('Tag events from ONVIF', { exact: true })
            .locator('xpath=ancestor::div[1]')
            .getByRole('switch')
            .click();
        }

        const saved = page.waitForResponse(
          (r) => new URL(r.url()).pathname === `/api/v3/monitors/${id}` && r.request().method() === 'PATCH',
          { timeout: 30_000 },
        );
        await editor.getByRole('button', { name: /^save( \d+)?$/i }).first().click();
        const resp = await saved;
        expect(resp.status()).toBe(200);
        expect(resp.request().postDataJSON()).toEqual({ onvif_event_tags: want });

        const after = await apiFetch(page, `/api/v3/monitors/${id}`);
        expect(Number((after.body as { onvif_event_tags: number }).onvif_event_tags)).toBe(want);
      } finally {
        await apiFetch(page, `/api/v3/monitors/${id}`, {
          method: 'PATCH',
          body: { onvif_event_tags: original },
        });
      }
    });
  }

  // Legacy `#eventsBtn` (`monitor.php:490`): the calendar button in the
  // editor header opens this monitor's events. Read-only: nothing is saved.
  test('classic editor links to the monitor\'s events @flow:monitor-editor.events-link @skin:classic @route:monitors.watch', async ({
    loggedInPage: page,
  }) => {
    const id = SEED.monitors.frontDoor;
    await gotoSkin(page, `/monitors/${id}`, 'classic');
    await page
      .getByRole('button', { name: /edit configuration|^edit monitor$|^edit$/i })
      .first()
      .click();
    const editor = page.getByTestId('monitor-editor');
    await expect(editor).toBeVisible({ timeout: 15_000 });

    const link = editor.getByRole('link', { name: 'Events', exact: true });
    await expect(link).toHaveAttribute('href', `/events?monitor_id=${id}`);
    // Legacy gives it a slot of its own: clear of the title on one side and
    // of the ONVIF and Presets buttons on the other.
    const box = async (l: ReturnType<typeof editor.locator>) => (await l.boundingBox())!;
    const [title, events, onvif] = await Promise.all([
      box(editor.getByRole('heading', { level: 1 })),
      box(link),
      box(editor.getByTestId('classic-header').getByRole('button', { name: 'ONVIF', exact: true })),
    ]);
    expect(events.x - (title.x + title.width)).toBeGreaterThan(100);
    expect(onvif.x - (events.x + events.width)).toBeGreaterThan(100);
    // The events list for one monitor id asks GET /api/v3/events for that monitor.
    const listed = page.waitForRequest((r) => {
      const url = new URL(r.url());
      return url.pathname === '/api/v3/events' && url.searchParams.get('monitor_id') === String(id);
    }, { timeout: 30_000 });
    await link.click();
    await expectPath(page, '/events', { monitor_id: String(id) });
    await listed;
  });

  // monitor.js `Analysing_onChange`: Motion Detection None hides the analysis
  // rows. Only the draft changes; Cancel leaves the monitor as it was.
  test('classic editor hides analysis fields when Motion Detection is None @flow:monitor-editor.analysis-fields @skin:classic @route:monitors.watch', async ({
    loggedInPage: page,
  }) => {
    const patches: string[] = [];
    page.on('request', (r) => {
      // The monitor row itself, not a sub-resource.
      if (r.method() === 'PATCH' && /^\/api\/v3\/monitors\/\d+$/.test(new URL(r.url()).pathname)) patches.push(r.url());
    });
    await gotoSkin(page, `/monitors/${SEED.monitors.frontDoor}`, 'classic');
    await page
      .getByRole('button', { name: /edit configuration|^edit monitor$|^edit$/i })
      .first()
      .click();
    const editor = page.getByTestId('monitor-editor');
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await editor.getByRole('navigation', { name: 'Monitor tabs' }).getByRole('button', { name: 'Analysis', exact: true }).click();

    const motion = editor.getByRole('combobox', { name: 'Motion Detection', exact: true });
    const analysisImage = editor.getByRole('combobox', { name: 'Analysis Image', exact: true });
    const analysisFps = editor.getByRole('spinbutton', { name: 'Analysis FPS', exact: true });
    await expect(motion).toHaveValue('Always');
    await expect(analysisImage).toBeVisible();
    await expect(analysisFps).toBeVisible();

    await motion.selectOption('None');
    await expect(analysisImage).toHaveCount(0);
    await expect(analysisFps).toHaveCount(0);
    await expect(editor.getByRole('combobox', { name: 'Reference Image Blend %ge', exact: true })).toHaveCount(0);

    await motion.selectOption('Always');
    await expect(analysisImage).toBeVisible();
    await editor.getByRole('button', { name: 'Cancel' }).click();
    expect(patches).toEqual([]);
  });

  // Legacy Clone (`?view=monitor&dupId=N`) opens the editor filled from the
  // source and creates nothing until Save. A one-click POST here would start
  // a second capture against the same camera.
  test('modern: Clone opens the editor and creates no monitor @flow:monitors.clone @skin:modern @route:monitors.list', async ({
    loggedInPage: page,
  }) => {
    const posts: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/api\/v3\/monitors\/?$/.test(new URL(r.url()).pathname)) posts.push(r.url());
    });
    const name = SEED.monitors.names[SEED.monitors.frontDoor];

    await gotoSkin(page, '/monitors', 'modern');
    await page.getByRole('button', { name: `Clone ${name}`, exact: true }).first().click();

    const editor = page.getByTestId('monitor-editor');
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await expect(editor.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(`Clone of ${name}`);
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(editor).toBeHidden();
    expect(posts).toEqual([]);
  });

  for (const skin of SKINS) {
    // Legacy `cloneZones`: the new monitor's default zone becomes a copy of
    // the source's. The writes are answered here, so no monitor is added to
    // the lists the other specs count; the source's zone is the real one.
    test(`${skin}: Clone copies the zones over the new monitor's default one @flow:monitors.clone-zones @skin:${skin} @route:monitors.list`, async ({
      loggedInPage: page,
    }) => {
      const source = SEED.monitors.garage;
      const name = SEED.monitors.names[source];
      const newId = 99_001;
      const writes: Array<{ call: string; body: unknown }> = [];
      const zonesOf = await apiFetch(page, `/api/v3/monitors/${source}/zones`);
      const [zone] = (zonesOf.body as { items: Array<{ name: string; coords: string }> }).items;
      await page.route(
        (url) => url.pathname === '/api/v3/monitors' || url.pathname === `/api/v3/monitors/${newId}/zones` || /^\/api\/v3\/zones\/\d+$/.test(url.pathname),
        async (route) => {
          const request = route.request();
          const path = new URL(request.url()).pathname;
          if (request.method() === 'GET') {
            if (path !== `/api/v3/monitors/${newId}/zones`) return route.fallback();
            return route.fulfill({
              json: { items: [{ ...zone, id: 99_002, monitor_id: newId, name: 'All' }], total: 1, per_page: 1000, current_page: 1, last_page: 1 },
            });
          }
          const body = request.postDataJSON() as Record<string, unknown>;
          writes.push({ call: `${request.method()} ${path}`, body });
          return route.fulfill({ json: { ...body, id: path === '/api/v3/monitors' ? newId : 99_002 } });
        },
      );

      await gotoSkin(page, '/monitors', skin);
      if (skin === 'classic') {
        await page.getByTestId(`console-row-${source}`).getByRole('checkbox').check();
        await page.getByRole('button', { name: 'Clone', exact: true }).click();
      } else {
        await page.getByRole('button', { name: `Clone ${name}`, exact: true }).first().click();
      }
      const editor = page.getByTestId('monitor-editor');
      await expect(editor).toBeVisible({ timeout: 15_000 });
      await expect(editor.getByRole('checkbox', { name: 'Also clone the zones' })).toBeChecked();
      await editor.getByRole('button', { name: skin === 'classic' ? 'Save and close' : 'Create monitor', exact: true }).click();

      await expect(editor).toBeHidden({ timeout: 15_000 });
      expect(writes.map((w) => w.call)).toEqual(['POST /api/v3/monitors', 'PUT /api/v3/zones/99002']);
      expect(writes[0].body).toMatchObject({ name: `Clone of ${name}` });
      expect(writes[1].body).toMatchObject({ name: zone.name, coords: zone.coords });
    });

    // Legacy's "At a time" trigger. The seed has no device with a light or a
    // speaker, so the list of them and the save are answered here.
    test(`${skin}: an action can run at a time of day @flow:monitor-editor.scheduled-action @skin:${skin} @route:monitors.watch`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const id = scratchMonitor(testInfo.project.name);
      let sent: unknown = null;
      await page.route((url) => url.pathname === `/api/v3/monitors/${id}/actions/targets`, (route) => route.fulfill({
        json: [{ id, name: 'e2e light', device_class: 'Camera', types: ['LightOn', 'LightOff'], min_audio_file: null, max_audio_file: null }],
      }));
      await page.route((url) => url.pathname === `/api/v3/monitors/${id}/actions`, (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: [] });
        sent = route.request().postDataJSON();
        return route.fulfill({ json: { ...(sent as object), id: 1, monitor_id: id } });
      });

      await gotoSkin(page, `/monitors/${id}`, skin);
      await page.getByRole('button', { name: /edit configuration|^edit monitor$|^edit$/i }).first().click();
      const editor = page.getByTestId('monitor-editor');
      await expect(editor).toBeVisible({ timeout: 15_000 });
      await editor
        .getByRole('navigation', { name: /monitor tabs|edit sections/i })
        .getByRole('button', { name: /^actions\b/i })
        .click();
      if (skin === 'modern') await editor.getByRole('button', { name: 'Add action' }).click();
      await editor.getByRole('combobox', { name: 'Action 1: Device' }).selectOption({ label: 'e2e light' });
      await editor.getByRole('combobox', { name: 'Action 1: When' }).selectOption({ label: 'At a time' });
      await editor.getByRole('combobox', { name: 'Action 1: Schedule day' }).selectOption({ label: 'Sunday' });
      await editor.getByLabel('Action 1: Schedule time').fill('06:05');
      await editor.getByRole('button', { name: /^save( \d+)?$/i }).first().click();
      await expect.poll(() => sent).toMatchObject({
        target_monitor_id: id, action_type: 'LightOn', trigger_on: 'Schedule', schedule: '5 6 * * 0',
      });
    });
  }

  // Legacy's console table on the modern Monitors page: header sort, the
  // checkbox column, Select narrowing to the checked rows, and the sort kept
  // across a reload (legacy's `zmConsoleTable` cookie).
  test('modern monitors table sorts, selects and keeps its sort across reload @flow:monitors.table-state @skin:modern @route:monitors.list', async ({
    loggedInPage: page,
  }) => {
    const names = SEED.monitors.all.map((id) => SEED.monitors.names[id as keyof typeof SEED.monitors.names]);
    const firstList = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v3/monitors');
    await gotoSkin(page, '/monitors', 'modern');
    await firstList;

    const table = page.getByRole('table');
    await expect(table.getByRole('link', { name: names[0], exact: true })).toBeVisible({ timeout: 15_000 });
    const rowNames = async () =>
      (await table.locator('tbody tr td a[href^="/monitors/"]').allTextContents()).filter((n) => names.includes(n));
    const byName = [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

    await table.getByRole('button', { name: 'Name', exact: true }).click();
    await expect.poll(rowNames).toEqual(byName);
    await table.getByRole('button', { name: 'Name', exact: true }).click();
    await expect.poll(rowNames).toEqual([...byName].reverse());

    await page.reload();
    await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending', { timeout: 15_000 });
    await expect.poll(rowNames).toEqual([...byName].reverse());

    const [a, b] = [names[0], names[2]];
    await table.getByRole('checkbox', { name: `Select ${a}`, exact: true }).check();
    await table.getByRole('checkbox', { name: `Select ${b}`, exact: true }).check();
    await page.getByRole('toolbar', { name: 'Selected monitors' }).getByRole('button', { name: 'Select', exact: true }).click();
    // Other cells link to the monitor too (source, zones), so read names only.
    await expect.poll(async () => (await rowNames()).sort()).toEqual([a, b].sort());

    // Leave the table as a fresh browser finds it.
    await page.evaluate(() => { localStorage.removeItem('zm-monitors-table'); sessionStorage.clear(); });
  });

  // Legacy's footer: each period total links to the events list over the
  // monitors the table shows, and a row's count links with its monitor.
  test('modern monitors table footer links to the visible monitors\' events @flow:monitors.footer-events @skin:modern @route:monitors.list', async ({
    loggedInPage: page,
  }) => {
    const id = SEED.monitors.frontDoor;
    const name = SEED.monitors.names[id];
    const summaries = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v3/event-summaries');
    await gotoSkin(page, '/monitors', 'modern');
    await summaries;

    const table = page.getByRole('table');
    const row = table.locator(`tbody tr[data-monitor-id="${id}"]`);
    await expect(row.getByRole('link', { name, exact: true })).toBeVisible({ timeout: 15_000 });
    const foot = table.locator('tfoot');
    await expect(foot.getByText(/^Total: \d+$/)).toBeVisible();

    // Narrow to the one monitor; the footer then speaks for it alone.
    await row.getByRole('checkbox', { name: `Select ${name}`, exact: true }).check();
    await page.getByRole('toolbar', { name: 'Selected monitors' }).getByRole('button', { name: 'Select', exact: true }).click();
    await expect(foot.getByText('Total: 1', { exact: true })).toBeVisible();

    // Events is the first count column, in the row and in the footer alike.
    const rowCount = (await row.locator('td a[href^="/events"]').first().textContent())?.trim();
    const footLink = foot.locator('a[href^="/events"]').first();
    await expect(footLink).toHaveText(rowCount ?? '');
    await footLink.click();
    await expectPath(page, '/events', { monitor_id: String(id) });

    // Leave the table and the filter as a fresh browser finds them.
    await page.evaluate(() => { localStorage.removeItem('zm-monitors-table'); sessionStorage.clear(); });
  });
});

