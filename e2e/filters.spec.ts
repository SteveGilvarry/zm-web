import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly, apiFetch, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * Filters page — full CRUD round-trip against the real backend.
 *
 * The point of this spec is persistence: the filter is created with a
 * condition, the page is reloaded, the filter is re-opened and the
 * condition, sort and action flags must still be there (the earlier
 * version only checked the name survived, which hid the PUT `{query}`
 * bug for months). Each test mints a unique name so concurrent
 * webkit/chromium runs don't collide.
 */
test.describe('Filters — CRUD round-trip', () => {
  test('create with a condition, reload, re-open, edit, rename and delete @flow:filters.crud @skin:modern @route:filters', async ({ loggedInPage: page, browserName }) => {
    const baseName = `e2e-probe-${browserName}-${Date.now()}`;
    const renamed = `e2e-probe-renamed-${browserName}-${Date.now()}`;

    await page.goto('/filters');
    await page.getByRole('button', { name: /new filter/i }).click();

    const nameInput = page.getByPlaceholder('Untitled filter');
    await expect(nameInput).toBeVisible();
    await nameInput.fill(baseName);

    // One condition: Cause contains "Motion".
    await page.getByRole('button', { name: /add condition/i }).click();
    const row = page.getByTestId('filter-term').first();
    await row.getByLabel('Attribute').selectOption('Cause');
    await row.getByLabel('Operator').selectOption('LIKE');
    await row.getByLabel('Value').fill('Motion');

    // Sort by max score descending, limit 25, archive in background every 120 s.
    await page.getByLabel(/sort by/i).selectOption('MaxScore');
    await page.getByLabel(/sort direction/i).selectOption('0');
    await page.getByLabel(/limit to first/i).fill('25');
    await page.getByRole('switch', { name: /^archive all matches/i }).click();
    await page.getByRole('switch', { name: /run in background/i }).click();
    await page.getByLabel(/execute interval/i).fill('120');

    const createResp = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v3/filters' && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /^create$/i }).click();
    const created = await createResp;
    expect(created.status()).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.auto_archive).toBe(1);
    expect(createdBody.background).toBe(1);
    expect(createdBody.execute_interval).toBe(120);
    expect(JSON.parse(createdBody.query_json)).toEqual({
      terms: [{ obr: '0', attr: 'Cause', op: 'LIKE', val: 'Motion', cbr: '0' }],
      sort_field: 'MaxScore', sort_asc: '0', limit: '25', skip_locked: '0',
    });

    await expect(page.getByRole('button', { name: new RegExp(`^${baseName}`) })).toBeVisible({ timeout: 10_000 });

    // Reload and re-open: the condition, sort, limit and flags must still be there.
    await page.reload();
    await page.getByRole('button', { name: new RegExp(`^${baseName}`) }).click();
    await expect(nameInput).toHaveValue(baseName);
    const reopened = page.getByTestId('filter-term');
    await expect(reopened).toHaveCount(1);
    await expect(reopened.first().getByLabel('Attribute')).toHaveValue('Cause');
    await expect(reopened.first().getByLabel('Operator')).toHaveValue('LIKE');
    await expect(reopened.first().getByLabel('Value')).toHaveValue('Motion');
    await expect(page.getByLabel(/sort by/i)).toHaveValue('MaxScore');
    await expect(page.getByLabel(/sort direction/i)).toHaveValue('0');
    await expect(page.getByLabel(/limit to first/i)).toHaveValue('25');
    await expect(page.getByRole('switch', { name: /^archive all matches/i })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('switch', { name: /run in background/i })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByLabel(/execute interval/i)).toHaveValue('120');

    // Edit: add a second condition, rename, save (PUT with query_json).
    await page.getByRole('button', { name: /add condition/i }).click();
    const second = page.getByTestId('filter-term').nth(1);
    await second.getByLabel('Attribute').selectOption('Archived');
    await second.getByLabel('Value').selectOption('0');
    await nameInput.fill(renamed);

    const updateResp = page.waitForResponse(
      (r) => /\/api\/v3\/filters\/\d+$/.test(r.url()) && r.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: /^save$/i }).click();
    const updated = await updateResp;
    expect(updated.status()).toBe(200);
    const putBody = updated.request().postDataJSON();
    expect(putBody.query_json).toBeDefined();
    expect(putBody.query).toBeUndefined();
    expect(JSON.parse(putBody.query_json).terms).toHaveLength(2);

    await expect(page.getByRole('button', { name: new RegExp(`^${renamed}`) })).toBeVisible({ timeout: 10_000 });

    // Reload once more and confirm the edit persisted.
    await page.reload();
    await page.getByRole('button', { name: new RegExp(`^${renamed}`) }).click();
    await expect(page.getByTestId('filter-term')).toHaveCount(2);
    await expect(page.getByTestId('filter-term').nth(1).getByLabel('Attribute')).toHaveValue('Archived');

    // Delete. The page asks in its own dialog now, not window.confirm, so the
    // second click is on the modal's Delete.
    const deleteResp = page.waitForResponse(
      (r) => /\/api\/v3\/filters\/\d+$/.test(r.url()) && r.request().method() === 'DELETE',
    );
    await page.getByRole('button', { name: `Delete ${renamed}` }).click();
    const confirm = page.getByRole('dialog', { name: /delete filter/i });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: /^delete$/i }).click();
    await deleteResp;
    await expect(page.getByRole('button', { name: new RegExp(`^${renamed}`) })).toHaveCount(0, { timeout: 10_000 });
  });

  test('the stock PurgeWhenFull filter opens with its three conditions and Save is enabled @route:filters', async ({ loggedInPage: page }) => {
    await page.goto('/filters');
    // Wait for the saved list to load before deciding whether the stock filter exists.
    await page.getByRole('button', { name: /new filter/i }).waitFor();
    const purge = page.getByRole('button', { name: /^PurgeWhenFull/ });
    await purge.waitFor({ timeout: 10_000 }).catch(() => {});
    test.skip(!(await purge.count()), 'PurgeWhenFull is not present on this backend');
    await purge.click();
    await expect(page.getByTestId('filter-term')).toHaveCount(3);
    await expect(page.getByTestId('filter-term').nth(1).getByLabel('Attribute')).toHaveValue('DiskPercent');
    await expect(page.getByRole('switch', { name: /delete all matches/i })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('button', { name: /^save$/i })).toBeEnabled();
    // Read-only check: we never click Save here.
  });
});


/**
 * The parts of the filter page that are not the create/edit form: reading
 * ZoneMinder's own `{"terms": […]}` wire format, the action flags, and the
 * match preview. Both skins, since the classic page is a different form over
 * the same `useFilterPage` state.
 */
test.describe('Filters — legacy format, actions and preview', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: a legacy {terms} filter opens as editable rows @route:filters`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/filters', skin);
      await openSeededFilter(page, skin, SEED.filters.purgeWhenFull, 'e2e-PurgeWhenFull');

      // seed.sql stores the stock PurgeWhenFull query_json verbatim: three
      // legacy attr/op/val terms. They have to survive the round trip into
      // the rule builder, not be dropped as "unreadable".
      await expect(page.getByTestId('filter-term')).toHaveCount(3);
      const attribute = page.getByTestId('filter-term').nth(1).getByRole('combobox', { name: 'Attribute', exact: true });
      // Classic's is a Chosen box, as legacy's: its text is the choice.
      if (skin === 'classic') await expect(attribute).toContainText('Disk Percent');
      else await expect(attribute).toHaveValue('DiskPercent');
      await expect(page.getByTestId('unreadable-query')).toHaveCount(0);
    });

    test(`${skin}: the saved action flags come back set @flow:filters.saved-actions @skin:${skin} @route:filters`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/filters', skin);
      await openSeededFilter(page, skin, SEED.filters.purgeWhenFull, 'e2e-PurgeWhenFull');

      // The seeded filter carries AutoDelete=1 and Background=1. Modern
      // renders the flags as switches, classic as legacy checkboxes.
      if (skin === 'classic') {
        await expect(page.getByRole('checkbox', { name: /delete all matches/i })).toBeChecked();
        await expect(page.getByRole('checkbox', { name: /run filter in background/i }))
          .toBeChecked();
      } else {
        await expect(page.getByRole('switch', { name: /delete all matches/i }))
          .toHaveAttribute('aria-checked', 'true');
        await expect(page.getByRole('switch', { name: /^run in background$/i }))
          .toHaveAttribute('aria-checked', 'true');
      }
    });

    test(`${skin}: a filter in a format the builder cannot read refuses to save @flow:filters.unreadable-refused @skin:${skin} @route:filters`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/filters', skin);
      await openSeededFilter(page, skin, SEED.filters.unreadableRules, 'e2e-Motion only', {
        expectConditions: false,
      });

      // Filter 9002 holds the dashboard's retired `{"rules": […]}` shape.
      // Overwriting it would silently drop conditions, so the page shows the
      // raw query and disables saving instead.
      await expect(page.getByTestId('unreadable-query')).toBeVisible();
      await expect(page.getByRole('button', { name: /^save$/i })).toBeDisabled();
    });

    test(`${skin}: Preview matches lists what the filter would act on @flow:filters.preview @skin:${skin} @route:filters`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/filters', skin);
      await openSeededFilter(page, skin, SEED.filters.recentMotion, 'e2e-Recent motion');

      await page.getByRole('button', { name: /^preview matches$/i }).click();

      // The count is reported either way — `useFilterPreview` asks the
      // backend when the conditions translate to query params and otherwise
      // filters the last window client-side. Both must say which they did.
      await expect(page.getByText(/matches? \(.*preview\)/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole('button', { name: /^hide matches$/i })).toBeVisible();
      // List Matches opens the events list on the same terms, as legacy does…
      await expect(page.getByRole('link', { name: /^list matches$/i })).toHaveAttribute(
        'href',
        /\/events\?.*terms=/,
      );
      // …and Montage Review is reachable, framed by the same conditions.
      await expect(page.getByRole('link', { name: /view matches/i })).toHaveAttribute(
        'href',
        /montagereview/,
      );
    });
  }
});

test.describe('Filters — Debug and the tag action', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: Debug counts the draft's matches @flow:filters.debug-count @skin:${skin} @route:filters`, async ({
      loggedInPage: page,
    }) => {
      const all = (await apiFetch(page, '/api/v3/events?page=1&page_size=500')).body as { items: Array<{ cause: string }> };
      const motion = all.items.filter((e) => /motion/i.test(e.cause)).length;
      await gotoSkin(page, '/filters', skin);
      await openSeededFilter(page, skin, SEED.filters.recentMotion, 'e2e-Recent motion');
      await page.getByRole('button', { name: /^debug$/i }).click();
      await expect(page.getByText(new RegExp(`^Matching events: ${motion}\\b`))).toBeVisible({ timeout: 15_000 });
    });

    test(`${skin}: ticking Tag all matches offers the tag to add @flow:filters.tag-action @skin:${skin} @route:filters`, async ({
      loggedInPage: page,
    }) => {
      // Nothing is saved: this reads the form and leaves.
      await gotoSkin(page, '/filters', skin);
      if (skin === 'modern') await page.getByRole('button', { name: /new filter/i }).click();
      const tag = page.getByLabel('Tag to add', { exact: true });
      await expect(tag).toHaveCount(0);
      await page.getByRole(skin === 'classic' ? 'checkbox' : 'switch', { name: /^tag all matches/i }).click();
      await expect(tag.locator('option')).toContainText(['e2e-false-alarm', 'e2e-person', 'e2e-vehicle']);
      await tag.selectOption(String(SEED.tags.vehicle));
      await expect(tag).toHaveValue(String(SEED.tags.vehicle));
    });
  }
});

test.describe('Filters — Export Matches', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    // Events F27: Export Matches offers the events the loaded filter's terms
    // match, not every event. Filter 9003 is `Cause LIKE Motion`.
    test(`${skin}: Export Matches offers only the loaded filter's matches @flow:filters.export-matches @skin:${skin} @route:filters`, async ({
      loggedInPage: page,
    }) => {
      const all = (await apiFetch(page, '/api/v3/events?page=1&page_size=500')).body as { items: Array<{ id: number; cause: string }> };
      const motion = all.items.filter((e) => /motion/i.test(e.cause)).map((e) => e.id);
      expect(motion.length).toBeGreaterThan(0);
      expect(motion.length).toBeLessThan(all.items.length);

      await gotoSkin(page, '/filters', skin);
      await openSeededFilter(page, skin, SEED.filters.recentMotion, 'e2e-Recent motion');
      // Classic opens the Export page, as legacy does; modern a dialog.
      await page.getByRole(skin === 'classic' ? 'link' : 'button', { name: /^export matches$/i }).click();

      const modal = skin === 'classic' ? page.getByRole('main') : page.getByTestId('export-modal');
      await expect(modal).toContainText(`Export the following ${motion.length} events:`, { timeout: 20_000 });
      // An archived event carries legacy's `*` after its id.
      const listed = (await modal.locator('tbody tr td:first-child').allTextContents()).map((t) => Number(t.replace('*', '')));
      expect(listed.length).toBeGreaterThan(0);
      for (const id of listed) expect(motion, `event ${id} is not a Motion event`).toContain(id);
      if (skin === 'classic') return;
      // The last column fits: the table does not scroll sideways to reach it.
      const fits = await modal.locator('table').evaluate((table) => {
        const box = table.parentElement!;
        return box.scrollWidth <= box.clientWidth;
      });
      expect(fits, 'the events table is wider than its box, so Disk Space is cut off').toBe(true);
      await page.getByRole('dialog').getByRole('button', { name: /^close$/i }).last().click();
      await expect(modal).toHaveCount(0);
    });
  }
});

/**
 * Legacy's Use Filter is a Chosen single select: type part of a name and
 * press Enter. Above ten filters the drop has a search field; at ten or
 * fewer (the seeded box) typing on the box jumps to the match instead.
 * Either way the same keys load the filter.
 */
test.describe('Filters — classic Use Filter', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('classic Use Filter is a searchable single select @flow:filters.choose-filter @skin:classic @route:filters', async ({ loggedInPage: page }) => {
    await gotoSkin(page, '/filters', 'classic');
    const box = page.getByRole('combobox', { name: 'Use Filter', exact: true });
    await box.click();
    // The saved filters have loaded once the seeded one is in the drop.
    await expect(
      page.getByRole('listbox', { name: 'Use Filter', exact: true }).locator(`[data-value="${SEED.filters.recentMotion}"]`),
    ).toBeVisible();
    await page.keyboard.type('Recent');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox', { name: 'Use Filter', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: /^name$/i })).toHaveValue('e2e-Recent motion');
    await expect(box).toContainText('e2e-Recent motion');
  });

  test('classic filter shows Execute disabled until an action is ticked @flow:filters.execute-gate @skin:classic @route:filters', async ({ loggedInPage: page }) => {
    // Never pressed: this only reads the button's state (filter.js updateButtons).
    await gotoSkin(page, '/filters', 'classic');
    const execute = page.getByRole('button', { name: 'Execute', exact: true });
    await expect(execute).toBeVisible();
    await expect(execute).toBeDisabled();
    await page.getByLabel('Archive all matches', { exact: true }).check();
    await expect(execute).toBeEnabled();
    await page.getByLabel('Archive all matches', { exact: true }).uncheck();
    await expect(execute).toBeDisabled();
  });
});

/**
 * Modern lists saved filters as buttons down the side; classic uses the
 * legacy `Use Filter` select at the top. Same state either way.
 */
async function openSeededFilter(
  page: Page,
  skin: Skin,
  id: number,
  name: string,
  opts: { expectConditions?: boolean } = {},
) {
  if (skin === 'classic') {
    // A Chosen single select, as legacy's. Pick by value: the option labels
    // carry legacy suffixes ("*" for a background filter, "&" for a
    // concurrent one) and an id prefix when ZM_WEB_ID_ON_FILTER is on.
    await page.getByRole('combobox', { name: 'Use Filter', exact: true }).click();
    await page.getByRole('listbox', { name: 'Use Filter', exact: true }).locator(`[data-value="${id}"]`).click();
  } else {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  }
  await expect(page.getByRole('textbox', { name: /^name$/i }).or(page.getByPlaceholder('Untitled filter')).first())
    .toHaveValue(name);
  if (opts.expectConditions !== false) {
    // Classic has one per row, modern one for the list.
    await expect(page.getByRole('button', { name: /add condition/i }).first()).toBeVisible();
  }
}

