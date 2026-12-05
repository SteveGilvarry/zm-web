# Release 1.0, phase R3: test hardening

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the test suite catch the regressions that reached the box this cycle. Every operator flow has a named e2e test, every UI change ships with a test change, both skins have visual baselines, axe reports zero violations, and a nightly run checks the live box and the zm-api contract.

**Architecture:** Four guards, each a file CI runs. They follow the existing route guard (`e2e/route-coverage.spec.ts`): the source of truth is a typed list in the repo, and a spec fails when the code and the list disagree.

**Tech Stack:** Playwright 1.64 (five projects: `chromium`, `firefox`, `webkit`, `mobile`, `mobile-chrome`), `@axe-core/playwright`, Vitest 5, GitHub Actions (`.github/workflows/ci.yml`), the seeded stack (`npm run e2e:seed:up`, `npm run e2e:seed:api`).

**Spec:** `docs/superpowers/specs/2026-12-05-release-1.0-design.md`, section "Testing". **Runs alongside:** `docs/superpowers/plans/2026-12-06-release-r2.md`. R3 tasks touch `e2e/`, `scripts/`, `.github/` and test config, so they can run in any R2 wave without file conflicts, apart from the e2e spec files named per task.

## What this cycle taught

These are the reasons for Tasks 5 to 7. Each one happened between 2026-12-05 and 2026-12-06.

1. **Three e2e checks failed only in CI, for reasons in the test, not the app.** Nobody ran them locally before pushing.
   - A URL check used `endsWith` on a URL that carries a query string, so it never matched.
   - A check asserted a request parameter that the fix it guarded had removed (the review look-back, fixed in `e6a7522`).
   - A check raced a 150 ms auto-start: it acted before the player had started and saw the idle state.
2. **The unit suite times out when several full runs share one machine.** Parallel agents each running `npm run test:coverage` on one laptop push tests past Vitest's default 5 s timeout. `vitest.config.ts` sets no pool, worker or timeout options.
3. **Three browser checks are not required yet.** `e2e (firefox)`, `e2e (webkit)` and `e2e (mobile-chrome)` run with `--fail-on-flaky-tests` but do not block a merge. `e2e (seeded)` is required. The plan is to promote the other three around 2026-12-12, after a week without a flaky failure.

## Global constraints

- Every task is one branch and one pull request against `upstream/main` (`ZoneMinder/zm-web`).
- No test may need the dev box, except the nightly live job (Task 8), which uses repository secrets and a dedicated test user.
- No new external services. Visual baselines and axe results live in the repo.
- A guard that fails must name what to do in its message, as `route-coverage.spec.ts` does.
- Closing steps for every task: `npm run lint && npx tsc -b && npm run test:coverage && npm run build`, then the changed e2e spec locally (`E2E_MODE=seeded npx playwright test <spec> --project=chromium --project=firefox`), then open the pull request.

---

### Task 1: Flow manifest and flow coverage

The route guard proves every page has a spec. It does not prove the flows on that page are tested. #75 to #79 each fixed a flow (switching monitors on watch, cloning a monitor, Montage Review overlap) that its page's spec never exercised.

**Files:**
- Create: `e2e/flows.ts`: the manifest
- Create: `e2e/flow-coverage.spec.ts`: the guard
- Modify: the spec files that already test a listed flow (add the tag to the test title)
- Test: the guard itself

**Interfaces:**
- Produces:

```ts
export interface Flow {
  id: string;                    // kebab-case, unique: 'watch.switch-monitor'
  page: PageKey;                 // from src/skins/pageKeys.ts
  skins: ('classic' | 'modern')[];
  rows?: string[];               // parity row ids it guards, e.g. ['watch:41']
  note?: string;
}
export const FLOWS: Flow[];
```

- A spec claims a flow with `@flow:<id>` in its test title. With two skins listed, the guard needs a tagged test per skin: either two tests, or one test title that also carries `@skin:classic` and `@skin:modern`.

- [ ] **Step 1: Write the manifest.** One entry per operator flow the 2026-12-06 reports scored as 1 in a skin, grouped by page. Start with the flows #69 to #79 fixed (watch switch, cycle rotation, List Matches with relative dates, in-progress event playback over HLS, Replay All, Montage Review overlap, Clone opens the editor) and the R2 tasks' flows as they merge. Each R2 task's seeded e2e step adds its flow here.
- [ ] **Step 2: Write the guard.** Copy the tag collection from `route-coverage.spec.ts`. Three tests:
  - every flow id has a tagged test for each skin it lists;
  - every `@flow:` tag in a spec names a flow in the manifest (a typo fails);
  - every `page` in the manifest is a real page key.
- [ ] **Step 3: Run it and see it fail.** Run: `E2E_MODE=seeded npx playwright test flow-coverage --project=chromium`. Expected: FAIL, listing the untagged flows.
- [ ] **Step 4: Tag the tests that already cover a flow.** Write a test for each flow that has none. Write tests only for flows the manifest lists; do not widen the manifest to pass.
- [ ] **Step 5: Run it and see it pass.** Expected: PASS. Then `npm run test:e2e:seeded:ci`. Expected: PASS.
- [ ] **Step 6: Commit.**

```bash
git add e2e/flows.ts e2e/flow-coverage.spec.ts e2e/*.spec.ts
git commit -m "test(e2e): every listed operator flow has a tagged test in each skin"
```

### Task 2: A changed UI file comes with a test change

**Files:**
- Create: `scripts/changed-ui-needs-test.mjs` (+ `scripts/changed-ui-needs-test.test.mjs`, run by Vitest)
- Modify: `.github/workflows/ci.yml`: a `ui-change-has-test` job on `pull_request`
- Modify: `vitest.config.ts` (include `scripts/**/*.test.mjs` if it is not already included; unverified)

**Interfaces:**
- Consumes: the pull request's base and head SHAs (`github.event.pull_request.base.sha`, `head.sha`) and its labels.
- Produces: exit 0 or 1, with the changed UI files listed on failure.

Rules:
- UI files are `src/skins/**/*.tsx`, `src/features/**/*.tsx`, `src/components/**/*.tsx` and `src/features/**/use*.ts`. Test files are excluded.
- A test change is any changed `*.test.ts(x)` under `src/` or any changed `e2e/*.spec.ts`.
- The label `no-ui-change` skips the check (for a rename or a token-only change). The job prints that it was skipped and why.

- [ ] **Step 1: Write the failing tests.** These cases: a diff with `src/skins/classic/pages/console.tsx` only fails; the same plus `console.test.tsx` passes; plus `e2e/console.spec.ts` passes; a docs-only diff passes; the label skips.
- [ ] **Step 2: Run them and see them fail.** Run: `npx vitest run scripts/changed-ui-needs-test.test.mjs`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement.** Use `git diff --name-only <base>...<head>`, with the file list passed in for tests.
- [ ] **Step 4: Add the job** with `fetch-depth: 0`. Do not make it required in this task; the user decides that after a week of runs.
- [ ] **Step 5: Create the `no-ui-change` label** on `ZoneMinder/zm-web`. Ask the user first: it is a change on the shared repository.
- [ ] **Step 6: Commit.**

```bash
git add scripts/changed-ui-needs-test.mjs scripts/changed-ui-needs-test.test.mjs .github/workflows/ci.yml vitest.config.ts
git commit -m "ci: a pull request that changes UI code must change a test, or carry no-ui-change"
```

### Task 3: Visual baselines

**Files:**
- Create: `e2e/visual.spec.ts`
- Create: `e2e/visual.spec.ts-snapshots/` (generated in CI, committed)
- Modify: `playwright.config.ts`: `expect.toHaveScreenshot` defaults (`maxDiffPixelRatio`, `animations: 'disabled'`)
- Modify: `.github/workflows/ci.yml`: run `visual.spec.ts` in the `e2e (seeded)` entry only (Chromium, Linux), and a manual workflow input to update the baselines
- Modify: `package.json`: `test:e2e:visual` and `test:e2e:visual:update`

**Interfaces:**
- One screenshot per page key per look. Looks: classic, modern dark, modern light.
- Live video, clocks and relative times are masked (`mask: [page.locator('video, canvas, [data-clock]')]`). Where a page has none of those, add a `data-visual-mask` attribute to the element that changes between runs.

- [ ] **Step 1: List the pages.** Use `ALL_PAGE_KEYS` from `e2e/routes.ts`, with the seeded route for each from `ROUTES`, as `route-coverage.spec.ts` does.
- [ ] **Step 2: Write the spec.** For each look and page: open the page, wait for the network to go idle and fonts to load (`document.fonts.ready`), then `toHaveScreenshot('<look>-<page>.png', { fullPage: true })`.
- [ ] **Step 3: Generate the baselines in CI, not locally.** Font rendering differs between macOS and Linux. Run the workflow with the update input, download the artifact, and commit the PNGs.
- [ ] **Step 4: Run twice in CI with no change.** Expected: PASS both times. A flaky page gets a mask, not a looser threshold.
- [ ] **Step 5: Document the update path** in `e2e/seed/README.md`: which workflow input to use and when.
- [ ] **Step 6: Commit.**

```bash
git add e2e/visual.spec.ts e2e/visual.spec.ts-snapshots playwright.config.ts .github/workflows/ci.yml package.json e2e/seed/README.md
git commit -m "test(e2e): visual baselines for every page in classic, modern dark and modern light"
```

### Task 4: Axe baseline to zero

`e2e/a11y-baseline.json` lists 39 known violations across 36 pages. 32 of the 39 are `color-contrast`. The design's exit condition is an empty baseline.

**Files:**
- Modify: `src/index.css` (skin tokens that fail contrast; classic tokens only where legacy's own colours pass, otherwise list the exception below)
- Modify: the components the remaining 7 entries name
- Modify: `e2e/a11y-baseline.json` (shrinks to `[]` or to the listed exceptions)
- Modify: `e2e/a11y.spec.ts`: fail when the baseline file is not empty, unless every entry carries a `reason`

**Interfaces:**
- A baseline entry may stay only with `"reason": "legacy colour, classic fidelity"` and a legacy source reference. Modern has no exceptions.

- [ ] **Step 1: Group the 39 entries** by rule and token. Run: `node -e "const b=require('./e2e/a11y-baseline.json');console.log(JSON.stringify(b,null,1))" | less`. Record the groups in the pull request.
- [ ] **Step 2: Fix modern contrast first** by changing tokens, not single pages. Check each token in both colour schemes.
- [ ] **Step 3: Classic contrast.** Where classic reproduces a legacy colour that fails, keep it and add a `reason`. Ask the user whether they want those fixed anyway; classic fidelity is the default.
- [ ] **Step 4: Fix the 7 entries that are not contrast.**
- [ ] **Step 5: Regenerate the baseline.** Run: `npm run test:e2e:a11y:update`, then `npm run test:e2e:a11y`. Expected: PASS, and the baseline holds only entries with a `reason`.
- [ ] **Step 6: Make the spec enforce it** (Step 5's rule in `a11y.spec.ts`).
- [ ] **Step 7: Commit.**

```bash
git add src/index.css e2e/a11y-baseline.json e2e/a11y.spec.ts
git commit -m "fix(a11y): axe baseline at zero; classic legacy colours listed with their reason"
```

Run Task 4 after Task 3. Token changes move every screenshot, so the baselines are regenerated once, in Task 4's pull request.

### Task 5: Stop the test-only CI failures

**Files:**
- Create: `e2e/helpers/url.ts`: `expectPath(page, pathname, params?)`, comparing `new URL(page.url())` by pathname and by named search params
- Create: `e2e/helpers/stream.ts`: `waitForStreamStart(page, monitorId)`, which waits for the `POST /api/v3/live/<id>/start` response and the player's `connected` state
- Create: `scripts/lint-e2e.mjs` (+ test): fails on `page.url()` followed by `.endsWith(` and on `waitForTimeout(` in `e2e/*.spec.ts`
- Modify: the specs that use either pattern today (find them with `grep -n "endsWith\|waitForTimeout" e2e/*.spec.ts`)
- Modify: `package.json` (`lint:e2e`), `.github/workflows/ci.yml` (run it in the `lint` job)
- Modify: `.github/pull_request_template.md` (create if absent): a checkbox "I ran the changed e2e specs locally in Chromium and Firefox"

**Interfaces:**
- `expectPath(page, '/events', { monitor_id: '1,4' })` passes for `/events?monitor_id=1,4&start=…`.

- [ ] **Step 1: Write the failing tests** for `scripts/lint-e2e.mjs`: a fixture spec that uses `endsWith` on `page.url()` fails; one using `expectPath` passes; `waitForTimeout` fails.
- [ ] **Step 2: Run them and see them fail.** Run: `npx vitest run scripts/lint-e2e.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the lint and the two helpers.**
- [ ] **Step 4: Replace the existing uses.** For a check that tests a request parameter, assert what the operator sees (rows listed, the time shown) unless the parameter itself is the contract. That is the lesson from the look-back check.
- [ ] **Step 5: Run the whole seeded suite in all four CI entries.** Run: `npm run test:e2e:seeded:ci && npm run test:e2e:firefox:seeded && npm run test:e2e:webkit:seeded && npm run test:e2e:mobile-chrome:seeded`. Expected: PASS.
- [ ] **Step 6: Commit.**

```bash
git add e2e/helpers scripts/lint-e2e.mjs scripts/lint-e2e.test.mjs e2e/*.spec.ts package.json .github
git commit -m "test(e2e): URL and stream helpers; a lint bans endsWith on URLs and fixed waits"
```

### Task 6: Unit suite survives a shared machine

**Files:**
- Modify: `vitest.config.ts`
- Modify: `CLAUDE.md` (Testing section, one line)

- [ ] **Step 1: Reproduce.** Run three full runs at once: `for i in 1 2 3; do npx vitest run > /tmp/v$i.log 2>&1 & done; wait`. Expected: at least one run fails on a timeout. Record which tests time out.
- [ ] **Step 2: Fix the slow tests first.** A test near 5 s on its own is too slow. Look for real timers, unawaited queries and large renders.
- [ ] **Step 3: Then set limits.** `testTimeout: 15000` locally and the default in CI (`process.env.CI ? 5000 : 15000`), and `poolOptions.forks.maxForks` (or `maxWorkers`) at half the cores. Check the option names for Vitest 5 before writing them.
- [ ] **Step 4: Run Step 1 again.** Expected: all three pass.
- [ ] **Step 5: Add the line to CLAUDE.md's Testing section:** two full coverage runs on one machine still compete for cores; agents should not run more than two at once.
- [ ] **Step 6: Commit.**

```bash
git add vitest.config.ts CLAUDE.md
git commit -m "test: unit suite keeps its timeouts when several runs share a machine"
```

### Task 7: Promote the browser checks to required

**Files:** none in the repo. The change is in branch protection on `ZoneMinder/zm-web`.

- [ ] **Step 1: On or after 2026-12-12, read the last seven days of runs** for `e2e (firefox)`, `e2e (webkit)` and `e2e (mobile-chrome)` on `main` and on pull requests. Run: `gh run list -R ZoneMinder/zm-web --workflow ci.yml --created ">=2026-12-05" --json conclusion,headBranch,databaseId --limit 200`, then read the failed jobs' logs.
- [ ] **Step 2: Sort each failure:** app bug, test bug, or flaky. Any flaky failure in the week resets the clock for that check.
- [ ] **Step 3: Ask the user to make the clean checks required.** Branch protection is theirs to change. Give them the exact check names.
- [ ] **Step 4: Update the plan of record** (`docs/PRODUCTION-READINESS-PLAN.md`, section 12) with the date and the required set.

### Task 8: Nightly live run

**Files:**
- Create: `.github/workflows/nightly.yml`
- Modify: `e2e/seed/README.md` or `docs/DEPLOYMENT.md` (how the nightly is configured)

**Interfaces:**
- Schedule `cron: '30 17 * * *'` (UTC; pick an hour when nobody uses the box), plus `workflow_dispatch`.
- Job `live`: `npm run test:e2e:live` against `VITE_API_PROXY_TARGET` from the secrets `ZM_LIVE_URL`, `TEST_USERNAME` and `TEST_PASSWORD`.
- Job `spec-diff`: Task 9.

The live suite mutates the box (notes, archive flags). It runs only against a dev box, as a user that exists for this run.

- [ ] **Step 1: Ask the user** whether a GitHub-hosted runner can reach the box at all. The box is on a LAN (192.168.0.45). If it cannot, the job needs a self-hosted runner on that LAN or a reachable test box. This is the user's decision; stop here until they answer.
- [ ] **Step 2: Ask the user to create the secrets** and a `zz-nightly` user with the permissions the live suite needs. Never put credentials in the workflow file.
- [ ] **Step 3: Write the workflow.** Upload the Playwright report as an artifact. On failure, open or update one issue titled "Nightly live run failing" (`gh issue`), rather than one issue per night.
- [ ] **Step 4: Run it with `workflow_dispatch`.** Expected: PASS, or failures that are real and filed.
- [ ] **Step 5: Commit.**

```bash
git add .github/workflows/nightly.yml e2e/seed/README.md
git commit -m "ci: nightly live e2e run against the dev box"
```

### Task 9: Nightly spec diff

`src/test/openapi/openapi.json` was captured on 2026-12-06 from zm-api master 2bf3a04 (220 paths). The contract test only sees what the snapshot says.

**Files:**
- Create: `scripts/openapi-diff.mjs` (+ test)
- Modify: `.github/workflows/nightly.yml`: the `spec-diff` job
- Modify: `src/test/openapi/README.md`: the nightly is how drift is found

**Interfaces:**
- Input: the tracked snapshot, and a fresh spec. The fresh spec comes from building zm-api master as the seeded CI job already does, then fetching `/api-docs/openapi.json` from it. That avoids needing the dev box.
- Output: added, removed and changed paths and operations, and changed request and response schemas, as Markdown. Exit 1 on a removed or changed operation that `src/api/` calls (cross-check `src/api/contract.test.ts`'s list). Added paths only report.

- [ ] **Step 1: Write the failing tests** with two small spec fixtures: an added path reports and exits 0; a removed path that `src/api/` calls exits 1; a changed required field on a request body exits 1.
- [ ] **Step 2: Run them and see them fail.** Run: `npx vitest run scripts/openapi-diff.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Compare by `paths[path][method]` and by resolved schema, not by text.
- [ ] **Step 4: Add the job.** Check out `ZoneMinder/zm-api` at `master`, build it as `ci.yml` does, start it against the seeded database, fetch the spec, run the diff, post it to the job summary. On exit 1, open or update one issue "zm-api contract drift".
- [ ] **Step 5: Run it with `workflow_dispatch`.** Expected: a report; exit 0 unless zm-api has drifted since 2bf3a04.
- [ ] **Step 6: Commit.**

```bash
git add scripts/openapi-diff.mjs scripts/openapi-diff.test.mjs .github/workflows/nightly.yml src/test/openapi/README.md
git commit -m "ci: nightly diff of zm-api master's OpenAPI against the tracked snapshot"
```

---

## Order

| Wave | Tasks | Why this order |
|---|---|---|
| 1 | 5, 6, 2 | 5 and 6 stop the failures that cost the most time this cycle. 2 runs in report mode, so it collects a week of data before anyone makes it required. |
| 2 | 1, 9 | 1 needs R2's first flows to exist. 9 needs no dev box. |
| 3 | 3, 7 | 7 on or after 2026-12-12. 3 after the R2 waves that change the most markup, so the baselines are not regenerated every week. |
| 4 | 4, 8 | 4 regenerates the visual baselines once. 8 waits on the user's runner decision. |

Shared files: `.github/workflows/ci.yml` (Tasks 2, 3, 5), so those run in different waves. `.github/workflows/nightly.yml` (Tasks 8, 9): 9 creates it, 8 adds its job. `playwright.config.ts` (Task 3 only). `package.json` scripts (Tasks 3, 5): different waves.

**Exit:** `flow-coverage.spec.ts` passes with every listed flow tagged in each skin; the changed-UI check runs on every pull request; visual baselines exist for every page in three looks and pass twice in a row; the axe baseline is empty apart from listed classic exceptions; the nightly live run and spec diff have each run green once; and the three browser checks are required, or the user has decided against it.
