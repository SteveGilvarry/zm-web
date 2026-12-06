import { defineConfig, devices } from '@playwright/test';

/**
 * Two ways to run the e2e suite, picked by E2E_MODE:
 *
 *   live   (default) — the Vite dev server on :5173 proxying to whatever
 *          zm_api your .env points at (a real ZoneMinder box). Serial,
 *          one worker, credentials from TEST_USERNAME / TEST_PASSWORD.
 *          Only the specs that need real cameras run: everything that
 *          asserts on seeded ids skips itself (`seededOnly` in fixtures).
 *
 *   seeded — hermetic. MariaDB + zm_api from e2e/seed/ (see its README),
 *          a dedicated dev server on :5174 proxying to E2E_API_URL, fixed
 *          data with known ids (e2e/seed/seed-data.ts), seeded admin as the
 *          default login, and a preflight (e2e/global-setup.ts) that fails
 *          fast if the stack is down. Workers > 1: specs must not rely on
 *          shared mutable state — see `scratchEvent` / `scratchMonitor`.
 *
 * Five projects. `chromium`, `firefox` and `webkit` run the desktop suite
 * (Safari's rotation metadata handling in particular keeps biting us);
 * `mobile` runs only `mobile.spec.ts` at 390x844 on an iPhone 13 profile,
 * which is tier 7 of docs/PRODUCTION-READINESS-PLAN.md, and `mobile-chrome`
 * runs the same spec on a Pixel 7 profile (Android Chrome).
 */
const seeded = process.env.E2E_MODE === 'seeded';

const liveBaseURL = 'http://localhost:5173';
const seededBaseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5174';
const seededApiUrl = process.env.E2E_API_URL ?? 'http://127.0.0.1:8089';
const seededPort = new URL(seededBaseURL).port || '80';

/** `mobile.spec.ts` is viewport-specific; the desktop projects skip it. */
const MOBILE_SPEC = '**/mobile.spec.ts';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false, // File-level parallelism only; specs inside a file stay ordered.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // The JSON file carries per-test durations; CI uploads it from every shard
  // so slow tests can be found without rerunning anything.
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/timings.json' }]]
    : 'list',
  workers: seeded ? Number(process.env.E2E_WORKERS ?? 2) : 1,
  // 30 s is not enough for the failure-path specs: the query layer retries a
  // 5xx twice with backoff before it gives up and paints the error state, and
  // a timeout is a hard failure even for a test marked `test.fail()`.
  timeout: 60_000,
  // A dead stack must fail in minutes, not hours. With retries 2 and two
  // workers, a modal over every page (a privacy notice the seed had not
  // turned off, 2026-10-29) sent 75 tests through three 60 s timeouts each
  // and the job ran 42 minutes before it was cancelled. Ten failures is
  // more than any real regression has produced at once; a healthy run of
  // the seeded suite takes 4-6 minutes, so 20 is the ceiling on a run that
  // is merely slow.
  maxFailures: process.env.CI ? 10 : 0,
  globalTimeout: process.env.CI ? 20 * 60_000 : 0,
  globalSetup: seeded ? './e2e/global-setup.ts' : undefined,

  // Defaults for `e2e/visual.spec.ts`. Its baselines come from one Linux
  // Chromium image, so the only expected noise is antialiasing at glyph
  // edges. 0.0002 of a 1280x720 frame is about 180 pixels: a few glyph edges,
  // less than one changed word. What really changes between runs is masked
  // in the spec instead of being tolerated here.
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.0002,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },

  use: {
    baseURL: seeded ? seededBaseURL : liveBaseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      testIgnore: MOBILE_SPEC,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      testIgnore: MOBILE_SPEC,
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      testIgnore: MOBILE_SPEC,
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'mobile',
      testMatch: MOBILE_SPEC,
      // iPhone 13: 390x844, touch, mobile user agent. Pinned explicitly so a
      // Playwright device-descriptor change cannot quietly move the target.
      use: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 'mobile-chrome',
      testMatch: MOBILE_SPEC,
      // Pixel 7: Android Chrome on Chromium, touch, mobile user agent.
      use: { ...devices['Pixel 7'] },
    },
  ],

  webServer: seeded
    ? {
        // The built app, not the dev server, wired to the seeded zm_api.
        // `vite dev` compiles on demand: the first page load pulls a 191-chunk
        // app through the transform pipeline, which on a two-core CI runner
        // took long enough that the first fifteen tests timed out before it
        // answered. `preview` serves the same static files the container
        // ships, so the suite also stops testing something we never deploy.
        //
        // Not reused by default: a leftover server on this port could be
        // proxying to the wrong backend. Set E2E_REUSE_SERVER=1 to opt in.
        // `vite build` alone: `npm run build` typechecks first, which costs
        // about 20 s in every e2e job and is already its own CI job.
        command: `npx vite build && npx vite preview --port ${seededPort} --strictPort`,
        url: seededBaseURL,
        env: { VITE_API_PROXY_TARGET: seededApiUrl },
        reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
        // Includes the production build on a cold runner.
        timeout: 300_000,
      }
    : {
        // Auto-spin up the dev server if not already running.
        command: 'npm run dev',
        url: liveBaseURL,
        reuseExistingServer: true,
        timeout: 30_000,
      },
});
