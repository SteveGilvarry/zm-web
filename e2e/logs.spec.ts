import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly, type Skin } from './fixtures';
import { SEED } from './seed/seed-data';
import { expectPath } from './helpers/url';

/**
 * Log viewer (`/logs`) in both skins. The seed writes 200 rows covering every
 * ZoneMinder severity (PNC 10 / FAT 10 / ERR 20 / WAR 40 / INF 100 / DBG 20)
 * across five components, so the level and component filters have something
 * to find at each stop and paging has four pages at the default size.
 */

const UI = {
  modern: {
    // A segmented threshold control: "error" means that severity or worse,
    // which the backend spells `min_level` by name.
    pickError: (p: Page) =>
      p.getByRole('group', { name: /minimum level/i }).getByRole('button', { name: /^error$/i }).click(),
    errorRequest: (q: URLSearchParams) => q.get('min_level') === 'error',
    // A disclosure of checkboxes: the component pick is a multi-select.
    pickComponent: async (p: Page, value: string) => {
      await p.getByRole('button', { name: /^Components/ }).click();
      await p.getByRole('group', { name: 'Component filter' }).getByRole('checkbox', { name: value, exact: true }).check();
    },
    pickMonitor: (p: Page, name: string) =>
      p.getByRole('combobox', { name: 'Monitor filter' }).selectOption({ label: name }),
  },
  classic: {
    // Legacy's exact-level chosen multi-select: ERR, FAT and PNC picked by
    // hand, one at a time, sent as zm-api's `level` list on the inverted scale.
    pickError: async (p: Page) => {
      for (const code of ['ERR', 'FAT', 'PNC']) {
        await p.getByRole('combobox', { name: 'Level', exact: true }).click();
        await p.getByRole('option', { name: code, exact: true }).click();
      }
    },
    errorRequest: (q: URLSearchParams) => q.get('level') === '-2,-3,-4',
    // Component is a Chosen multi-select too (ajax/log.php:183).
    pickComponent: async (p: Page, value: string) => {
      await p.getByRole('combobox', { name: 'Component', exact: true }).click();
      await p.getByRole('option', { name: value, exact: true }).click();
    },
    // Legacy's Monitor filter is a single Chosen select (logpanel.php:123).
    pickMonitor: async (p: Page, name: string) => {
      await p.getByRole('combobox', { name: 'Monitor', exact: true }).click();
      await p.getByRole('option', { name, exact: true }).click();
    },
  },
} satisfies Record<Skin, unknown>;

function logsRequest(p: Page, match: (q: URLSearchParams) => boolean = () => true) {
  return p.waitForResponse(
    (r) => {
      if (new URL(r.url()).pathname !== '/api/v3/logs') return false;
      if (r.request().method() !== 'GET') return false;
      const q = new URL(r.url()).searchParams;
      // The shell's severity indicator polls `/logs` four times with
      // `page_size=1` (one count per level, see `useLogState`). Those land
      // before the table's own read and would otherwise be what a waiter
      // catches; the table never asks for a single row.
      if (q.get('page_size') === '1') return false;
      return match(q);
    },
    { timeout: 15_000 },
  );
}

test.describe('Logs', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: shows the seeded rows and the severity summary @route:logs`, async ({
      loggedInPage: page,
    }) => {
      const listed = logsRequest(page);
      await gotoSkin(page, '/logs', skin);
      const body = (await (await listed).json()) as { total: number };
      expect(body.total).toBe(SEED.logs.count);

      // Scoped: the bare number also appears as a per-page <option>, which
      // is in the DOM but not visible.
      await expect(page.getByText(new RegExp(`Total:\\s*${SEED.logs.count}`)).first())
        .toBeVisible();
      await expect(page.locator('tbody tr').first()).toBeVisible();
      // Classic has legacy's Export data menu; modern keeps its CSV button.
      await expect(page.getByRole('button', { name: /^(download csv|export data)$/i })).toBeVisible();
    });

    test(`${skin}: the level filter asks for errors and worse @flow:logs.level-filter @skin:${skin} @route:logs`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/logs', skin);
      await expect(page.locator('tbody tr').first()).toBeVisible();

      const pending = logsRequest(page, UI[skin].errorRequest);
      await UI[skin].pickError(page);
      const resp = await pending;

      // The seed writes 20 ERR + 10 FAT + 10 PNC rows.
      expect((await resp.json()).total).toBe(
        SEED.logs.byCode.ERR + SEED.logs.byCode.FAT + SEED.logs.byCode.PNC,
      );
      await expect(page.locator('tbody tr').first()).toBeVisible();
      // Nothing softer than an error survives the filter.
      await expect(page.locator('tbody')).not.toContainText('INF');
    });

    test(`${skin}: the component filter narrows to one daemon @flow:logs.component-filter @skin:${skin} @route:logs`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/logs', skin);

      const pending = logsRequest(page, (q) => q.get('component') === 'zmdc');
      await UI[skin].pickComponent(page, 'zmdc');
      const resp = await pending;

      expect((await resp.json()).total).toBeGreaterThan(0);
      await expect(page.locator('tbody').first()).toContainText('zmdc');
    });

    test(`${skin}: paging walks past the first page of rows @flow:logs.paging @skin:${skin} @route:logs`, async ({
      loggedInPage: page,
    }) => {
      await gotoSkin(page, '/logs', skin);
      await expect(page.locator('tbody tr').first()).toBeVisible();

      const paged = logsRequest(page, (q) => q.get('page') === '2');
      await page.getByRole('button', { name: /^next page$/i }).first().click();
      expect(new URL((await paged).url()).searchParams.get('page')).toBe('2');
      await expect(page.locator('tbody tr').first()).toBeVisible();
    });

    test(`${skin}: log monitor filter sends the monitor's components @flow:logs.monitor-filter @skin:${skin} @route:logs`, async ({
      loggedInPage: page,
    }) => {
      const id = SEED.monitors.frontDoor;
      await gotoSkin(page, '/logs', skin);
      await expect(page.locator('tbody tr').first()).toBeVisible();

      // Legacy #8230: a monitor's rows are its four daemons' rows.
      const daemons = `zmc_m${id},zma_m${id},zms_m${id},zmtrack_m${id}`;
      const pending = logsRequest(page, (q) => q.get('component') === daemons);
      await UI[skin].pickMonitor(page, SEED.monitors.names[id]);
      const resp = await pending;

      // The seed writes every fifth row as zmc_m9001: 40 of 200.
      expect((await resp.json()).total).toBe(SEED.logs.count / 5);
      // #8223: the daemon component links to its monitor.
      await expect(page.locator('tbody').first().getByRole('link', { name: `zmc_m${id}`, exact: true }).first())
        .toHaveAttribute('href', new RegExp(`/monitors/${id}$`));
    });
  }
});

test.describe('Logs, classic clear button', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('classic: a day picked in the calendar bounds the log by start time @flow:logs.date-picker @skin:classic @route:logs', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/logs', 'classic');
    const start = page.getByLabel('Start Date/Time', { exact: true }).first();
    await start.click();
    const picker = page.getByRole('dialog', { name: 'Start Date/Time' });
    await picker.locator('[aria-current="date"]').click();
    await expect(start).toHaveValue(/^\d{4}-\d{2}-\d{2} 00:00:00$/);

    const asked = page.waitForRequest((r) => {
      const url = new URL(r.url());
      return url.pathname === '/api/v3/logs' && url.searchParams.has('start');
    });
    await picker.getByRole('button', { name: 'Done' }).click();
    await asked;
    await expect(picker).toBeHidden();
    await expect(page).toHaveURL(/start=/);
  });

  test('classic: the clear button reads Clear ALL Logs, then Clear Logs once a row is ticked @flow:logs.clear-label @skin:classic @route:logs', async ({
    loggedInPage: page,
  }) => {
    await gotoSkin(page, '/logs', 'classic');
    await expect(page.locator('tbody tr').first()).toBeVisible();

    // Legacy #4727: enabled with nothing ticked, and it says it clears all.
    await page.getByRole('button', { name: 'Clear ALL Logs' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('this will delete all log entries');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await page.locator('tbody tr').first().getByRole('checkbox').check();
    await expect(page.getByRole('button', { name: 'Clear Logs', exact: true })).toBeVisible();
  });
});

test.describe('Logs, classic Back', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('classic Back is greyed on a direct load and returns to the page the log was opened from @flow:logs.classic-back @skin:classic @route:logs', async ({
    loggedInPage: page,
  }) => {
    // Legacy greys Back when `document.referrer` is empty, as on a typed URL.
    await gotoSkin(page, '/logs', 'classic');
    const back = page.getByRole('button', { name: 'Back', exact: true });
    await expect(back).toBeDisabled();

    // Opened from another page through the navbar, Back is live and goes there.
    await gotoSkin(page, '/events', 'classic');
    await page.locator('a[href="/logs"]').first().click();
    await expectPath(page, '/logs');
    await expect(back).toBeEnabled();
    await back.click();
    await expectPath(page, '/events');
  });
});
