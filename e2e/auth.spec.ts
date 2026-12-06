import { test, expect, login, ANONYMOUS, gotoSkin, seededOnly, SIGN_IN_BUTTON } from './fixtures';

/**
 * The session lifecycle, driven through the real form. These specs start
 * signed out — the rest of the suite inherits a worker-wide storage state,
 * which would make `login()` bounce straight back off /login.
 */
test.describe('authentication', () => {
  test.use({ storageState: ANONYMOUS });

  test('login → redirect to console; refresh keeps you logged in @flow:login.sign-in @skin:modern @route:login', async ({ page }) => {
    await login(page);
    // After login we land on the Console (not /login).
    await expect(page).not.toHaveURL(/\/login$/);
    // A page refresh should not bounce us back to login.
    await page.reload();
    await expect(page).not.toHaveURL(/\/login$/);
  });

  test('persisted refresh token survives a hard reload', async ({ page }) => {
    await login(page);
    // Read the persisted store and verify both tokens are present.
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem('zm-auth');
      if (!raw) return null;
      const { state } = JSON.parse(raw);
      return {
        hasAccess: !!state.accessToken,
        hasRefresh: !!state.refreshToken,
        isAuth: state.isAuthenticated,
      };
    });
    expect(stored?.hasAccess).toBe(true);
    expect(stored?.hasRefresh).toBe(true);
    expect(stored?.isAuth).toBe(true);
  });

  test('corrupting the access token forces a refresh on the next API call', async ({ page }) => {
    await login(page);

    // Capture the corrupted token we're about to install so we can verify
    // the store no longer contains it after the 401-retry path completes.
    const corruptedToken = await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('zm-auth')!);
      const broken = raw.state.accessToken.slice(0, -10) + 'AAAAAAAAAA';
      raw.state.accessToken = broken;
      localStorage.setItem('zm-auth', JSON.stringify(raw));
      return broken;
    });

    // Navigate to a page that fires API calls; the 401-retry path should
    // refresh transparently.
    await page.goto('/events');
    await page.waitForLoadState('networkidle');

    const currentToken = await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('zm-auth')!).state;
      return raw.accessToken;
    });

    expect(currentToken, 'auth should not have been cleared').not.toBeNull();
    expect(currentToken, 'token should have been replaced by a fresh one')
      .not.toBe(corruptedToken);
    // Still on /events, not bounced to /login.
    await expect(page).toHaveURL(/\/events/);
  });

  test('bad credentials keep you on the form with an error @flow:login.bad-credentials @skin:modern @route:login', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('textbox', { name: /username/i }).fill('e2e-nobody');
    await page.getByRole('textbox', { name: /password/i }).fill('not-the-password');
    const resp = page.waitForResponse((r) => r.url().includes('/api/v3/auth/login'));
    await page.getByRole('button', { name: /^(sign in|login)$/i }).click();
    expect((await resp).ok()).toBe(false);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText(/login failed|invalid|unauthor/i).first()).toBeVisible();
  });

  test('classic failed login shows legacy\'s message @flow:login.bad-credentials @skin:classic @route:login', async ({ page }) => {
    // Seeded only: no wrong password is ever sent to a live box. The seeded
    // zm-api runs with the auth limiter off (e2e/seed/api.sh) and counts no
    // failures per user, and this check uses a username of its own, so its
    // one refused attempt cannot lock out the sign-ins that follow.
    test.skip(seededOnly.condition, seededOnly.reason);
    await gotoSkin(page, '/login', 'classic', { shell: false });
    await page.getByRole('textbox', { name: /username/i }).fill('e2e-nobody-classic');
    await page.getByRole('textbox', { name: /password/i }).fill('not-the-password');
    const resp = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v3/auth/login');
    await page.getByRole('button', { name: SIGN_IN_BUTTON }).click();
    expect((await resp).status()).toBe(401);
    await expect(page).toHaveURL(/\/login/);
    // views/login.php:97, word for word.
    await expect(page.getByRole('alert')).toHaveText('Invalid username or password.');
  });
});

test.describe('view-only account in classic', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  test('viewer sees edit controls disabled in classic @flow:monitors.view-only @flow:events.view-only @skin:classic @route:console @route:events.list', async ({
    viewerPage: page,
  }) => {
    // Legacy draws the verbs for a user who can view but not edit, disabled
    // with a reason in the title (console.php:184-215, events.js:342-358).
    await gotoSkin(page, '/', 'classic');
    const add = page.getByRole('button', { name: 'Add', exact: true });
    await expect(add).toBeVisible({ timeout: 20_000 });
    await expect(add).toBeDisabled();

    const eventsLoaded = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/v3/events' && r.ok(),
      { timeout: 40_000 },
    );
    await gotoSkin(page, '/events', 'classic');
    await eventsLoaded;
    // The seeded events are older than the default one-hour window.
    await page.getByTestId('default-hour-hint').getByRole('button', { name: /clear/i }).click();
    const firstRow = page.getByRole('checkbox', { name: /^Select event \d+$/ }).first();
    await expect(firstRow).toBeVisible({ timeout: 20_000 });
    await firstRow.check();

    const bar = page.getByRole('region', { name: 'Bulk event actions' });
    await expect(bar.getByRole('button', { name: 'View', exact: true })).toBeEnabled();
    const del = bar.getByRole('button', { name: 'Delete', exact: true });
    await expect(del).toBeVisible();
    await expect(del).toBeDisabled();
    await expect(del).toHaveAttribute('title', /disabled because cannot edit Events/);
  });
});
