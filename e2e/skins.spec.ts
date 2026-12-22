import { test, expect, gotoSkin } from './fixtures';

/**
 * Skin switcher — modern <-> classic round-trip. The choice persists via
 * Zustand's persist middleware in localStorage under `zm-ui`, so a hard
 * reload should keep the chosen skin. The classic shell renders a
 * legacy-style top nav (the dashboard's centrepiece text "ZoneMinder" in
 * amber); the modern shell renders a left <aside> sidebar.
 */
test.describe('Skin switching', () => {
  test('switch modern → classic, persist across reload, switch back @flow:options.switch-skin @skin:classic @skin:modern @route:settings.options', async ({ loggedInPage: page }) => {
    // Start from the modern Console — the sidebar should be visible. Scoped
    // by name: the console also has an activity rail, which is an <aside>.
    await page.goto('/');
    await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible();

    // Navigate to Settings (Appearance lives at the top of the settings page).
    await page.goto('/settings');

    // The Appearance section exposes two cards: "Modern" and "Classic
    // ZoneMinder". Click the Classic option.
    await page.getByRole('button', { name: /classic zoneminder/i }).click();

    // Classic shell mounts: the legacy top nav has the amber "ZoneMinder"
    // brand and no <aside> sidebar.
    await expect(page.getByText('ZoneMinder', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0);

    // Persistence check — Zustand persist stores under `zm-ui`.
    const stored = await page.evaluate(() => {
      const raw = window.localStorage.getItem('zm-ui');
      if (!raw) return null;
      try {
        return JSON.parse(raw).state.skin as string;
      } catch {
        return null;
      }
    });
    expect(stored).toBe('classic');

    // Hard reload — classic should still be selected.
    await page.reload();
    await expect(page.getByText('ZoneMinder', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0);

    // Switch back to Modern from the classic Options page: legacy's This
    // Session tab (options.php:52-110) holds a Skin select and Save. Options
    // opens on System, as legacy does, so pick the tab first.
    await page.goto('/settings');
    await page.getByRole('button', { name: 'This Session', exact: true }).click();
    const session = page.getByRole('form', { name: 'This Session' });
    await session.getByRole('combobox', { name: 'Skin', exact: true }).click();
    await session.getByRole('option', { name: 'modern', exact: true }).click();
    await session.getByRole('button', { name: /^save$/i }).click();

    // Modern shell remounts: the sidebar comes back.
    await expect(page.getByRole('complementary', { name: 'Sidebar' }))
      .toBeVisible({ timeout: 10_000 });
  });

  // No cleanup needed: every test gets its own browser context, so the
  // persisted skin cannot leak into the next one.
});

/**
 * The modern sidebar follows the operator's menu (Options → Menu, legacy
 * `MenuItems`). The menu is answered in the browser so nothing is written
 * to the stack: Montage hidden, Events relabelled, Review before Cycle.
 */
test.describe('Modern sidebar and MenuItems', () => {
  test('modern sidebar follows the menu order @flow:console.sidebar-follows-menu @skin:modern @route:console', async ({ loggedInPage: page }) => {
    const row = (id: number, menu_key: string, sort_order: number, over: Record<string, unknown> = {}) => ({
      id, menu_key, enabled: true, label: null, link: null, icon: null, icon_type: 'material', sort_order, ...over,
    });
    // /system/menu returns enabled rows only, so a hidden row is simply absent.
    const menu = [
      row(1, 'Console', 10),
      row(4, 'MontageReview', 20),
      row(2, 'Watch', 30),
      row(5, 'Events', 40, { label: 'zz-r2-Recordings' }),
      row(6, 'Options', 50),
      row(7, 'Log', 60),
    ];
    await page.route(
      (url) => url.pathname === '/api/v3/system/menu',
      (route) => route.fulfill({ json: menu }),
    );
    await gotoSkin(page, '/', 'modern');
    // Read from the DOM, so the check holds whether the sidebar is docked or
    // an off-canvas drawer on a narrow project.
    const links = page.locator('#app-sidebar nav[aria-label="Main"] a');
    await expect.poll(async () => (await links.allTextContents()).map((s) => s.trim()).slice(0, 6))
      // One run in menu order: Settings comes before Log, across the groups.
      .toEqual(['Console', 'Monitors', 'Review', 'Cycle', 'zz-r2-Recordings', 'Settings']);
    const names = (await links.allTextContents()).map((s) => s.trim());
    expect(names).not.toContain('Montage');
    expect(names).not.toContain('Events');
    // No MenuItems row: still listed, so the menu can be put back.
    expect(names).toContain('Menu');
  });
});
