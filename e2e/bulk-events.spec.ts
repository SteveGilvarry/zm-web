import type { Page } from '@playwright/test';
import {
  test,
  expect,
  eventLink,
  gotoSkin,
  SKINS,
  seededOnly,
  scratchEvents,
  apiFetch,
  type Skin,
} from './fixtures';

/**
 * Bulk actions on the events list, in both skins. The earlier version of this
 * spec selected "the first two rows" on whatever backend it found, which made
 * it race the other projects and skip silently when the data was thin. It now
 * takes a reserved, disjoint pair of seeded events per (project, skin), acts
 * on exactly those, and unarchives them again.
 */

/** Select one event by id, whatever the row layout is. */
/**
 * Both skins now list events as a table with a real per-row checkbox — the
 * modern skin's default view stopped being hover-revealing cards.
 */
async function selectEvent(page: Page, _skin: Skin, id: number) {
  await page.getByRole('checkbox', { name: `Select event ${id}` }).check();
}

test.describe('Bulk events', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: selecting rows and archiving them PATCHes each one @flow:events.bulk-archive @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const ids = scratchEvents(testInfo.project.name, skin, 2);

      await gotoSkin(page, '/events', skin);
      // Drop the default one-hour window, then widen the page so both
      // reserved rows are on screen whatever their position in the 32.
      await page.getByTestId('default-hour-hint').getByRole('button', { name: /clear/i }).click();
      await page.getByLabel(/(rows )?per page/i).first().selectOption('50');
      for (const id of ids) {
        await expect(eventLink(page, id).first()).toBeVisible({
          timeout: 15_000,
        });
      }

      const patched = new Set<number>();
      page.on('response', (resp) => {
        const m = resp.url().match(/\/api\/v3\/events\/(\d+)$/);
        if (m && resp.request().method() === 'PATCH' && resp.ok()) patched.add(Number(m[1]));
      });

      try {
        for (const id of ids) await selectEvent(page, skin, id);

        const archive = page
          .getByRole('region', { name: 'Bulk event actions' })
          .getByRole('button', { name: /^archive$/i });
        // Modern reports the selection before anything destructive happens.
        // Classic reproduces legacy's #rightButtons, which carry no count:
        // the buttons just enable once rows are ticked (events.php:134-140).
        if (skin === 'modern') {
          await expect(page.getByText(`${ids.length} selected`).first()).toBeVisible();
        }
        await expect(archive).toBeEnabled();
        await archive.click();

        // Every selected row produced its own PATCH…
        await expect(() => expect([...patched].sort()).toEqual([...ids].sort())).toPass({
          timeout: 30_000,
        });

        // …and the backend agrees, not just the cache.
        for (const id of ids) {
          const after = await apiFetch(page, `/api/v3/events/${id}`);
          expect((after.body as { archived: number }).archived, `event ${id}`).toBe(1);
        }
      } finally {
        for (const id of ids) {
          await apiFetch(page, `/api/v3/events/${id}`, {
            method: 'PATCH',
            body: { archived: false },
          });
        }
      }
    });
  }

  // The modern bar is centred with a CSS translate, which makes it the
  // containing block for fixed children. Dialogs rendered inside it sat
  // against the bar and their buttons fell below the window with no way to
  // scroll to them. Opening each one is read-only: the primary button is
  // only trial-clicked, then the dialog is closed.
  for (const skin of SKINS) {
    test(`${skin}: every bulk dialog keeps its buttons inside the window @flow:events.bulk-dialogs-fit @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const [id] = scratchEvents(testInfo.project.name, skin, 2);

      await gotoSkin(page, '/events', skin);
      await page.getByTestId('default-hour-hint').getByRole('button', { name: /clear/i }).click();
      await page.getByLabel(/(rows )?per page/i).first().selectOption('50');
      await expect(eventLink(page, id).first()).toBeVisible({ timeout: 15_000 });
      await selectEvent(page, skin, id);

      const bar = page.getByRole('region', { name: 'Bulk event actions' });
      const dialogs: Array<{ open: RegExp; primary: RegExp; close: RegExp }> = [
        { open: /^edit$/i, primary: /^save$/i, close: /^cancel$/i },
        // Classic's Export is a page of its own, as legacy's is.
        ...(skin === 'modern' ? [{ open: /^export$/i, primary: /^export$/i, close: /^close$/i }] : []),
        { open: /^download( video)?$/i, primary: /^generate download$/i, close: /^close$/i },
        { open: /^delete$/i, primary: /^delete$/i, close: /^cancel$/i },
      ];
      for (const d of dialogs) {
        await bar.getByRole('button', { name: d.open }).click();
        const dialog = page.getByRole('dialog');
        const primary = dialog.getByRole('button', { name: d.primary });
        await expect(primary, `${d.open} dialog`).toBeInViewport({ ratio: 1 });
        await primary.click({ trial: true });
        await dialog.getByRole('button', { name: d.close }).last().click();
        await expect(dialog).toHaveCount(0);
      }
    });
  }

  for (const skin of SKINS) {
    // Events B5 (#131): the bulk Edit dialog writes the one field filled in
    // to every ticked event, and leaves the blank ones alone.
    test(`${skin}: bulk Edit writes the filled-in notes to each ticked event @flow:events.bulk-edit @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const ids = scratchEvents(testInfo.project.name, skin, 2);
      const before = new Map<number, string | null>();
      for (const id of ids) before.set(id, ((await apiFetch(page, `/api/v3/events/${id}`)).body as { notes: string | null }).notes);
      const note = `e2e bulk note ${testInfo.project.name} ${skin}`;
      const patches: Array<{ id: number; body: unknown }> = [];
      page.on('request', (r) => {
        const m = new URL(r.url()).pathname.match(/^\/api\/v3\/events\/(\d+)$/);
        if (m && r.method() === 'PATCH') patches.push({ id: Number(m[1]), body: r.postDataJSON() });
      });

      await openWithRows(page, skin, ids);
      try {
        for (const id of ids) await selectEvent(page, skin, id);
        await page.getByRole('region', { name: 'Bulk event actions' }).getByRole('button', { name: /^edit$/i }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('textbox', { name: 'Event notes' }).fill(note);
        await dialog.getByRole('button', { name: /^save$/i }).click();
        await expect(dialog).toHaveCount(0);

        await expect.poll(() => patches.map((p) => p.id).sort()).toEqual([...ids].sort());
        for (const p of patches) expect(p.body).toEqual({ notes: note });
        for (const id of ids) {
          await expect.poll(async () => ((await apiFetch(page, `/api/v3/events/${id}`)).body as { notes: string }).notes).toBe(note);
        }
      } finally {
        for (const id of ids) {
          await apiFetch(page, `/api/v3/events/${id}`, { method: 'PATCH', body: { notes: before.get(id) ?? '' } });
        }
      }
    });

    // Events B8: bulk Delete asks first, then deletes each ticked event. The
    // deletes are answered here so the reserved rows stay for the next run.
    test(`${skin}: bulk Delete asks first, then deletes each ticked event @flow:events.bulk-delete @skin:${skin} @route:events.list`, async ({
      loggedInPage: page,
    }, testInfo) => {
      const ids = scratchEvents(testInfo.project.name, skin, 2);
      const deletes: number[] = [];
      await page.route((url) => /^\/api\/v3\/events\/\d+$/.test(url.pathname), (route) => {
        if (route.request().method() !== 'DELETE') return route.fallback();
        deletes.push(Number(new URL(route.request().url()).pathname.split('/').pop()));
        return route.fulfill({ status: 204, body: '' });
      });

      await openWithRows(page, skin, ids);
      for (const id of ids) await selectEvent(page, skin, id);
      const del = page.getByRole('region', { name: 'Bulk event actions' }).getByRole('button', { name: /^delete$/i });
      const dialog = page.getByRole('dialog');

      await del.click();
      await dialog.getByRole('button', { name: /^cancel$/i }).click();
      await expect(dialog).toHaveCount(0);
      expect(deletes).toEqual([]);

      await del.click();
      await dialog.getByRole('button', { name: /^delete$/i }).click();
      await expect.poll(() => [...deletes].sort()).toEqual([...ids].sort());
    });
  }
});

/** The events list with every seeded event on one page and `ids` on screen. */
async function openWithRows(page: Page, skin: Skin, ids: number[]) {
  await gotoSkin(page, '/events', skin);
  await page.getByTestId('default-hour-hint').getByRole('button', { name: /clear/i }).click();
  await page.getByLabel(/(rows )?per page/i).first().selectOption('50');
  for (const id of ids) await expect(eventLink(page, id).first()).toBeVisible({ timeout: 15_000 });
}
