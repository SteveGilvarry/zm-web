# zm-web — Production Readiness Plan

_Review date: 2026-08-21; decisions recorded the same day (Section 11)._

_Review date: 2026-08-21. Reference: ZoneMinder **1.39.16** on the dev box (the legacy UI the classic skin must match), zm-api `3.0.0-alpha.1` (146 paths / 243 operations). Detailed evidence for every claim below lives in `legacy-requirements/review-2026-08-21/` (local, gitignored): nine reports, ≈2,500 lines, every finding cited to `file:line` or a live probe._

## 1. Verdict

> **Reading this later:** Sections 1–4 are the 2026-08-21 review as written. What has changed since is in the ✅ marks in Section 4, the Status column in Section 9, and the done log in Section 12. The headline percentages below are **not** current — the P0/P1 register is clear except F-23, but nobody has re-measured parity since the review, and the next reviewer should not treat the numbers here as today's.

The dashboard is a well-built **beta with the wrong sign on its own progress report**. The README says "feature-complete"; CLAUDE.md says ≈56% parity; measured against the live legacy UI and the live API it is **≈42% functional parity** and **≈38% classic-skin fidelity**. More important than the percentages: four things an operator would do in their first hour are broken against the real backend, one of them destructively.

What is genuinely good: the streaming stack (WebRTC/HLS, Safari paths, rotation), the auth refresh design, the API wrapper layer (94% covered), the pure-logic helpers, the Logs and Audit pages, the mosaic montage. 725 unit tests pass in 8 s; `tsc -b` is clean.

What is not: no deployment story, no CI, lint red on `main`, real test coverage 54% with routes at 18%, no error boundary, no permission model, classic skin is a white repaint on 17 of 22 routes, and a handful of wrappers that never matched the API spec (PUT vs PATCH, wrong paths, wrong field names) shipped because nothing checks wrappers against the OpenAPI document.

Estimated effort to a production 1.0 (both skins, full parity on everything the backend supports, release-grade tests): **≈150–170 engineer-days**, of which ≈110 is frontend feature/quality work and the rest test infrastructure. Backend-blocked items (Section 7) land as 1.1 as zm-api ships them. Calendar time depends on how much of it runs in parallel.

## 2. How this was measured

- Nine parallel reviews: five feature clusters (live view, events, monitor config, admin, legacy inventory), plus backend contract, production readiness, test quality, and a hands-on UX pass in a real browser (57 screenshots, both skins, desktop + 390 px).
- Every "backend-blocked" label was checked against the saved OpenAPI and, where ambiguous, probed live (read-only except for throwaway rows that were deleted).
- The 2026-06-30 punch list was re-verified rather than trusted. It overstated parity (it counted "a version shipped" as done) and mislabelled several items: zone motion settings are backend-blocked, not FE; Scan Network, monitor-status, filter preview and ONVIF discovery are FE-only, not blocked.
- **Reference version correction:** the dev box runs ZM 1.39.16, not 1.38.3. The specs and captures in `legacy-requirements/` were taken from it, so they are the right reference; Roles, the Menu/Display tabs, Encoder Templates and left-navbar mode are 1.39 additions. Six captures (`audit/options/storage/state/users/watch-single.png`) are mis-captures of other pages and need retaking.

## 3. Scorecard

> **Measured in a browser 2026-12-06** against ZoneMinder 1.39.59: classic fidelity **81.4**, modern functional parity **85.2**, row-weighted over 740 scored rows. Only event view clears 85 in both skins (§12). These are the current figures; the October ones below were partly code-verified.
>
> **Re-measured 2026-10-18** against ZoneMinder 1.39.41 with a per-row rubric: classic fidelity **66**, modern functional parity **74** over 671 rows (§12 has the per-area table). The table below is the 2026-08-21 measurement, kept for the "biggest problem" column.

Parity = functional parity with the legacy page (either skin). Fidelity = how close the classic skin looks to the legacy page. Tests = route-level unit / e2e. _Scores are from the 2026-08-21 review; after waves 1–4 every classic page has its own legacy layout and the P0/P1 rows in Section 4 marked ✅ are closed — a fresh measurement is the next review's job._

| Area | Parity | Classic fidelity | Route tests | Biggest problem |
|---|---|---|---|---|
| Console | 45% | 55 | none / smoke | No runtime status (fps/bandwidth/state) although `/monitor-status` exists; no Add/Clone/Edit/Delete/Select toolbar in classic |
| Monitors list | n/a | 20 | none / smoke | No legacy equivalent; in classic it should fold into Console |
| Watch + PTZ | 45% | 40 | none / partial | Classic plays rotated cameras sideways; modern has no Force Alarm; no scale/stills/download-image |
| Cycle | 40% | 35 | none / none | No classic layout, no filter bar, no stream/stills toggle |
| Montage | 45% | 45 | none / 3 | Modern cells have no name caption; classic is 4 s snapshots, not live; saved layouts incompatible with legacy gridstack format |
| Montage Review | 35% | 30 | none / none | 500-event cap silently drops events; no event filters; no pan/zoom/fit; no classic; broken by the timestamp bug |
| Events list | 50% | 50 | partial / 2 | No column sort, fixed page size, Cause filter is a no-op, error state missing, bulk Edit/View/Export missing |
| Event detail | 50% | 25 | yes / 1 | Prev/Next only works for a monitor's oldest 100 events; no Archive/Edit; no rate control; no keyboard shortcuts |
| Filters | 30% | 30 | none / 1 | **Rule edits never save; dashboard wire format incompatible with ZoneMinder's (data-loss risk)**; 10 of 43 attributes |
| Reports | 55% | 35 | yes / none | Chart sums to zero on live data (`length` is a string) |
| Audit | 20% | 60 | yes / none | Wrong semantic: shows lifetime counts, not the windowed gap/integrity report |
| Monitor editor | 40% | — | partial / 1 | Enum casing mismatch hides real values; bitmask as toggle; phantom fields; no V4L/decoder/colours; password in clear |
| Add / Clone / Probe / Presets | 10% | — | partial / none | **Add Monitor and Clone both 422 against the live backend**; no ONVIF discovery; no presets |
| Zones | 25% | 40 | partial / none | **Units toggle rewrites pixel coords as percentages and saves them** (a zone on the dev box is already corrupted); editor ignores rotation; Type/Units silently dropped on edit |
| PTZ control profiles / X10 | 15% / 0% | 45 | none / none | No editor; route linked from nowhere; X10 absent (FE-only, small) |
| Groups | 70% | 35 | yes / none | Re-parent silently dropped (backend); no classic table |
| Options | 55% | 25 | none / 1 | `ZM_AUTH_HASH_SECRET` rendered in clear; bandwidth/hidden categories shown; no tab rail in classic; admin pages unreachable from classic nav |
| Users | 40% | 40 | none / none | Password/name/perm edits silently dropped (backend accepts `email`,`enabled` only); no gating |
| Servers | 25% | 30 | none / none | No edit; live stats wrapper expects the wrong shape |
| Storage | 35% | 45 | none / none | **Edit and Enabled toggle 405 (PUT to a PATCH-only route), swallowed silently** |
| Run State | 80% | 30 | yes / none | Start/Stop/Restart on `/settings` have no confirm; unreachable from classic |
| Logs | 50% | 55 | none / none | Severity labels off by one; level filter semantics inverted (both FE label + BE) |
| Sessions ("API tokens") | 10% | n/a | none / none | Built on the PHP web-sessions table; "Create token" inserts junk rows |
| Auth / login | 70% | n/a | none / 3 | Logout never calls the API; transient refresh failure forces logout; no redirect-after-login |
| Shell / nav | modern 85 / classic 55 | — | none / 1 | Emoji icons in classic nav; no permission-gated nav; no mobile drawer; no 404/error page |

Cross-cutting: **permission gating exists nowhere** although the JWT already carries all eight permission levels; **backend-down renders as empty state** on 21 of 24 routes; **no error boundary**; **single 1.27 MB chunk**; **console opens one WebRTC session per monitor regardless of viewport**; 124 of 243 API operations wired, 95 unused, 3 wired-but-broken.

## 4. Fix now (before anything else)

These are verified live, not inferred. Order within the list is severity.

### P0 — data loss, broken core flows, security

| # | Problem | Where | Fix | Effort |
|---|---|---|---|---|
| F-1 ✅ | **Filters: edits never persist and the format is incompatible with ZoneMinder.** _Fixed 2026-08-21 (commit `fix(filters)`): legacy `terms` format round-trips byte-for-byte, actions are first-class columns, preview via `/filters/preview` where the AST allows, unreadable queries are read-only._ `updateFilter` sends `{name, query}`; the field is `query_json`. The dashboard writes `{rules:[…]}`; ZM and zm-api use `{terms:[{attr,op,val,obr,cbr,cnj}],sort_field,sort_asc,limit,skip_locked}`. Both real filters on the dev box (`PurgeWhenFull`, `Update DiskSpace`) load as "no rules". If the PUT bug is fixed naively, saving `PurgeWhenFull` writes an empty rule set with `auto_delete=1, background=1` and `zmfilter.pl` deletes every event. | `src/api/filters.ts:157-175, 206-211`; `src/routes/filters/index.tsx:64-126` | Rebuild the filter model on the backend's first-class columns (`auto_*`, `background`, `concurrent`, `lock_rows`, `execute_interval`, `user_id`) and the legacy `terms` shape for `query_json` (lossless round-trip). Delete the dashboard-private `{rules}` format and the `contains/starts/ends` operators. Until then, disable Save on any filter loaded from the backend. | M |
| F-2 ✅ | **Add Monitor and Clone return 422.** _Fixed 2026-08-21: `normalizeMonitor()` + `toCreatePayload()`; create → clone → delete verified live. Backend side: zm-api#18, #19._ Defaults send `orientation: ROTATE_0` (schema `Rotate0`), `rtsp2_web_type: mse` (`Mse`), omit required `restream`, include unknown keys; Clone re-POSTs the GET body (`deleted: 0` where a boolean is required, raw enum casing). After those, the backend rejects ZoneMinder's own defaults (`brightness=-1`, `storage_id=0`, `max_image_buffer_count=0`). | `src/api/monitors-crud.ts:14-153, 190-200` | Add a `normalizeMonitor()` response→request mapper (also fixes the editor's Orientation / Event Close Mode selects showing the wrong value on every monitor); fix defaults; coerce on clone. Backend ticket BT-02 for canonical casing and BT-20 for the default-value validation. | S (FE) |
| F-3 ✅ | **Zone units toggle corrupts geometry.** _Fixed: coords stay in pixel space whatever `Units` says, rotated cameras use view dimensions, and all four dev-box zones were rewritten to full-frame pixels via the API. Tests assert that Pixels→Percent→Pixels leaves the polygon byte-identical. The motion-threshold panel and writable Type/Units still wait on zm-api#22; `updateZone` sends `{name, polygon}` only and the editor renders the rest read-only rather than pretending._ `convertUnits` rescales the polygon to 0–100 and saves it as `coords`; ZoneMinder stores coords in pixels regardless of `Units`. Monitor 1's only zone on the dev box is now a 0% sliver (motion detection effectively off). The editor also uses un-rotated width/height for ROTATE_90/270 cameras, so vertices get clamped and the overlay is wrong. `PUT /zones/{id}` accepts only `name`,`polygon`, so Type/Units changes are silently dropped while the form shows them editable. | `src/features/zones/ZoneEditor.tsx:110-149`; `src/routes/monitors/$monitorId_.zones.tsx:46-47` | Keep coords in pixel space always; use rotated dimensions; disable Type/Units on edit until BT-05 lands. `Units` stays `Percent` (ZoneMinder's default for the "All" zone; the API cannot change it). | S + data repair |
| F-4 ✅ | **Storage edit / Enabled toggle fail with 405.** _Fixed 2026-08-21: PATCH, errors surfaced, contract test guards the verb._ Wrapper issues PUT; the route is PATCH-only. No `onError`, so the modal just stays open. The unit test asserts the wrong verb. | `src/api/storage.ts:20-25`; `src/api/storage.test.ts:60` | PATCH; add `onError`. | S |
| F-5 ✅ | **Secrets on screen.** _Fixed 2026-08-21: private/password configs masked, source password field masked, committed credential removed._ `ZM_AUTH_HASH_SECRET` (`private=1`) renders in clear; `title={config.value}` puts even `type=password` values in the hover tooltip; the monitor Source password is a plain text input. A real-looking admin password literal is committed in `e2e/fixtures.ts:11-12`. | `src/routes/settings/index.tsx:678`; `src/features/settings/TypedConfigInput.tsx:152-156`; `src/features/monitors/editor/fields.ts:198` | Honour `private`; drop the tooltip; mask the field; remove the fallback credential and fail fast if env is unset; document `TEST_USERNAME`/`TEST_PASSWORD` in `.env.example`. | S |
| F-6 ✅ | **Sessions page writes junk.** `/sessions` is ZM's PHP web-session table (`access` is a Unix timestamp, `data` is serialised PHP). The page labels `access` as a permission bitmask and "Create token" inserts fabricated rows. | `src/routes/settings/sessions.tsx`; `src/api/sessions.ts` | _Fixed 2026-08-21: page, API wrapper, test and nav entry removed_ — the REST API is sessionless; long-lived API keys are a backend feature (zm-api#27). | S |
| F-7 ✅ | **No deployment path.** _Fixed 2026-08-21: Dockerfile + nginx/Caddy + runtime API base + docs/DEPLOYMENT.md; image smoke-tested in CI._ No Dockerfile, no proxy sample, no `base`, API prefix is a build-time constant, nothing documents SPA fallback + `/api` proxy + WebSocket upgrade for `/api/v3/live/*/webrtc/ws`. | repo root; `vite.config.ts`; `src/api/client.ts:4` | Multi-stage Dockerfile → nginx; sample nginx and Caddy configs; `VITE_BASE` + runtime-configurable API base (`/config.json` or `window.__ENV__`); README "Production" section. | M |
| F-8 ✅ | **No CI, lint red.** _Fixed 2026-08-21: ci.yml with blocking lint, tests + coverage thresholds, i18n check, build, audit, container smoke test; lint 0/0._ Only the CLA workflow exists; `main` has 34 lint errors / 24 warnings; CONTRIBUTING promises gates that do not run. | `.github/workflows/`; `eslint` output | `ci.yml`: `npm ci`, `tsc -b`, lint, `vitest run --coverage` (thresholds now configured), build, `npm audit --omit=dev`. Fix the 34 errors (7 `set-state-in-effect`, 8 `react-hooks/refs` in `StreamCell`, 14 `only-export-components`, 3 unused vars, 1 false-positive on Playwright `use`). | S + M |

### P1 — wrong every day

| # | Problem | Where | Effort |
|---|---|---|---|
| F-9 ✅ | _Fixed on the backend and consumed here._ **Event timestamps displayed ≈10 h ahead** (zm_api stamps server-local `DATETIME` values with `Z`; logs and monitor-status are correct UTC). Knock-ons: Montage Review shows "NO EVENT" in every cell, the Events "last hour" bound disagrees with the console, the date picker defaults to the UTC date. Root cause was backend (zm-api#16, now serving true UTC — verified against the wall clock), so no client-side offset hack was needed. `useDateTimeFormat` reads `GET /system/locale` (zm-api#33) for the server zone and ZoneMinder's three format patterns, which is the W7 formatter. | `src/routes/events/index.tsx:78-80, 667, 779-784`; `src/features/montagereview/useReviewEvents.ts` | S (FE) |
| F-10 ✅ | _Fixed (ZoneMinder scale end to end; server `>=` semantics labelled honestly; zm-api#21 for the rest)._ Logs severity labels off by one (live: `0=INF, -1=WAR, -2=ERR`; UI says `-1=ERROR, 0=WARNING, 1=INFO`) and the "Errors only / Info+ / Debug+" tiers return the wrong rows because the backend `level` is a numeric `>=` bound. Two tests enshrine the wrong map. | `src/api/logs.ts:45-64`; `src/features/logs/filter.ts:68-80`; `src/routes/logs/index.tsx:73-79` | S (+BT-04) |
| F-11 ✅ | _Fixed: time-bounded neighbour queries, verified live._ Event detail Prev/Next only works for the oldest 100 events of a monitor (page 1, id asc, no page targeting). | `src/routes/events/$eventId.tsx:136-156` | S |
| F-12 ✅ | _Fixed._ Reports chart sums to zero: `length` arrives as a decimal string and `Number.isFinite` rejects it. Same stale `ZmEvent.length: number` type hides it elsewhere. | `src/features/reports/bucketEventsByHour.ts:41`; `src/types/index.ts:214` | S |
| F-13 ✅ | _Fixed: client-side cause filter, `?archived=`, typed sort + headers, page size from `ZM_WEB_EVENTS_PER_PAGE`._ Events Cause filter is a no-op (not a backend param, not filtered client-side); `?archived=true` from Audit is parsed then ignored; `EventQueryParams.sort` advertises values the backend 400s on. | `src/routes/events/index.tsx:117, 159, 184-203`; `src/api/events.ts:24-27` | S |
| F-14 ✅ | _Fixed._ HLS `stop()`/unmount sends `DELETE /live/{id}/stop`, killing the backend session for every other viewer of that monitor (WebRTC deliberately never does). | `src/hooks/useHlsStream.ts:45, 172` | S |
| F-15 ✅ | _Fixed (reconnect, bounded retries, HLS fallback, authed stream calls, visibility pause)._ WebRTC ICE `failed`/`disconnected` never reconnects (only WS close triggers retry); `reconnectAttempt` resets on every `onopen`, so an accept-then-close backend loops at 1 s forever; HLS fatal network error retries forever with no backoff. | `src/streaming/webrtcManager.ts:193-201, 243-250`; `useHlsStream.ts:97-100` | S |
| F-16 ✅ | _Fixed (orientation, captions, live classic montage, gridstack-compatible layouts)._ Classic Watch ignores orientation (3 of 4 dev-box cameras render sideways); modern montage cells carry no name; classic montage is snapshots not live; existing gridstack saved layouts are hidden and new saves use a format legacy rejects. | `MonitorWatchClassic.tsx:180-195`; `routes/montage/index.tsx:358-365`; `MontageClassicGrid.tsx:163-169`; `SavedLayoutsMenu.tsx:26-79` | S / S / S / M |
| F-17 ✅ | _Fixed: pages through all events._ Montage Review fetches 500 events per monitor with no sort or paging; busy cameras and the 30-day window drop events silently. | `src/features/montagereview/useReviewEvents.ts:20-37` | S |
| F-18 ✅ | _Fixed: fields disabled with reason until zm-api#23._ User edit sends `password/name/phone/perms` that `UpdateUserRequest` (`email`,`enabled`) drops; UI reports success. Disable those fields with a reason until BT-06. | `src/api/users.ts:54-68`; `src/routes/settings/users.tsx:448-455` | S |
| F-19 ✅ | Monitor editor field types — _fixed 2026-08-21 with F-2 (bitmask select, phantom keys removed, `method` select). Backend rejects `save_jpe_gs` 2/3: zm-api#39._ | `src/features/monitors/editor/fields.ts:190-191, 237, 274, 311` | S |
| F-20 ✅ | _All three closed._ ~~Rotate Logs posts to `/system/log_rotate`~~; ~~logout wrapper uses POST and is never called~~ (now `GET /auth/logout`); ~~Start/Stop/Restart have no confirmation~~ — system actions on `/settings` run through `ConfirmAction` in `useSettingsOptionsPage`, and `/settings/state` apply and delete each go through a `ConfirmDialog`. | `src/api/system.ts:98-100`; `src/api/auth.ts:22-30`; `src/routes/settings/index.tsx:488-560` | S |
| F-21 ✅ | _Fixed: root ErrorBoundary, router error/404 inside the shell, QueryState, backend banner, no 4xx retries._ Backend-down renders as "No events found" / "No monitors configured" on 21 of 24 routes; no error boundary, no router `errorComponent`/`notFoundComponent`; `retry: 1` retries 4xx. | `src/main.tsx:15-25`; every route | M |
| F-22 ✅ | _Fixed: viewport × foreground × budget gating (`maxLiveTiles`, default 12), live by default per decision 7._ Console opens a WebRTC session per enabled monitor by default with no viewport gating (`useInViewport` exists, only `MonitorPreview` uses it). | `src/routes/index.tsx:71`; `src/components/common/StreamCell.tsx:170-178` | M |
| F-23 ◐ | _Referrer meta added, audit 0, devtools moved; refresh token stays in localStorage (the persistence e2e asserts it; revisit with zm-api#34)._ Both JWTs in `localStorage`; token in `?token=` on `<img>`, download links, Safari HLS and WS (lands in proxy logs and browser history); `npm audit --omit=dev` has 1 critical + 5 high (devtools declared as prod deps; `motion` unused). | `src/stores/auth.ts:160-167`; `package.json` | S now (audit fix, referrer meta, devtools→dev) / M (blob thumbnails, media tokens BT-24) |
| F-24 ✅ | _Fixed: accessible dialog with focus trap (wave 1), mobile drawer (wave 4), and in wave 5 a semantic light+dark token layer, every text/surface pair at AA with a stylesheet-parsing contrast test, one focus-visible ring, and prefers-reduced-motion._ Shared `Modal`/`ConfirmDialog` has no `role="dialog"`, `aria-modal`, focus trap or focus restore; zero `tabIndex`/`.focus()` in 26k LOC; modern shell has no mobile layout (fixed sidebar, page scrolls sideways at 390 px); contrast failures on `text-dim` (2.4:1) and `text-muted` on 11 px labels. | `src/components/common/Modal.tsx`; `src/skins/modern/Shell.tsx`; `src/index.css` | M |

| F-25 ✅ | _Fixed._ Montage Review pinned the playhead to the *old* range's edge when the new window did not overlap it: `applyRange` set the range and then the playhead, and the second call clamped against bounds React had not committed. `setRange(start, end, playhead?)` now does both in one call, clamping against the bounds being set. | `src/features/montagereview/useReviewClock.ts:45`; regression tests in `useReviewClock.test.ts` and `useMontageReviewPage.extra.test.ts` | S |

## 5. Skin direction

**Decided 2026-08-21: skins become real skins.** Implemented foundation (see `src/skins/README.md`): a skin is a self-contained package — its own shell, one lazy page component per route key auto-discovered from `pages/*.tsx`, its own token root class — registered once in `src/skins/registry.ts`. Routes are six-line lookups (`<SkinPage page="events.list" />`); all data, state and handlers live in `src/features/<feature>/use<Page>Page.ts` hooks shared by every skin; a page a skin has not implemented renders the fallback skin's page wrapped in `data-skin-fallback` with a dev warning, and `src/skins/registry.test.ts` keeps an explicit allow-list of borrowed pages so "white repaint" is visible and only shrinks on purpose. The route migration ran the same day; the classic rebuild of the six core pages is Phase 3 work and now has a place to land.

**Done 2026-08-22 (wave 5):** the token layer is semantic (`--bg/--surface/--fg/--accent/--ok/--warn/--danger` + ZM status aliases) and bound per skin *and* per colour scheme: Mission Control now has a **light theme** as well as dark, chosen by `useUiStore.theme` (`system|light|dark`, persisted, stamped as `data-theme` with an inline pre-paint bootstrap); classic stays light-only by design. `src/lib/contrast.test.ts` parses the real stylesheet and asserts every foreground×surface and intent×surface pair at AA (it reproduces the four review failures first, then requires them fixed) — two further failures it caught (white on emerald-600, white on crimson/80) are fixed too. Shared primitives (`Button`, `TextField`, `Select`, `Textarea`, `Checkbox`, `Badge`, `Chip`) live in `src/components/common` and are adopted in the shells and dialogs; pages adopt them next.

**Done 2026-08-22 (wave 7): the modern skin's information architecture, not just its palette.** The token retune that landed with wave 5 changed how the app looked and nothing about where the space went, which is a repaint, not a redesign. `docs/DESIGN.md` now carries the structural rules and the two highest-traffic pages are rebuilt around them:

- `ModernShell` is a **fixed frame** — `h-screen`, content column exactly one viewport, pages scroll inside their own region. That is what every `overflow-auto` main in the codebase already assumed.
- **Console** is the wall. One 44 px status line carries the readings, the running state and the thumbnail protocol; daemon detail and the seven filter chips are behind disclosures; the cameras fill the frame with no panel, no page padding and no nine-tile cap, with recent events in a collapsible rail. `packWall` (`src/features/console/layout.ts`) picks the row count that makes the smallest camera largest inside the measured box.
- **Events** is the table. One query line (name, monitor, archive state, Filters with an active count), rows filling the remaining height under a pinned header, totals and pager in a status bar.
- The **header** loses its four-reading telemetry strip and its always-green "Connected" badge — system readings belong to the console, not above every page — and the **sidebar's** sixteen equal links become Watch / Investigate / Configure.
- Colour is back to meaning state: the tile keeps it for lens, live mark, alarm border and an fps that has fallen behind; the sparkline, the 1H/24H/7D counters and the hover glow lose it. The pinging LIVE pill on every tile is one dot.
- A real bug fell out of it: the console held the filter result in state seeded from an empty monitor list, so with the bar behind a disclosure the wall came up empty. The filter is now a headless hook (`useMonitorFilter`) both the wall and the bar read.

**Done 2026-08-22 (wave 8): the pass finished, and the skin got its name.** All 23 modern pages and the shared feature components now follow the structural rules; "Mission Control" is renamed **Modern** everywhere (id, registry, picker, docs), which is what the skin had actually become. Four things fell out of finishing it:

- **Video fits its frame, in every aspect ratio.** Portrait cameras were laid out full-width on Watch, Cycle and the monitors list, so the bottom of the picture sat below the fold with nothing to scroll. `useStageFit` measures the available box and `stageFitStyle` fits to width or height by the camera's own ratio.
- **Event playback fits the page and pinches to zoom** (`usePinchZoom`: two-finger pinch, trackpad pinch, drag to pan, double-click to reset), shared with the live stage on Watch, which also gained a volume slider.
- **Rotated cameras play upright.** Chromium already applies the mp4 rotation tag, so the fix was to trust the decoded dimensions rather than re-rotate; only the poster still needs an explicitly rotated `<img>`.
- The README screenshots are regenerated from a committed script (`npm run screenshots`) with video blurred in-page, so they can be refreshed instead of re-staged by hand.

**Recommendation (unchanged): keep one codebase, replace "Mission Control" with a neutral light + dark token system, and rebuild the classic skin as a true legacy layout on the six pages operators live in (Console, Events, Event view, Watch, Montage/Cycle/Review, Options).** Do not ship classic-only, and do not keep polishing the cyberpunk look.

Why not classic-only for v1: classic is not a second product. The whole classic shell is 167 lines plus five tables; the other 17 routes render the modern panels on a white background. "Nearly identical to legacy" is L-sized work per page whatever happens to modern, so dropping modern saves almost nothing — and modern is where the working functionality lives (live thumbnails, rotation, column chooser, zone editor, mosaic).

Why not keep Mission Control: judged as an eight-hours-a-day tool it is dark-only with no theme state at all, uses 10 px uppercase mono labels for data (264 `font-mono`), has a secondary text colour at ≈2.4:1 contrast used 36 times, spends colour decoratively (a storage tile is green at 72% used while the header shows the same value neutral), shows 3.5 events per screen on the highest-traffic page, and has no mobile layout. None of that is polish; it is the theme's premise.

What it costs:
- **Tokens + primitives (M, ≈4 days):** a semantic token layer (`--bg/--surface/--fg/--muted/--accent/--ok/--warn/--danger`) with light and dark values; a codemod over the 635 `cyan*` class references in 71 files; shared `Button`, `Input`, `Select`, `Badge`, `Dialog` (built on `<dialog>` or a focus trap), `Table`, `QueryState`. This also fixes the a11y findings in one place. Today 189 `<button>`, 76 `<input>` and 32 `<select>` are styled inline.
- **Classic primitives (S–M):** flat Bootstrap-style table/form/filter-row/button components, Material Symbols for the nav (legacy's icon set), striped rows, `#337ab7` links, so classic pages stop leaking cyan pills and rounded cards.
- **Classic rebuild of the six pages (L, ≈12–15 days):** Console with checkbox column + toolbar + filter-input row + fps line; Events with the legacy filter form and bootstrap-table toolbar/footer; Event view with the dark control bar + full-width player + frames/stats; Watch with action row → stage (+PTZ) → full-width events table; Montage/Cycle/Review with Width/Height/Scale and the left monitor list; Options with the left tab rail. The remaining classic routes (Groups, Reports, Servers, Storage, PTZ, Users) can stay "neutral on white" — the legacy pages they replace are plain tables opened once a month.
- **Mobile drawer for the modern shell (S–M).**

Architecture rule that makes two skins sustainable: two *layouts* on one token and primitive system, never two visual languages. Route bodies dispatch on `skin` to a layout; data hooks and feature logic stay shared (the `src/features/` pattern already intends this).

## 6. Workstreams

### W1 — API contract layer (stops the next F-4 from shipping)

- ✅ **Done 2026-08-23.** `npm run types:generate` emits `src/types/api.generated.ts` from the tracked snapshot, and `src/types/api.contract.test-d.ts` asserts the hand-written shapes against it **at compile time** — a field whose declared type stops matching is a `tsc -b` error naming the field, at no runtime cost. Verified to fail by re-introducing F-12's bug (`ZmEvent.length` as `number`), which it caught.

  Two things this turned up. The drift the row was written for is **already gone**: comparing every declared field of `Monitor`, `ZmEvent` and `User` against the spec found *zero* type mismatches, so the value here is preventing the next one, not fixing the last one. And zm-api's spec ships **duplicate `operationId`s** — `list_models`, `create_model`, `get_model`, `delete_model`, `update_model`, `update_state` are each declared twice with different shapes — which makes the generated `paths`/`operations` blocks uncompilable; `scripts/generate-api-types.mjs` strips them and says why. That is zm-api#32 (spec hygiene) with a concrete reproduction.

  Original text: generate types from the OpenAPI document (`openapi-typescript`); replace the hand-written `src/types/index.ts` shapes that drifted (`Monitor.enabled`, `ZmEvent.length`, `ServerStats`, `MonitorRuntimeStatus`, `SystemStatusResponse.daemons`, `Control` missing 45 range fields, `ZmConfig` missing `pattern/format`, `UserClaims` missing `perms`, `EventVideoInfo.in_progress`).
- One contract test that loads the OpenAPI JSON and asserts, for every `src/api/*` wrapper: method + path exist; query params are declared; every select option in `fields.ts` is a member of its enum; every `fields.ts` key exists in `UpdateMonitorRequest`. This single test would have caught F-2, F-4, F-10, F-13, F-19, F-20.
- Response normalisers for the two enum vocabularies on monitors until BT-02 lands.
- Shared, schema-validated MSW fixtures (`makeMonitor()`, `makeEvent()` with string `length`, 0/1 ints, full required fields) replacing the 82 ad-hoc `setupServer()` blocks.

### W2 — Permission model

The JWT already carries `perms: {stream, events, control, monitors, groups, devices, snapshots, system}` with `None|View|Edit`. Add `perms` to `UserClaims`, a `usePerms()` selector, a `<RequirePerm feature level>` route guard (`beforeLoad`, not a `useEffect`), nav filtering in both shells, and read-only modes on every edit surface. This closes ≈15 "no gating" items across Console, Watch, Events, Groups, Options, Users, Servers, Storage, Logs, Run State, Montage, Review. Handle 403 distinctly from network errors.

### W3 — Reliability

Root `ErrorBoundary` + router `defaultErrorComponent`/`defaultNotFoundComponent` in both skins; `QueryCache` error subscriber driving a global "backend unreachable" banner; a `<QueryState isLoading isError onRetry>` wrapper used by every route; `retry` predicate that skips 4xx; `onError` toasts on every mutation (today only `state.tsx` and `MonitorEditor` surface errors); router navigation instead of `window.location.href` (three sites); only clear auth on 401/403 from `/auth/refresh`, back off otherwise; `requestFullscreen` feature detection (sync TypeError on iPhone); `visibilitychange` refresh-if-due.

### W4 — Streaming

F-14/F-15 above; pong deadline on keepalive; `visibilitychange` pause for backgrounded walls; HLS `start()` guard while connected (leaks a second `Hls`); Safari native-HLS token refresh and listener cleanup; streaming fetches through `authedFetch` (401 → refresh → retry like everything else); progressive-MP4 playback captures a 600 s token once (BT-24 for media tokens, or switch to HLS for long events); viewport-gated console tiles with a concurrency cap, snapshots by default with opt-in live; automatic HLS fallback when WebRTC ICE fails (no TURN story today); a shared `useMonitorStatuses()` polling `/monitor-status` at ≈5 s that feeds Console lens/pills/fps/bandwidth, Watch overlay, Montage captions, Monitors list.

### W5 — Performance & bundle

Route-level lazy loading (`*.lazy.tsx`), dynamic `import('hls.js')` (532 kB currently shipped to the login page), `manualChunks` for react/tanstack/hls, a size budget in CI; `staleTime`/interval review on the console's 8 queries (≈28 req/min baseline) and the 1000-event sparkline pull (BT-18 histogram endpoint); monitor list caps (100/50/24) replaced by paging or "load all" (API allows 1000); `useAuthStore` selectors (34 unselected call sites re-render on every refresh); header clock re-render isolation.

### W6 — Security & deployment

F-5, F-7, F-23 above; `<meta name="referrer" content="no-referrer">`; self-host fonts (air-gapped CCTV LANs; also needed for any CSP); CSP sample in the nginx config; remove `motion`; devtools to `devDependencies`; `npm audit fix`; Dependabot; `engines` + `.nvmrc`; document the TURN/STUN story; `beforeLoad` auth guard; consider sessionStorage for the refresh token now and an httpOnly cookie mode when zm-api offers one.

### W7 — Time, locale, config consumption

Central date/time formatter honouring `ZM_DATE_FORMAT_PATTERN` / `ZM_DATETIME_FORMAT_PATTERN` / `ZM_TIME_FORMAT_PATTERN` and a server timezone (BT-23), with the viewer's locale (header clock hard-codes `en-US`); the F-9 workaround lives here. Consume the `ZM_WEB_*` rows the dashboard already edits but never reads: `EVENTS_PER_PAGE`, `EVENT_SORT_FIELD/ORDER`, `LIST_THUMBS` + sizes, `ID_ON_CONSOLE`, `HOMEVIEW`, `POPUP_ON_ALARM` / `SOUND_ON_ALARM` / `ALARM_SOUND` (driven by `/monitor-status`), `TITLE`/`TITLE_PREFIX`/`CONSOLE_BANNER`, `SHOW_SERVER_STATS`, `OPT_CONTROL` / `OPT_X10` / `FEATURES_SNAPSHOTS` gates, `USER_SELF_EDIT`, `CHECK_FOR_UPDATES` + `ZM_DYN_*`. Set `document.title` per route. **Decided 2026-08-21: string extraction ships in 1.0.** Foundation in place (see `docs/I18N.md`): i18next + react-i18next with English-text keys, `npm run i18n:extract` / `i18n:check` (CI gate), lazy per-language catalogues, a seeder that copies exact-match translations from ZoneMinder's 27 `web/lang/*.php` files, and a language picker. Direction: `applyDirection()` sets `<html dir lang>`; layout uses logical CSS only (`scripts/codemod-logical-css.mjs` rewrites physical utilities), directional icons carry `rtl:-scale-x-100`, and physical media (video, montage wall, timelines, PTZ pad, zone polygons, charts) sits in `dir="ltr"`. Hebrew, Arabic and Persian are all RTL and all three now have catalogues — Arabic and Persian were offered in the picker with no file behind them until a catalogue test caught it.

**i18n status (2026-08-22).** Extraction rewrites all 26 catalogues, not just `en`, and `i18n:check` diffs the whole directory; before that the others had drifted 720 keys behind the UI. Seeding from ZoneMinder was reworked (trailing-punctuation-insensitive matching, abbreviation rejection) and went from ~2% to the ceiling: ZoneMinder ships **757** strings, this UI has **1,739**, and only **208 (12%)** overlap — no importer does better, and the rest needs translators. Each catalogue carries exactly its language's CLDR plural categories, and `src/i18n/catalogues.test.ts` guards servable languages, key parity, placeholder and `<Trans>`-index integrity, and those plural categories. The files are deliberately in the shape a git-backed translation platform reads without a reformat (`docs/I18N.md` records the properties and the two settings that must match); adopting one is the open decision. Vertical writing modes are an explicit non-goal for UI chrome (no ZoneMinder locale uses one); logical properties keep block/inline axes correct if one ever does, and physical media stays horizontal regardless.

### W8 — URL compatibility and keyboard

A `view=` compatibility router in `__root.tsx` mapping `?view=watch&mid=`, `?view=event&eid=` (emailed links, `%EPS%`), `?view=events&filter[…]`, `?view=montage&group=`, `?view=montagereview&MonitorId&minTime&maxTime`, `?view=cycle&mid=`, `?view=monitor&mid=`, `?view=zones&mid=`, `?view=options&tab=`, `?view=filter&Id=`, `?view=log|groups|reports|report_event_audit`, `?view=user&uid=`. Half a day; it is the difference between "replacement" and "second UI" for anyone with bookmarks. Event page shortcuts: ←/→ prev/next, Space play/pause, Delete, ↓ tag input. Put page state (page, sort, filters, selected filter id) in the URL everywhere.

### W9 — Feature parity build-out (frontend-only, backend already supports)

Ordered by daily use. Effort is per area, after W1–W3 are in place.

> **Re-verification, 2026-08-23 — this table is stale and badly overstates the remaining work.** Every area below was driven in a browser: first against the live dev box (ZM 1.39.16 / zm-api on `.45`), and after that box's API died mid-session, against the hermetic seeded stack. Static grep was tried first and contradicted itself in both directions within one pass, so **only in-browser observation is recorded here**.
>
> **Verified built** (budgeted days in brackets):
>
> | Area | | What is there |
> |---|---|---|
> | Events list | 8 d | Bulk View / Download / Edit / Archive / Unarchive / Delete; sort on 9 fields; column chooser (16); CSV export; refresh; pager with jump-to-page; tri-state archive filter; card/table toggle |
> | Filters | 6 d | Both real dev-box filters load **with their rules** — the F-1 symptom is gone. Condition builder, first-class actions, Sort by / direction / Limit / Skip locked / Execute interval, Preview, List matches, Export matches, Save As, Reset, Debug |
> | Watch / PTZ | 6 d | 8-way D-pad, Home, zoom (Wider/Near/Closer/Far), **preset slots with their names** from `/control_presets`, save/clear preset, Scale select, Stream/Stills, Force + Cancel Alarm, Download Image, fullscreen, WebRTC/HLS, function buttons, Details/Status/Motion-zones/Recent-events panels |
> | Montage Review | 5 d | 0.25×–16× speeds, Fit, zoom in/out, pan earlier/later, 1 h / 8 h / 24 h ranges, per-monitor filter, All events, Live |
> | Montage | 5 d | Display, Layout, split/remove tile, fullscreen, WebRTC/HLS, Restart |
> | Options | 5 d | Category tab rail with counts, per-row reset-to-default, help/prompt text, daemon control, Start/Stop/Restart/Rotate Logs, Appearance (skin, theme, language) |
> | Users | 3 d | Add / Edit / Delete, bulk delete, Export CSV + JSON |
> | Servers / Storage | 3 d | Servers: Register / Edit / Delete / Details with live CPU, Load, Free mem, Free swap columns. Storage: Add / Edit / Delete, Disk space, Events, Enabled |
> | Logs | 2 d | Level filters with live counts, Clear Logs, column chooser, CSV download, paging, refresh |
> | Audit | 3 d | The legacy gap semantic — Events / FirstEvent / LastEvent / MinGap / MaxGap / MissingFiles / ZeroSize / Server, monitor filter, refresh |
> | Cycle | 2 d | 5/10/20/30/60 s intervals, Stills toggle, prev/next monitor, pause, filter bar |
> | PTZ control profiles | 4 d | The full protocol list with Add profile |
> | Zones | 3 d | Zone list per monitor with New; editor reachable |
>
> That is **55 of the 75–85 budgeted days already spent.** The estimate below was written before the work was done and has not been revised since.
>
> **What the pass found open, and what was done about it:**
>
> - ✅ **Watch had no monitor navigation** — moving between cameras meant going back to the console. Fixed: `useWatchPage` exposes `siblings`/`prevMonitorId`/`nextMonitorId` off the shared `['monitors']` query; modern renders wrapping prev/next links with an `n/m` position, classic gets the legacy monitor dropdown in its action row. Verified in a browser (9002 → 9003).
> - ✅ **Two event timestamps bypassed the W7 formatter** — the modern Watch's Recent Events and the filter Matches preview called `toLocaleString()` directly, so the same event showed a different time there than on the Events list, ignoring ZoneMinder's format patterns and the server zone. Both now use `useDateTimeFormat`.
> - ✅ **Classic events table formatting** (2026-08-23). Diffed against 1.39.16: the 18 columns and their order already matched, but `DiskSpace` used the house `formatBytes` (`548 MB`) instead of ZoneMinder's `human_filesize` (`548.00MB`), and timestamps rendered in the viewer's locale (`Aug 23, 2026, 01:30:06`) where legacy renders `2026-08-23 10:59:17`. `useLegacyDateTimeFormat` now supplies ZoneMinder's patterns as the classic fallback — a pattern configured on the server still wins, and the modern skin keeps its locale-aware default. Monitor and storage names showing as `Monitor 1` / `1` turned out to be rate-limiting symptoms (zm-api#70), not lookup bugs.
> - Not a gap after all: **Watch's events panel.** Classic already has the full paginated `ClassicEventsTable` with a pager; modern shows recent events plus a "View all" deep link into the filtered events page, which is the right call for that layout.
> **The rest of the table, measured the same way — all built:**
>
> | Area | | What is there |
> |---|---|---|
> | Console (classic) | 5 d | Checkbox column, Add / Clone / Edit / Delete / Select toolbar, Scan Network, Zones / Server / Storage columns, Hour / Day / Week / Month event counts, column chooser, Export, Refresh, per-field filter clears, Sort + Reset sort order |
> | Event detail | 5 d | Archive, Edit, Delete, prev/next event, prev/next frame, Back/Forward 10 s, playback-speed and replay-mode selects, Scale, Show Zones, Stats, tag editor |
> | Monitor editor | 8 d | Nine legacy tabs; source-type-dependent fields incl. Decoder + hwaccel + device, target colourspace, deinterlacing, method, orientation, resolution preset, the four image adjustments, linked monitors, group membership |
> | Groups / Reports | 2 d | Groups: add / edit / delete with member counts. Reports: table with Filter / Interval / Range, new, delete |
>
> **Conclusion: every W9 area is substantially built.** Two genuine gaps came out of the whole pass, both now fixed (above). The 75–85 day Phase 3 estimate is spent; what remains for 1.0 is Section 10's release criteria, not W9 feature work.
>
> Backend findings from this pass are filed, not worked around: the duplicate `operationId`s as a reproduction on **zm-api#32**, and the login field rename as **zm-api#65**.
>
> One environment finding worth keeping: the dev box's zm-api (`.45:8080`) went down mid-session and stayed down for about an hour. (An apparent login-contract change was also recorded here and turned out to be my own bad probe — see zm-api#65, withdrawn.)

| Area | Work (all FE-possible today) | Effort |
|---|---|---|
| Events list | Server-side sort on the 8 supported fields + headers in both skins; page-size selector (`ZM_WEB_EVENTS_PER_PAGE`); legacy filter form (Group via `/groups-monitors`, Start ≤, real datetime lower bound — today's date-only input is pinned to UTC midnight); Bulk View / Edit (name, cause, notes, archived) / Download; columns End, Emailed, Storage name, Thumbnail (classic); cell deep-links; toolbar Refresh/Timeline/fullscreen/Export-visible-CSV; term persistence; server-side Notes/Tags via `/events-tags?event_id` until BT-03 | 8 d |
| Event detail | Archive/Unarchive, Edit form, playback rate 1/4×–16×, Frames table view, Montage Review deep link, EventData table (`/event-data?event_id=`), per-frame score histogram from frames already fetched, Storage/Path/Emailed rows, tag-and-next, classic layout | 5 d |
| Filters | F-1 rebuild; 16 more attributes from `FilterField`; Sort by / Asc / Limit / Skip locked / Run as; Unarchive / Update-disk-space / Upload actions; storage picker for copy/move; View Matches → Montage Review; Export matches (CSV of preview); Save As / Reset; `POST /filters/preview` for List Matches and Execute (replaces the client evaluator's 200-event replay; fix the evaluator's date comparisons until then); Debug shows the backend `filter` AST; classic single-form layout | 6 d |
| Monitor editor | F-2/F-19; type-dependent Source widgets incl. Local/V4L (`device`,`channel`,`format`,`palette`,`v4l_*`), `decoder` + hwaccel, `colours`, `rtsp_describe`, `sub_path`, image adjustments; `method`/`deinterlacing`/`default_rate`/`default_scale`/`storage_id`/`video_writer`/`return_location` as proper selects (`/storage`, `/control_presets`); General relationship fields: Manufacturer/Model with "enter new" (`/manufacturers`, `/models`), Groups multi-select (`/groups-monitors`), Linked monitors, Server, Decoding enabled, Refresh; Viewing: `rtsp2_web_type`, `default_codec`, `janus_profile_override` (load-bearing for Safari), `rtsp_user`, `janus_rtsp_session_timeout`; ONVIF: `onvif_events_path`, `onvif_alarm_text`, `soap_wsa_compl`; Misc: `min_section_length`, `section_length_warn`, `frame_skip`, `motion_frame_skip`, `fps_report_interval`, `signal_check_*`, `exif`, `startup_delay`, colour picker; validation; Save-and-Close / Delete / Watch / Zones in the rail; Control tab LIST link; classic form layout | 8 d |
| Add / Clone / Discover / Presets | F-2; ONVIF discovery wizard on `POST /discovery/probe` + `/inspect` (one-shot `/onboard` where the backend has it) and a Scan Network button on Console; monitor-presets picker (`/monitor_presets`); all source types in the Add dialog | 4 d |
| Console | Runtime status via `useMonitorStatuses` (lens, pills, Function fps/bandwidth, footer totals); classic checkbox column + Add/Clone/Edit/Delete/Select-bulk toolbar; Zones/Server/Storage/Manufacturer/Model columns; count deep-links; bootstrap-table toolbar (Refresh, columns, export, search, page size); filter bar parity (Name/Source regex, runtime Status, per-field clear, collapse); drag-reorder with optimistic update; remove the 9-monitor cap | 5 d |
| Watch / PTZ | ~~Force Alarm in modern~~; ~~F-16 orientation~~; ~~State/FPS overlay~~; ~~Scale + Width/Height~~; ~~Stream/Stills toggle + Download Image~~; cycle sidebar / monitor nav; full paginated events table (reuse `ClassicEventsTable`); ~~pan/zoom~~ (digital zoom on the received picture via `usePinchZoom`, shared with event playback); ~~volume slider~~; protocol switch after auto-start; PTZ preset labels (`/control_presets`), command error toasts, speed ranges from capabilities, click-to-centre via `moveRelative`; capability request gated on `controllable`; classic layout | 6 d |
| Montage | F-16 captions + live classic + layout format compatibility (read gridstack, write a format legacy accepts or keep the tree in `user_preferences`); Auto preset on fresh install; status-position and ratio selectors; Show Zones overlay (`/monitors/{id}/zones`); classic Edit-Layout mode; website monitors as iframes; fullscreen/protocol/restart in classic; remove the 50 cap | 5 d |
| Montage Review | F-17 paging + sort; Archived / custom datetime filters (tags/notes after BT-03); pan / zoom / Fit; scale slider; full speed list; consistent in-progress handling; `minTime/maxTime/MonitorId` URL params; classic layout; hover tooltip, double-click → Watch, `web_colour` tint | 5 d |
| Cycle | Classic layout (left monitor list, Width/Height/Scale, `<< \|\| \|> >>`); filter bar; Stream/Stills toggle; `?mid=` deep link; persist interval/position; refetch monitors | 2 d |
| Zones | F-3; Area column (px/%) + out-of-bounds badge; Mark checkboxes + bulk delete; points table with X/Y inputs; self-intersection warning; full-frame default; motion-settings panel once BT-05 lands; permission gate; classic list | 3 d (+3 after BT-05) |
| Options | F-5; classic `OptionsLayout` with the left tab rail (minus the three bandwidth tabs, `hidden`, `dynamic`); `x10` gated on `OPT_X10`; `Prompt` text per row; Pattern validation (translate the Perl regex); reset-to-default; "Save all dirty rows"; daemon control by `id`; Versions tab with `db_version`; Privacy consent on first run when `SHOW_PRIVACY` | 5 d |
| Users | F-18; list columns Control/Groups/Snapshots/Devices; System-permission gating + self-edit mode; group matrix tree; bulk delete; export; username pattern; search across pages | 3 d (+2 after BT-06) |
| Servers / Storage | Edit UI (`updateServer` exists); live stats from `/server-stats` (fix wrapper shape); `NotRunning` status; monitors-per-server; Storage Scheme/Server/Url fields (requests already accept them), delete guard via `/filters/preview` on `storage_id`, Events deep-link, protect `Default` | 3 d (+2 after BT-07/08) |
| Run State / header | Confirms on Start/Stop/Restart; one mechanism (header badge opens the state chooser like legacy); `updateState` rename; reachable from classic | 1 d |
| Logs | F-10; page-size selector; jump-to-page; auto-refresh toggle; row tinting by severity; component list from a large sample; label page-local search honestly until BT-04/14 | 2 d |
| Audit | Rewrite to the legacy semantic: time-window picker (default now-2h→now-1h), monitor filter bar (reuse `MonitorFilterBar`), per-monitor Events / First / Last / MinGap / MaxGap computed from `/events` paged per monitor, Server column, deep-links; MissingFiles/ZeroSize after BT-18; render errors | 3 d |
| PTZ control profiles | Full Add/Edit form (10 tabs, ≈95 fields; `Create/UpdateControlRequest` cover them); link from Sidebar, classic Options→Control, and the editor's Control tab; Protocol column, sort, delete guard listing referencing monitors | 4 d |
| Groups / Reports | Groups: disable the parent select on edit until BT-11, permission gate, classic table, monitors column; Reports: bootstrap-table toolbar, pagination, chart on `/filters/preview` instead of the newest-500 replay, description after BT-12 | 2 d |
| Login / auth | Redirect back to the requested URL after login; session-expired message; `LoginResponse` "Code" branch; remember-me per `ZM_OPT_USE_REMEMBER_ME`; user menu with self-edit (`USER_SELF_EDIT`) + logout calling `GET /auth/logout`; version from `package.json` | 1.5 d |
| Frames / Stats pages | `?view=frames` table (metadata from `/frames?event_id=`; images after BT-09); `?view=stats` per-frame zone stats from `/stats` (client-filtered until it grows params) | 2 d |

Deliberately out of scope: bandwidth profiles (the stub "High" chip is gone from the classic stat bar), **X10 devices (dropped 2026-08-21)**, donate modal, 1.39-only Roles / Menu / Encoder Templates (backend has none of them).

## 7. Backend tickets for zm-api

- ~~**#65 — login request fields renamed**~~ **(filed and withdrawn 2026-08-23; my error, not the API's).** I probed `/auth/login` by hand with `user`/`pass`, got a 422 naming `username`, and called it a breaking change without checking what this client sends. `LoginRequest` has always sent `username`/`password`, and both dev boxes accept it. Recorded here because the plan cites zm-api issues as evidence, and a withdrawn one should not quietly disappear.
- **#70 — the rate limiter allows about one request per four seconds, so no page can load** (filed 2026-08-23). Measured on the reference box: after 150 s of quiet the *second* request 429s, and authenticated requests fare no better — the call straight after a successful login is rejected. A single classic events page needs 11 requests, so it renders an error instead of content. Our side is done: per-setting config reads collapsed into one `/configs` call (13 → 11 per load) and correct `Retry-After` handling. No request queue or artificial pacing was added — that would be a workaround for a backend setting and would slow every page for everyone. **This blocks browser verification against the reference box**, including the remaining classic-fidelity comparisons.
- **#32 — duplicate `operationId`s** (reproduction added 2026-08-23). Six ids are declared twice with different shapes (`list_models`, `create_model`, `get_model`, `delete_model`, `update_model`, `update_state`), which makes generated `paths`/`operations` uncompilable for any codegen client. `scripts/generate-api-types.mjs` strips those blocks and keeps `components`.
- **#62 — `GET /me` changed shape (`UserResponse` → `MeResponse`) with no changelog entry** (filed 2026-08-22). Reading the wrapper as a user left every permission column absent, which fails closed to `None`: the camera wall and every edit control vanished. Fixed our side in `8ed9c69`; the ask upstream is the changelog entry and a CI guard that fails when an existing `responses.200` `$ref` changes.
- **#58 — docs and config still say `zm-dash`/`zm-dashboard`** (filed 2026-08-22). Five references, two of them in `settings/base.toml`'s CORS comments where an operator reads them while debugging. Comments only; nothing breaks. The issue also carries the Option D spec, since `docs/architecture.md`'s nginx example is the thing that changes if `zm-api` starts serving `dist/`.
- **#52 — `POST /reports` 500s on a name longer than 30 characters** (filed 2026-08-22). `Reports.Name` is `varchar(30)`; the truncation surfaces as `DATABASE_ERROR` instead of a 400 naming the field. Both skins cap the input at 30 as a workaround; the same class of bug likely affects every fixed-width ZoneMinder column the API writes.
Filed 2026-08-21 as issues #16–#39 on `SteveGilvarry/zm-api`. **The dev box was updated 2026-08-22 (766c1a7..1a13ff0) and most of them shipped.** Verified live and closed:

| # | Was | Now |
|---|---|---|
| [16](https://github.com/SteveGilvarry/zm-api/issues/16) | event `DATETIME`s stamped `Z` but server-local | true UTC — verified against the wall clock |
| [17](https://github.com/SteveGilvarry/zm-api/issues/17) | unknown routes → 500 text/plain | 404 `{"kind":"NOT_FOUND_ERROR",…}` |
| [18](https://github.com/SteveGilvarry/zm-api/issues/18) | monitor GETs echoed raw DB enums | canonical `Rotate90`/`System`/`Auto`/`WebRtc`, `deleted` a JSON boolean; camera secrets are write-only |
| [20](https://github.com/SteveGilvarry/zm-api/issues/20) | no `cause`/`notes`/`name`/`tag` filters | all four, plus `EventSortField` widened to name/cause/monitor_id/notes/frames |
| [21](https://github.com/SteveGilvarry/zm-api/issues/21) | `level` was an inverted numeric bound | named `min_level` (`fatal…debug`), `search`, `start`, `end`, `sort`, and `DELETE /logs` |
| [24](https://github.com/SteveGilvarry/zm-api/issues/24) | `StorageResponse` was 5 fields | `scheme`, `server_id`, `url`, `disk_space`, `do_delete` |
| [28](https://github.com/SteveGilvarry/zm-api/issues/28) | `parent_id` ignored on update | persists — verified |
| [33](https://github.com/SteveGilvarry/zm-api/issues/33) | no server timezone | `GET /system/locale` → zone, offset and the three format patterns |

Also new and now in use: `GET /me`, `PUT /me/password`, `POST /discovery/onboard`. **Breaking:** `POST /states/change/{action}` was replaced by `POST /server/control/{action}` — the dashboard follows it as of commit `50e7dc3`.

Still open, with what each one blocks (re-checked against the tracker 2026-09-18 — #19, #22, #23, #25, #26, #27, #29, #32, #35, #37 and #39 are closed upstream; what they shipped is on `master` from the 2026-09-17 merge of #135 and reaches the UI once the dev box runs that build):

| # | Ticket | Blocks | Pri |
|---|---|---|---|
| [30](https://github.com/SteveGilvarry/zm-api/issues/30) | bulk event export (zip/tar bundles, merged download) | Events/Event/Montage Review "Export" and "Download Video" | P2 |
| [31](https://github.com/SteveGilvarry/zm-api/issues/31) | filter execute; preview relative dates + `monitor_name`; background start/stop; compiled SQL | Filters "Execute", background lifecycle, Debug. **Closed as not planned**: these rows are blocked for good and ship as listed omissions. | P2 |
| [34](https://github.com/SteveGilvarry/zm-api/issues/34) | media-scoped tokens | removing the session JWT from `<img>`/download URLs | P2 |
| [36](https://github.com/SteveGilvarry/zm-api/issues/36) | audit rollup / hourly histogram | MissingFiles + ZeroSize; the "event was not found at <path>" warning | P3 |
| [136](https://github.com/SteveGilvarry/zm-api/issues/136) | `GET /events`: free-text `q`, No Tag / Any Tag, sort on archived/emailed/tags/disk_space, result totals | events list search box, Tags sentinels, four inert sort headers, true footer totals | P1 |
| [137](https://github.com/SteveGilvarry/zm-api/issues/137) | `GET /monitors?include_deleted` | Status filter "Deleted", `(deleted)` console rows | P2 |
| [138](https://github.com/SteveGilvarry/zm-api/issues/138) | live session controls: max fps, scale/quality, viewing fps, analysis overlay, pause | Watch Rate/quality selects, Show Analysis, Pause, viewing fps; Montage rate/quality. **Closed as not planned**: blocked for good, listed omissions. | P2 |
| [139](https://github.com/SteveGilvarry/zm-api/issues/139) | alarm enable/disable analysis; shared-memory alarm state on monitor status | Watch Enable/Disable Alarms, `State:` Idle/Alarm/Alert, Force→Cancel | P1 |
| [140](https://github.com/SteveGilvarry/zm-api/issues/140) | `EventResponse.path` | event Stats Path row, `?view=files` | P3 |
| [141](https://github.com/SteveGilvarry/zm-api/issues/141) | `GET /stats?event_id&frame_id` | Stats page, Frames "+" expansion | P2 |
| [142](https://github.com/SteveGilvarry/zm-api/issues/142) | logs: exact level list, components list, delete by id, sort any column, unfiltered total | Log page level multi-select, DB component list, Clear selected | P3 |
| [143](https://github.com/SteveGilvarry/zm-api/issues/143) | Roles CRUD + `role_id` | Options → Roles, Role select on users, correct gating for role users | P2 |
| [144](https://github.com/SteveGilvarry/zm-api/issues/144) | encoder templates + menu items | the two remaining Options tabs; nav order/labels | P3 |
| [145](https://github.com/SteveGilvarry/zm-api/issues/145) | per-storage used/total bytes | stat strip per-area %, Storage tab "NN% used of total" | P3 |
| [146](https://github.com/SteveGilvarry/zm-api/issues/146) | PTZ gain/white/auto-scan advertised without commands | the Gain/White rockers | P3 |

Filed 2026-12-05 and 2026-12-06 on `ZoneMinder/zm-api` during the browser measurement and the box upgrade. #306, #311, #312, #313, #318 and #319 had closed by 2026-12-22; the box has not been checked for them:

| # | Ticket | Blocks | Pri |
|---|---|---|---|
| [304](https://github.com/ZoneMinder/zm-api/issues/304) | media tokens | F-23: the session JWT still rides in `<img>`, download and WebSocket URLs (#34 closed with HLS and RTSP links only) | P2 |
| [305](https://github.com/ZoneMinder/zm-api/issues/305) | a logged-in users route, replacing `/sessions` | Logout modal "Other logged in users" (console H8, options LG3) | P3 |
| [306](https://github.com/ZoneMinder/zm-api/issues/306), closed | window filters drop the in-progress event | Montage Review and timeline windows; zm-web merges the open event client-side meanwhile (#78) | P2 |
| [311](https://github.com/ZoneMinder/zm-api/issues/311), closed | static files go through the rate limiter | Option D (zm-api serving zm-web): one page load spends the request budget; the general limiter must be relaxed until it is fixed | P1 |
| [312](https://github.com/ZoneMinder/zm-api/issues/312), closed | migration `zm_1_39_26` fails on MySQL 8 | running zm-api's migrations against a MySQL 8 database | P1 |
| [313](https://github.com/ZoneMinder/zm-api/issues/313), closed | `config.js` cached for a year; CSP has no `worker-src` | Option D: a browser keeps a stale `config.js` after a runtime config change; without `worker-src` the CSP falls back to `script-src` for workers (effect on hls.js unverified) | P2 |
| [318](https://github.com/ZoneMinder/zm-api/issues/318), closed | `DELETE /monitors/{id}` deletes the row instead of marking it deleted | classic's delete confirm says it only marks the monitor (console T7); the Status filter's "Deleted" has nothing to list | P2 |
| [319](https://github.com/ZoneMinder/zm-api/issues/319), closed | `zmc` started for monitors with Capturing None | every monitor save (no parity row; a capture daemon runs that legacy would not start) | P2 |

**Declined upstream (#37):** host shutdown/reboot from the API — legacy's Options → Shutdown stays out.

### Closed tickets checked against the box, 2026-12-05

Twelve tickets that blocked UI rows are closed upstream. Each was checked by reading its closing commit, then the box's OpenAPI document (205 paths) and one read-only `GET` per route. The box does not report its build: `/server/health_check` answers `{"message":"Ok"}`, `/system/status` lists daemons, and the spec says `3.0.0-alpha.1`. Its routes place it on master between `63e75c8` (2026-10-23, `/sessions` gone) and `7a0ec30` (2026-10-25, which the box's `MonitorPresetResponse.max_fps` predates). Status is one of `on box`, `needs box upgrade` or `closed without it`; the last means the ticket closed without what the zm-web row needs.

| Ticket | What it shipped | Route or field | Status | zm-web row it unblocks |
|---|---|---|---|---|
| [34](https://github.com/ZoneMinder/zm-api/issues/34) | Signed links for HLS playlists and RTSP only (PR #172). Thumbnails, snapshots, downloads and the WebSocket still take `?token=<JWT>`; master has nothing more. | `POST /live/{monitor_id}/hls/link`, `POST /events/{id}/stream/link`, `POST /live/{monitor_id}/rtsp/link` | closed without it | F-23: the session JWT out of `<img>` and download URLs |
| [36](https://github.com/ZoneMinder/zm-api/issues/36) | Audit Events Report with `missing_files` and `zero_size` per monitor (`385bccc`); hourly counts for one monitor (`181bcbf`) | `GET /reports/event-audit?start&end[&monitor_id]`, `GET /events/counts/{hours}?monitor_id` | on box | Audit report MissingFiles/ZeroSize; console 24 h sparkline in one query |
| [136](https://github.com/ZoneMinder/zm-api/issues/136) | Free-text `q` (`033414b`); `tag_id=none\|any`, `tag_op=not_in`, sort on `archived`/`emailed`/`disk_space`, `totals=true` (`269a60b`). No `tags` sort. | `GET /events?q&tag_id&tag_op&sort&totals` → `total_length_seconds`, `total_disk_space` | on box | Events search box, Tags sentinels, sort headers (Tags stays inert), true footer totals |
| [137](https://github.com/ZoneMinder/zm-api/issues/137) | Soft-deleted monitors hidden by default, listed with `include_deleted=true`; `GET /monitors/{id}` still returns them (`269a60b`) | `GET /monitors?include_deleted=true` | on box | Status filter "Deleted", `(deleted)` console rows. The box has no deleted monitor to show. |
| [146](https://github.com/ZoneMinder/zm-api/issues/146) | Took the "stop advertising" option: gain, white balance and auto-scan report false (`b323e1a`). No commands were added. | `GET /ptz/monitors/{id}/capabilities` (behaviour) | on box | None to build: the Gain/White rockers stay hidden. The box has no PTZ monitor to show it. |
| [173](https://github.com/ZoneMinder/zm-api/issues/173) | UTC time filters converted to server-local time (`c7c59ef`). An event's own start finds it and one second later does not. An `end_time` bound still drops the in-progress event (`end_date_time: null`). | `GET /events?start_time&end_time` (behaviour) | on box | Montage Review and timeline windows (open events still missing, see the note under the table) |
| [191](https://github.com/ZoneMinder/zm-api/issues/191) | Job queue kept in a file when there is no `media_jobs` table (PR #209, `2bcc734`) | `GET /jobs` answers 200 `[]` | on box | Generate Video and Export progress |
| [194](https://github.com/ZoneMinder/zm-api/issues/194) | Alarm sound served from `ZM_DIR_SOUNDS`, Stream View, `?token=`, Range (`9aab5a9`, PR #266) | `GET /system/sounds/{name}`: box answers 404 "No route" | needs box upgrade | Watch: play `ZM_WEB_ALARM_SOUND` when `ZM_WEB_SOUND_ON_ALARM` is on |
| [195](https://github.com/ZoneMinder/zm-api/issues/195) | Same fix as #191 (`2bcc734`); queueing no longer needs the table | `POST /events/{id}/videos` (not called: read-only check; the fix is in the box's history and `/jobs` reads the file store) | on box | Generate Video dialog |
| [196](https://github.com/ZoneMinder/zm-api/issues/196) | List, set and clear a role's monitor and group permissions (`0712ff3`, PR #267) | `GET/PUT/DELETE /roles/{id}/monitors-permissions[/{monitor_id}]`, same under `groups-permissions`: box answers 404 "No route" | needs box upgrade | Role editor's Groups and Monitor Permissions tables (options-admin R2) |
| [197](https://github.com/ZoneMinder/zm-api/issues/197) | Menu reset in one transaction, zm_create.sql's rows with Watch at 15 (`cff0152`, PR #268) | `POST /menu-items/reset`: absent from the box's spec, `GET` answers 400 "Cannot parse `reset`" | needs box upgrade | Options → Menu Reset button |
| [198](https://github.com/ZoneMinder/zm-api/issues/198) | Removed `/sessions` entirely (`63e75c8`). No decoded replacement. | `GET /sessions`: box answers 404 "No route" | closed without it | Logout modal "Other logged in users" (`useLoggedInUsers` now gets a 404 and shows none) |

Counts: 7 on box, 3 need a box upgrade, 2 closed without it.

The three upgrade rows need zm-api master at or after `b28d42c` (merge of PR #268, 2026-10-30), which also carries #266 and #267. Current master (`eb670ad`, 2026-12-05) also drops `/discovery/*` from its committed spec: those routes are now behind the `onvif-discovery` cargo feature, and zm-web's ONVIF dialog uses them, so the box build needs that feature on.

Open after #173: `end_time` filters on `EndDateTime`, so a window query leaves out the event that is still recording. On the box, monitor 4 with `start_time=2026-12-04T08:00:00Z&end_time=2026-12-06T08:00:00Z` returns event 45006 as the newest and skips 45008, which started at 08:00:56Z and has no end. The #173 thread asked for overlap semantics (`StartDateTime <= end AND (EndDateTime >= start OR EndDateTime IS NULL)`); that is now [zm-api#306](https://github.com/ZoneMinder/zm-api/issues/306) (filed 2026-12-06, open).

## 8. Test strategy

### Where it stands (measured 2026-08-23)

| | at review | now |
|---|---|---|
| unit tests / files | 725 / 83 | **3,506 / 277** |
| statements / branches | 54.2% / 49.2% | **95.3% / 88.4%** |
| functions / lines | 50.8% / 55.0% | **95.6% / 96.8%** |
| files at 0% | 27 | **0** |
| routes with a test | 14 of 24 | **every page key, both skins** |
| e2e | 18, live box only | **482 seeded (chromium + mobile + webkit), 28 live** |
| CI | none | typecheck, lint, unit + coverage + per-file floor, i18n check, build, audit, container smoke, seeded e2e |

Thresholds are the release bar (85/75/85/85 aggregate) plus a per-file floor
enforced by `npm run coverage:floor` — `thresholds.perFile` applies the
*global* numbers to every file and a glob group is evaluated as an aggregate
with its own `perFile` ignored, so the config could not express it. The
script was verified to fail on a file that is genuinely under.

### What the tiers delivered

- **Tier 0–1** — CI; coverage measured over all of `src/**`; 24 fixture
  factories validated against the tracked OpenAPI snapshot
  (`src/test/openapi/openapi.json`) by `fixtures.schema.test.ts`, so a
  backend change breaks the fixtures instead of leaking into runtime; shared
  MSW handlers with an in-memory store so CRUD round-trips.
- **Tier 2** — `renderRoute()` builds the real TanStack router from
  `routeTree.gen`, so route files, `SkinPage`, skin chrome, `beforeLoad`
  guards and search params execute under test. `src/routes` went 0% → 100%.
- **Tier 3** — streaming: scripted WebSocket delivering real signalling
  messages (offer → answer → ICE → connected, ICE failure → reconnect,
  accept-then-close → bounded backoff, keepalive without pong), and the HLS
  paths including token rotation.
- **Tier 4** — seeded stack: zm-api's own MariaDB recipe on :3308 plus
  `e2e/seed/seed.sql`. The suite no longer needs, or mutates, the dev box.
- **Tier 5** — a spec per route in both skins, plus failure paths (500,
  expired refresh, 403, stream failure). `route-coverage.spec.ts` reads
  `src/skins/pageKeys.ts` and fails on any untagged page key.
- **Tier 6** — deferred: classic visual regression. The a11y baseline plays
  the same ratcheting role for now.
- **Tier 7** — axe on 23 routes × 2 skins, ratcheted against
  `e2e/a11y-baseline.json` (31 known violations, mostly colour-contrast in
  the classic palette); a 390 px mobile project asserting no horizontal
  overflow and a working drawer.

### What the tests caught that review did not

Every one of these was found by a test running against real code or a real
backend, and each is fixed: report creation rejected by zm-api over
millisecond precision; classic Logs, classic Reports, classic Report detail
and classic Options all reading a dead backend as "no rows"; dead sparkline
tooltips (React 19 hoists a bare `<title>` into `<head>`); the classic
pager's GO button blocked by native validation; no field in the monitor
editor having an accessible name; the coverage floor that enforced nothing.

## 9. Roadmap

| Phase | Contents | Effort | Exit criterion | Status (2026-08-23) |
|---|---|---|---|---|
| **0 — Stop the bleeding** | F-1…F-8 (+ dev-box zone repair), Test Tier 0, README/CLAUDE.md truth, `npm audit fix`, devtools → dev deps, drop `motion`, delete stray `events-cleared.yaml` | 7–9 d | CI green on every PR; no known data-destroying path; deployable from a container | **Done.** All three criteria met; `main` gates on five required checks. |
| **1 — Contract & platform** | W1, W2, W3, W4, W5, W6; F-9…F-24; Test Tiers 1–3 | 18–22 d | Every wrapper contract-tested; backend-down and 403 are visible; permissions gate routes/nav/edits; bundle split; streams survive ICE drops | **Mostly done.** W2/W3/W4 complete; contract test (175 cases) against a tracked OpenAPI snapshot; F-9…F-22, F-24, F-25 closed. **Open:** F-23 ◐. W1 closed 2026-08-23 (see below). W5 closed 2026-08-23: `manualChunks` splits react/tanstack/i18n out of the entry (540 kB → 177 kB raw), and `npm run bundle:budget` gates the initial download in CI at 200 kB gz JS / 18 kB gz CSS against 170.3 / 14.4 today — verified to fail when breached, unlike the coverage floor it replaces the lesson of. |
| **2 — Design system & classic foundation** | Section 5 tokens + primitives + classic primitives + Material icons + mobile drawer + dialog a11y; classic `OptionsLayout`; W7 formatter + `ZM_WEB_*` consumption; W8 URL shims + shortcuts | 14–17 d | Light + dark themes; no inline button/input recipes; classic nav reaches every admin page; legacy bookmarks resolve | **Mostly done.** All four criteria met; the modern IA rebuild (waves 7–8) went past the original scope. **Closed 2026-08-23.** Six rows were genuinely unread and five are now consumed: `ZM_OPT_CONTROL` gates PTZ at `usePtzCapabilities`, so one switch hides every control surface in both skins and no capability request is made; `ZM_WEB_SHOW_SERVER_STATS` drops host telemetry from the console line; `ZM_WEB_CONSOLE_BANNER` renders above the wall when set; `ZM_WEB_HOMEVIEW` chooses the landing page after login (an explicit `?redirect=` still wins, and an unknown view falls back to the console rather than stranding the operator); `ZM_CHECK_FOR_UPDATES` + `ZM_DYN_LAST_VERSION` show an update notice, comparing versions numerically because `1.10` sorts below `1.9` as a string — no network call of ours, so air-gapped installs stay silent. **`ZM_FEATURES_SNAPSHOTS` is deliberately not wired**: it gates ZoneMinder's Snapshots feature, which this UI does not implement, and the JPEG stills it might look like it should gate are a different thing. Wiring it to those would be wrong, so the row stays open against the feature, not the config. |
| **3 — Parity build-out** | W9 by area in the listed order; classic rebuild of the six core pages; Test Tiers 4–7 running alongside | 75–85 d | Every FE-possible row in Section 6/W9 closed; classic fidelity ≥ 85 on the six core pages; every route has both-skin e2e | **Re-measured 2026-09-16, ~60 gaps found; ~35 closed 2026-09-17.** Six read-only audits diffed every core legacy page against both skins (`legacy-requirements/review-2026-09-16/`, local). The earlier "all built" reading was wrong: filter Monitor terms saved the name, not the id; Montage Review drew at half scale; the user editor still locked fields the backend accepts. See the 2026-09-17 done-log entry for what closed and what is still open. Classic owns all 23 pages on legacy layouts (wave 4), Tiers 4–7 are running, and the 2026-08-23 re-verification drove **every** W9 area in a browser: all are substantially built. The two real gaps it found (Watch monitor navigation, two timestamps bypassing the W7 formatter) are fixed. What is left before 1.0 is Section 10, not W9. **Measured 2026-10-18 against ZoneMinder 1.39.41: classic fidelity 66, modern parity 74, row-weighted over 671 scored rows** (per-area table and ranked gaps in §12). No area reaches 85. **Wave 1 of the build-out merged 2026-10-19** (eleven branches, §12); agent estimates put every core page above 85 classic except Montage Review and the console's modern side, pending a re-measurement. |
| **4 — Release** | Versioning + CHANGELOG + release workflow; browser matrix; docs; tag **v1.0.0** | 3–4 d | Section 10 checklist all green | **Machinery done 2026-08-23**, version set to `0.9.0`: `CHANGELOG.md`, `.github/workflows/release.yml` (tag-triggered, refuses to publish if the tag disagrees with `package.json`, the CHANGELOG has no section, or the commit has no green CI run; publishes a multi-arch GHCR image and a release from the CHANGELOG section), `.github/dependabot.yml`, and a browser matrix in the README. Remaining: tag v0.9.0, then the 1.0 criteria in Section 10. |
| **5 — Backend-dependent (1.1+)** | Items gated on the open zm-api tickets in Section 7 as they ship; translation coverage | per ticket | — | Ongoing — 8 of 24 tickets landed and are consumed. |

Milestones: **v0.9 beta** at the end of Phase 2 (correct, deployable, secure, both skins usable, parity still partial); **v1.0** at the end of Phase 4; **v1.1** as backend tickets land.

## 10. Release criteria for 1.0


**Merge gating (2026-08-22).** `main` requires `typecheck · unit tests ·
build`, `lint`, `e2e (seeded)`, `container image` and `cla`; force pushes and
branch deletion are blocked and conversations must be resolved. This was not
possible while the repo was private on the Free plan — branch protection *and*
rulesets both 403'd with "Upgrade to GitHub Pro or make this repository
public", the same wall as the CLA required check (`0bdcad4`) — and the gap
cost two bad merges the same morning: PR #1 landed with a red e2e, PR #2 with
two jobs still running, because `gh pr merge --auto` merges on the spot when
no check is required. The repo went public and the checks are now enforced
server-side. Admin override is deliberately left enabled (`enforce_admins:
false`) so a genuine emergency is not blocked by a broken runner; using it
should be rare enough to be memorable.
- Zero P0/P1 open in the gap register for FE-possible items; every BE-blocked item has a ticket number and a visible, honest UI state (disabled with reason), never a silent drop.
- Every legacy `?view=` page has a dashboard home or a documented, deliberate omission (bandwidth, donate, 1.39-only tabs).
- Every `src/api` wrapper passes the OpenAPI contract test; every MSW fixture validates against the schema.
- Coverage ≥ 85/75/85/85 with `perFile` enforced; every route has a both-skin route test and a both-skin e2e happy path plus a failure path; axe clean on every route; 390 px project passes.
- Classic fidelity ≥ 85 on Console, Events, Event view, Watch, Montage/Cycle/Review, Options (reviewed against fresh captures of the dev box).
- Lint, `tsc -b`, build, `npm audit --omit=dev` clean in CI; bundle budget enforced; no credential or IP literal in tracked files.
- Dockerfile + nginx/Caddy samples + runtime API config + TLS/WS proxy docs; a "serve `dist/` behind nginx" smoke test in CI.
- Permission model gates routes, nav and edit affordances for all eight levels; logout revokes what the backend allows; secrets never render.
- ✅ Times correct against a fixed server offset, honouring ZM date-format config. **Done 2026-08-23** — differently from how this row was written: the suite was checked at UTC+14 and UTC−11 and is already zone-independent, so pinning it to one `TZ` would have hidden future drift rather than caught it. Instead `npm run test:tz` runs the whole suite at `Pacific/Kiritimati` (+14, the furthest a date can be pushed into tomorrow) as its own CI job, keeping the property true. It is not yet in the required-check list on `main` — that is a repo-settings change to make deliberately.

## 11. Decisions (taken 2026-08-21)

1. **Skins become proper skins** — foundation implemented, routes migrated (Section 5). Classic rebuild of the six core pages follows in Phase 3.
2. **X10 devices: dropped.** Removed from scope and from W9.
3. **i18n string extraction in 1.0**, RTL via logical CSS + `dir`, vertical writing modes a stated non-goal (W7, `docs/I18N.md`).
4. **Sessions page removed** — the REST API is sessionless.
5. **Dev-box zones repaired** (all four monitors); code fix lands with the migration.
6. **Seeded e2e reuses zm-api's docker test DB** (Test Tier 4); nightly live tests stay on a real box.
7. **Console thumbnails stay live by default**, gated on viewport visibility with a concurrency cap (PERF-2 becomes "gate, don't default off").

## 12. Done log

### 2026-08-21 — review, decisions, P0

Review pass:
- `.env` repointed at the dev box; `@vitest/coverage-v8` added and `vitest.config.ts` now measures all of `src/**` with thresholds.
- Detailed reports + OpenAPI snapshot under `legacy-requirements/review-2026-08-21/`; `PUNCH-LIST.md` marked superseded; six mis-captured legacy screenshots identified for retaking.

Decisions pass (same day, after Section 11 was settled):
- **Skins are packages.** `src/skins/{types,registry,SkinPage,discoverPages,pageKeys}.ts`, `src/skins/README.md`; 22 page keys; every route is a `<SkinPage>` lookup (`src/routes/**` went from ≈4,000 lines to 281); 30 feature hooks extracted; 22 modern pages + 7 classic pages; `registry.test.ts` allow-lists the 15 pages classic still borrows. Zero `skin ===` branches remain in pages, features or routes. Pages are lazy: the build went from one 1.27 MB chunk to 126 chunks (hls.js is its own 512 kB lazy chunk).
- **i18n.** i18next with English-text keys; 1,518 `t()` sites, 1,021 catalogue keys, 38 plural pairs filled by `scripts/i18n-plurals.mjs`; `npm run i18n:extract` / `i18n:check` (wired into CI); 23 language catalogues seeded from ZoneMinder's `web/lang` (2–4% exact-match coverage each — a start for translators); language picker in Appearance; per-page `document.title`. Direction: `<html dir lang>` follows the language (verified in-browser for Hebrew), 48 files rewritten to logical CSS by `scripts/codemod-logical-css.mjs`, directional icons flip, physical media is `dir="ltr"`. `docs/I18N.md` is the guide.
- **Removed:** Sessions page + wrapper + nav entry; X10 from scope; `motion` dependency; devtools moved to devDependencies; `npm audit` 0 (was 1 critical / 5 high); stray `events-cleared.yaml`.
- **Fixed:** all four dev-box zones repaired via the API and the units-toggle corruption removed from `ZoneEditor` (coords stay in pixels; rotated cameras use view dimensions); logout now calls `GET /auth/logout`; `Modal` is a real dialog (role, label, focus trap, restore, no per-keystroke refocus); classic nav uses monochrome icons and shows Swap (fake bandwidth chip gone); `ZM_AUTH_HASH_SECRET` and other `private` configs are masked; empty clone/delete buttons in the monitors list render their icons.
- **Quality gates:** `.github/workflows/ci.yml` (typecheck, tests + coverage thresholds, i18n check, build, audit; lint job now green and can be made blocking); lint 34 errors/24 warnings → **0/0** with root-cause fixes; unit tests 725 → **794** (100 files); real coverage 54% → **66% statements / 59% branches**; live e2e smoke 18/18 after the migration.
- **Seeded e2e:** `e2e/seed/` (MariaDB from zm-api's recipe on :3308, `seed.sql`, `up/reset/down/api.sh`, `global-setup.ts`), `E2E_MODE=seeded` in `playwright.config.ts`, committed fallback password removed, `npm run e2e:seed:*` / `test:e2e:seeded`; verified 15/18 against a real zm-api (two known gaps: header daemon stats, one flaky montage check). Finding for zm-api: its env loader only honours `APP__DB__HOST` (double underscore), not the documented `APP_DB__HOST`.

P0 pass (same evening): F-1, F-2, F-4, F-5, F-7, F-8 closed (see ✅ in Section 4); 24 backend tickets filed on `SteveGilvarry/zm-api` (#16–#39) and linked from Section 7; `src/api/contract.test.ts` (175 cases) keeps wrappers, editor enums and create defaults aligned with the OpenAPI snapshot; `.gitignore` no longer swallows `src/features/logs`. Tests 1,002 / 103 files; lint 0/0; build 129 chunks.

Wave 3 (same night, after zm-api#17/#19/#28/#38 were fixed on the backend branch): W2 permission model + route guards, W3 reliability primitives, W8 legacy URL shims, hotkeys; events/logs P1s; streaming robustness + runtime status + montage/review fixes; admin P1s and a classic Options layout (borrowed classic pages down to 8: login, monitors.zones, montagereview, events.detail, filters, logs, reports.list, reports.detail). Tests 1,259 / 131 files; lint 0/0. Adoption left for pages: `<QueryState>`, `toast.apiError` on mutations, `RequirePerm` around edit controls, the new search params produced by legacy URLs (`/montagereview?monitor_id&min_time&max_time`, `/cycle?monitor_id`, `/montage?group`, `/monitors/$id?edit=true`, `/filters?id=`).

Wave 4 (2026-08-22, early): classic skin owns all 23 pages (borrowed list empty) on shared classic primitives — Console/Watch/Cycle/Montage/Review/Zones/Events/Event view/Frames/Filters/Logs/Reports/Options/admin/Groups/Login rebuilt to legacy layouts; monitor editor at legacy field depth for every source type with validation and 422 mapping; ONVIF discovery dialog + monitor presets; Audit rewritten to the legacy gap semantic; Frames view; PTZ control-profile editor; users list/matrix polish; modern mobile drawer; QueryState/toasts/RequirePerm adopted across pages; legacy URL params consumed; `/login?reason=expired`. Tests 1,455 / 158 files; lint 0/0; build 190 chunks. Still open from W9: Montage Review Fit/archived filter, modern cycle sidebar on Watch, classic montage gridstack resize (reorder only), Event export (needs zm-api#30), MissingFiles/ZeroSize (zm-api#36), frame thumbnails (zm-api#26), Clear Logs (zm-api#21).

Wave 5–6 (2026-08-22): semantic light+dark token layer with a stylesheet-parsing contrast test, shared primitives, and the test build-out in Section 8 (725 → 3,373 tests, real coverage 54% → 95%, seeded e2e, CI).

Wave 7 (2026-08-22): the modern skin's information architecture — fixed frame, one line of chrome, console as a wall, events as a table (Section 5).

### 2026-08-22 — wave 8

- **Modern design pass finished** across all 23 pages; skin renamed Mission Control → **Modern**; portrait cameras fit their frame; pinch-zoom on event playback and the live stage; rotated playback upright; screenshots reproducible from a script (Section 5).
- **Project renamed `zm-dashboard` → `zm-web`** — package, docs, container, Caddy/nginx examples, GitHub repo. `docs/DEPLOYMENT.md` now separates what exists (container + reverse proxy) from the one-binary target (zm-api serves `dist/`), filed upstream as zm-api#58.
- **Repo went public and `main` is gated** on five required checks with auto-merge (Section 10). Branch protection was impossible while private on the Free plan, and the gap had already cost two bad merges that morning.
- **CI made honest.** Seeded e2e now builds `zm_api` as its own step, waits like a real runner, installs webkit for the mobile project, and previews a production build instead of a cold dev server. Four separate causes were fixed in sequence, one of them a genuine MSW/Node 22 defect (`Blob` responses) that I twice misread as runner flake.
- **zm-api#62** — `GET /me` changed shape with no changelog entry, which read as "no permissions" and emptied the UI. Fixed our side; the ask upstream is a spec-diff CI guard.
- **i18n** — see W7. Catalogue sync, the 12% ceiling documented, CLDR plural categories per language, translation-platform compatibility recorded.
- **P0/P1 closed this pass:** F-3, F-6, F-9, F-20, F-25. The register is now clear except **F-23 ◐** (refresh token in `localStorage`, pending zm-api#34).

### 2026-09-17 — parity pass over the 2026-09-16 audits

Six read-only audits (console, events + filters, event view, watch, montage/cycle/review, options/admin) diffed every core legacy page against both skins and the live API, and ranked ~60 gaps. This pass closed the frontend-possible ones an operator meets first. Unit tests went 3,532 → 3,700+ across 288 files; typecheck, lint, i18n check and the coverage floor are green.

- **Data bugs.** Filter `Monitor` terms now store the monitor **id** (ZoneMinder's `zmfilter.pl` never matched a name); `Tags` / `Group` / `AlarmedZoneId` / `StateId` / `*ServerId` / `ExistsInFileSystem` are real pickers writing what `FilterTerm.php` runs. Montage Review canvases are normalised against the mean monitor area like legacy, not drawn at half scale. User edit sends every field `UpdateUserRequest` accepts (name, phone, password, language, home view, API enabled, permissions) instead of locking them.
- **Filters.** `filter.js` validation and button gating ported (`validate.ts`): empty values and unbalanced brackets block, AutoDelete-without-Archived and UpdateDiskSpace-without-EndDateTime confirm, Save/Delete only for the owner or a System editor. Classic header: `Id Name` under `ZM_WEB_ID_ON_FILTER`, `[background]`/`[concurrent]`, read-only Id, run-as user defaulting to the operator, Email Server, `NULL Unspecified` copy/move, actions gated on `ZM_OPT_*`. Modern gained "User to run filter as". Events page size list ends at 1000 (the API's ceiling).
- **Console.** Hour/Day/Week/Month counts link to the events list already bounded by time; SELECT narrows the console to the checked rows (the `BulkModeDialog` it used to open is gone); Function cell reads `Offline` after 90 s without a status row and prints `CaptureFPS/AnalysisFPS fps bandwidth` like `console.js`; Clone opens the Add form pre-filled and saves nothing until Create; the run-state modal has New State + Save + Delete; table refresh follows `ZM_WEB_H_REFRESH_MAIN` (0 disables it).
- **Events list.** Monitor strip is a multi-select in both skins (several ids go through `/filters/preview`); Unarchive is disabled until an archived row is selected; Delete/Unarchive confirm in a dialog, Shift+click skips it, requests go in chunks of 10 with a ticker, archived rows are refused with a count; View walks the selection with autoplay; storage areas link to the list filtered by `storage_id`.
- **Event view.** Delete plays the next event or shows "No more events"; rate list −16×…¼×, Stop, ¼×…16× with legacy reverse stepping; Step Back / Step Forward by one frame while paused; replay modes None / Single / All (real gap with countdown) / Gapless; scale Auto / Actual / Fit / 480–1600 px per monitor; Prev/Next honour the list's filter, sort and page through the URL; Back is history; Download hides without a video and names the file; Zones needs System View.
- **Watch.** Events table matches `watch.js` (Notes column, `Id desc`, 20 rows, per-row trash); digital zoom on the stage with `Zoom: Nx`; iris and power PTZ wired to the endpoints that exist; PTZ shows with Control **View**; fullscreen covers the content area; Back is history.
- **Montage / Cycle / Review.** Per-tile hover controls (zoom, fullscreen, watch, edit); Show Zones on both skins; classic fullscreen; layout, stage size, speed, fit and zones persisted like the legacy cookies; `showOnHover` status position with the legacy `outsideImgBottom` default; Review gets Archived / Tags / Notes filters and the real **Fit** (`maxfit2` port, default on, hides Scale) — the old "Fit" button was legacy's **All Events** and is labelled so; cycle dwell reads `ZM_WEB_REFRESH_CYCLE`.
- **Admin.** Classic Storage table matches `_options_storage.php` (Mark column, one Delete); classic Groups matches `groups.php` (Mark, `Id Name`, monitor names, `MonitorIds[]` in the modal, saved as a diff).

**Second pass, same day (2026-09-17/18).** Event view: legacy progress bar (ten labels, score-height alarm spans, hover time), status line, hover overlay + click-to-zoom, tag shortcuts, MP4/HLS codec forcing, and the frames page's client-side sort/search/columns/CSV/All. Events list: fixed event-type Notes multi-select, Cause → edit modal, `detected:` → object-detection data, hover thumbnails, row-click select, strip toggle, pagination switch, fullscreen. Console: Name/Id link gating, Groups line, `(deleted)`, DB connections and legacy tooltips/colours in the stat strip, brand dropdown, header-flip, Log colour by `logState()`, Scan Network on `ZM_PATH_ARP`, Add on Create; the monitor filter row is multi-select with Server/Storage. Watch: cycle sidebar, filter row, viewing-timeout stop. Montage: gridstack-compatible Edit Layout (drag + resize on 48 columns, legacy save shape round-trips), ratio select, website tiles, own-layout saves; Review: 13-step speed with 0/50×, coloured timeline with score shading and collapse, monitor click/corner zoom, legacy URL params, MontageSort preference. Admin: API tokens tab, AI Datasets/Models/Classes, log event links + auto-refresh, zone polygon click/point table/self-intersection guard, control profiles trimmed to legacy's. Also: a client-side 429 gate, and the dev box's limiter reconfigured to zm-api's shipped values.

**Third pass (2026-09-18) — the dev box moved to zm-api master.** The tracked spec is what the box serves. Enums now carry ZoneMinder's DB values and the editor reads both spellings; `frame_skip` went, `device_class` and the audio-detection fields came. What master unblocked is built: zone motion settings are editable with `zone.js`'s enabling rules, Servers edits every column, Storage's DoDelete on create, per-frame JPEGs on the frames page and the alarm/snapshot stills on the event page. A read-only browser pass over the wave-2 work found four real defects (dead Back buttons, an inert log search, PTZ probes on non-PTZ cameras, the review speed label) and they are fixed. The seeded e2e suite follows the 1.39 layouts again (260 green). **Filed today:** zm-api#136–#146 for the remaining backend gaps, and **#147** because the master build selects `Monitors.DeviceClass`, which ZoneMinder 1.39.22 lacks, and in takeover mode that stopped capture on the box until the ZoneMinder package there is rebuilt from the branch head (1.39.33 schema).

**Still open from the audits, frontend-possible:** console 8 (multi-edit page), 10 (full-config export), 12 (logout modal sessions table), 13 (Zones header/footer links — no all-zones page exists); watch 12 (V4L settings modal, no Local monitors to test); events-and-filters 15 (timeline page); event-view F3 (frame viewer / stats routes), S1 (stats page); montage 11 (`fid` on the event link — `parseEventNavSearch` has no frame param); options 3 (the single-form Options page), 4 (monitor editor: presets/ONVIF buttons, classic tab order). **Backend-blocked:** watch 1, 2, 4, 5, 7, 8, 13; events 4, 5, 6, 7, 8, 9, 11, 18, 19; event-view 8 (`path`), 11, 15, F2, F4; montage 5, 12, 15 (`Deleted` monitors); options 2, 5, 6b, 6c, 7 (level multi-select, components list, id delete), 8, 14 — each already has, or needs, a zm-api ticket (Section 7).

**Noted while checking in a browser:** the dev box's zm-api rate limiter answers a normal page load with 429s (every page fires 8–12 requests, and the client's retry multiplies them). The classic Watch page and Montage Review Fit were verified in the browser only as far as the throttle allowed; the rest of this pass is verified by unit tests against MSW.

**Re-measurement (2026-10-18) — ZoneMinder 1.39.41, zm-api master of 2026-10-17.** The box came back rebuilt, so the tracked spec was re-snapshotted (172 paths; `include_deleted`, stats by event/frame, the #142 log query, `tag_op`/`totals`, frames answering again) and seven audits, one per area, re-scored every legacy control against both skins with a written rubric (`legacy-requirements/review-2026-10-18/README.md`, local). The 1.39.41 source was read from a worktree of upstream master; the local ZoneMinder checkout is 1.39.34.

| Area | Scored rows | Blocked | Classic fidelity | Modern parity |
|---|---|---|---|---|
| Console | 79 | 3 | 68 | 53 |
| Watch + PTZ | 58 | 15 | 60 | 57 |
| Events list + Filter + Timeline | 93 | 6 | 71 | 76 |
| Event view + Frames + Stats | 85 | 5 | 72 | 77 |
| Montage + Cycle + Montage Review | 70 | 3 | 66 | 64 |
| Monitor editor + Zones + Groups | 185 | 13 | 65 | 84 |
| Options + Log + admin | 101 | 16 | 62 | 85 |
| **All areas, row-weighted** | **671** | **61** | **66** | **74** |

Nothing was browser-verified. The Vite proxy cannot reach the box from the tool sandbox (only curl can), so every row is `verified: code` against the 1.39.41 source and the captured HTML. The rows each report asks to check first in a browser are listed at its end. **Browser check the same evening** (`browser-check.md` in the review directory): the review-timeline offset, the inert modern column chooser and the dropped Watch controls are confirmed in the running app; Montage Save duplication, the report interval unit and the ungated event commands are confirmed in code. Montage Review opens empty against the box because `/events` with both `start_time` and `end_time` returns nothing (zm-api#173); that is the backend, not the page.

Ranked across areas, frontend-possible first:

1. **Consume what zm-api now serves.** `include_deleted` (#137) for the `Deleted` status filter and `(deleted)` rows on console, montage, cycle and review; the #142 log API (exact level lists, `ids`, `sort_by`, `unfiltered_total`, `/logs/components`) for the log viewer and the new filter-log panel; `tag_op`, `totals` and the `archived`/`emailed`/`disk_space` sorts on `/events`; `/stats?event_id&frame_id` (#141) for a stats page. The comment at `FilterRow.tsx:94` saying the API cannot list deleted monitors is out of date.
2. **Pages that do not exist.** Timeline (9 rows at classic 0, the box itself answers 500 for it), event stats, the frame viewer, the filter log panel (new in 1.39.41), a logout modal with the sessions table.
3. **Classic drift from 1.39.41.** Options tabs still carry the pre-rename labels (This Session / Display / Authentication), Controls still shows the Type column dropped in 1.39.39, the editor and control profiles still offer Libvlc, RTSP describe and the rtsp protocol, Watch renders controls legacy no longer has (Stream/Stills, Download Image, Width/Height, duplicate Edit/Fullscreen), the event view's status row and Rate select moved.
4. **The classic monitor editor is the modern overlay** (62.5 on 136 rows): labels, widgets and tab placement differ throughout; a classic tab catalogue next to `buildTabs` would lift most of it at once. Presets and ONVIF buttons are absent from the editor and Add/Clone is a five-field dialog.
5. **Bugs found by reading, to confirm in a browser first:** the Montage Review playhead and click-seek use the full width while the bars are inset by the 128 px name column; classic Montage Save always creates a layout instead of updating the selected one; the report interval is labelled minutes but stored as seconds; the modern events column chooser never reaches `EventsTable`; Event Start/End Command are editable without System edit (upstream GHSA-vcrj-35c6-g97c); `useConsoleData` caps monitors at 100.

Backend-blocked rows total 61, mostly #138 (stream session controls), #139 (alarm control), #159 (monitor fields no request accepts), #143 (roles), #30/#31 (export, filter execute). Each report lists rows with **no ticket yet**: watch 5 (stream channel, V4L2, light toggles, audio control, monitor actions), editor 4 (Id on create, audio level meter, Actions tab, local probe), options 6 (config file/Requires fields, control light/audio fields, storage `do_delete`, log component list, report description, `ZM_SHOW_PRIVACY`), console 2 (host shutdown, memory buffers/cached). One possible backend security issue: `ZM_AUTH_HASH_SECRET` is returned to admin; whether a System=View user also gets it was not testable.

**Parity build-out, wave 1 (2026-10-18/19) — eleven branches merged.** After the re-measurement, the shared API wrappers went in first (events `tag_op`/`totals`/new sorts, monitors `include_deleted` + `getAllMonitors`, logs #142 params + `/logs/components`, a stats wrapper), then eleven agents built in isolated worktrees, one per area, each proven by unit tests, and were merged with a browser check against the 1.39.41 box after each merge. zm-api tickets #177–#190 were filed for every audit row without one, with comments on #173 (Montage Review's empty window: `start_time`+`end_time` returns nothing) and #159.

What landed, by area (scores are the agents' own re-scores from code, classic / modern, not a new measurement):

| Area | Before | After (agent estimate) | Headline changes |
|---|---|---|---|
| Console + filter row | 68 / 53 | ~87 / ~56 | `Deleted` status via `include_deleted`, `(deleted)` rows, persisted filter-row state shared by every page, legacy group/source semantics, state-name status button, console banner, footer links by visible ids, `zm_monitors_export.json`, update reminder menu |
| Watch | 60 / 57 | ~92 / ~80 | Header as `watch.php` (dropped Stream/Stills, Download Image, W/H selects, duplicates), stage hover block, shift+wheel zoom, dblclick fullscreen, cycle rules, PTZ toggle/Tele-Wide/Home gating, pause, hidden-tab stop, viewing fps, WebSite iframes |
| Events list + Filter | 71 / 76 | ~93 / ~92 (events), ~97 / 100 (filter) | Modern column chooser wired, Tags/Group multi-select with No Tag / Any Tag, whole-result totals, new sort headers, filter log panel, List Matches opens `/events?terms=`, legacy form layout and term rows |
| Timeline | 0 / 28 | ~89 / ~78 | New `/timeline` page from `timeline.php`; legacy `?view=timeline` links resolve to it |
| Event view + Frames + Stats | 72 / 77 | ~96 / ~95 | Stats page, frame viewer route, motion-score graph, 1.39.41 layout, last-used tag, frames fullscreen/cards/page jump, volume |
| Montage + Cycle | 62 / 56, 81 / 73 | ~87 / ~83, ~85 / ~92 | Save updates the selected layout, panel flip, URL params, tile buttons, panzoom gestures, viewing timeout, `cycle.js` stage rules |
| Montage Review | 65 / 66 | ~82 / ~79 | Playhead and seek on the bars' axis (confirmed in the browser), last-hour default and persisted window/filters, Tags/Notes multi-select, History button |
| Log viewer | ~55 / ~71 | ~92 / ~95 | Exact-level multi-select as `Logger::codes`, components route, any-column sort, Available count, ticked-row clear by ids |
| Options + Controls + Reports + admin | 62 / 85 | (not totalled) | 1.39.41 tab names, one Save per tab, pickers, report interval in seconds, legacy servers/storage/users tables, run-state verbs, password min length |
| Monitor editor | 62.5 / 86 | ~97 / ~98 | System-edit gate on event commands, 1.39.41 source options, Presets/ONVIF inside the editor, Add/Clone open the full editor, classic catalogue from `monitor.php`, legacy save checks |
| Zones + Groups | 68 / 46, 65 / 85, 83 / 100 | ~91 / ~96, ~96 / ~98, 100 / 100 | Legacy-saved percent coords read (and written back as pixels — 1.39.41's daemon reads decimals as percent, integers as pixels), `zone.js` validation, object-size tool, player select, group modal |

Found only by opening the merged pages against the box: the timeline sent an empty preview rule group (400) and sized its panel to the viewport; the zones page rotated the still a second time (zm-api's snapshot is already oriented: a ROTATE_90 camera's JPEG is 2160×3840); the classic zones status line read "fps fps". All fixed. The Watch stream itself could not be judged here: a live WebRTC track attaches and never decodes, most likely because Playwright's Chromium lacks H.264 (not probed). Reloading the Watch page leaves a live session behind on the box, so the next `/live/{id}/start` answers 409 until it is cleared; the wrapper treats 409 as already running, but the new hidden-tab stop/restart path sits on exactly this route and should be watched in a real browser. TanStack Router's devtools throw `path.endsWith is not a function` on every page in dev; harmless, dev-only, not investigated.

Gates after the merges: 4,625 unit tests across 345 files, lint clean (`.claude/` worktrees now ignored), `tsc -b` clean, production build within the bundle budget (190.5 kB gz of 200), `i18n:check` clean after one extraction pass. The seeded e2e suite, run locally against the zm_api checkout: 277 passed, 1 skipped, after fourteen specs were brought up to the merged behaviour, three new page keys got routes and specs, one real defect was fixed (the modern frame viewer's fallback text contrast) and the a11y baseline was trimmed of twenty-one keys that no longer fail.

**Still open after wave 1, frontend-possible:** logout modal with the sessions table (PHP session blobs); Chosen-style multi-select widgets (native `<select multiple>` everywhere); F8 blank first term on a new filter; modern Deleted status in its chip bar; cycle Stream/Stills dead link; `MonitorPreview` and the zone views now decide the snapshot turn from the loaded image's shape (test-proven; thumbnails are off on the box so not seen there); a `fid` param on the event detail route so the review and timeline can open a frame; the e2e a11y baseline for the new controls. **Backend-blocked:** #138, #139, #143, #144, #145, #159, #30/#31, #140, #176, and the new #177–#190. **Box:** its zm-api build predates PR #171 (`/frames`, `/controls` answer 500); a master build was triggered for the user to install.

**Try on a real box before trusting, and trade-offs the agents reported (fresh-eyes review of the run):**
- **Zone save.** The editor now writes `units: Percent` with integer pixel coords and pixel thresholds (the 1.39.41 daemon picks percent by a decimal point in `Coords`, `zm_zone.cpp`). Unit tests and the seeded e2e cover the request shape only; the e2e answers the PUT itself. Nobody has saved a zone through it against a real zm-api yet. Monitor 1's zone `All` on the box is already corrupt (`0.00,0.00 56.22,0.00 56.22,177.73 0.00,177.73`, Units Percent): the daemon clamps it and the editor shows it as a sliver. It should be re-drawn on the box.
- **Monitor save.** Legacy's pre-save checks now refuse monitors whose stored values break legacy's own rules (image buffer under 2, section length under 10, duplicate name), as legacy does; an operator with such a monitor must fix the value before saving anything else. New monitors default to Recording Always with Camera Passthrough (the box's defaults). No save was attempted in the browser this round.
- **Classic Watch** dropped the confirm before Force Alarm along with Cancel Alarm: Force is a one-click toggle now, as in 1.39.41.
- **Still on the paged query:** the montage wall and the events list fetch monitors with `page_size: 100` under the shared `['monitors']` key; the console moved to `getAllMonitors()`. A box with more than 100 monitors still drops rows on those two pages.
- **Caps and fallbacks:** No Tag resolves as `id not_in` over at most 1,000 tagged events; when a search goes through `/filters/preview` the footer sums the visible page, not the whole result (the status bar says so); the timeline reads at most 10,000 events and fetches per-frame scores for the 20 highest-scoring.
- **Unverified writes:** the update-reminder menu writes `ZM_DYN_*` config rows and nobody checked zm-api accepts them; new control profiles are sent with `type: 'Local'`; `ZM_SKIN_DEFAULT` now offers `modern`, which the PHP UI cannot load.
- **Behaviour changes accepted on the agents' word:** picking a group in the filter row takes direct children only (legacy's `get_group_sql`); leaving an Options tab drops unsaved rows after asking; classic Next on the last event stays clickable and shows "No more events"; classic Montage Review shows its Monitor select twice while the filter bar is open (R2, the shared row has its own).
- **Browser coverage of the merged tree was partial:** Montage Review, Log, Timeline, Watch header, event view and stats page, zones list, console, the classic editor's General tab, the modern events columns and a montage thumbnail probe. Options, Controls, Reports, Servers, Storage, Users, the filter editor, Cycle, Groups, the frame viewer and the montage Save path were proven by tests only.
- Three options-branch commits (`a60175e`..`5a0ed25`/`0cdd578`) leave tests red in between; a bisect across them will trip.

**Re-measure before claiming a number.** The table's "after" column is each agent's own estimate. The next audit should rerun the 2026-10-18 rubric against this tree; until then the measured figures remain 66 / 74.

### 2026-10-19 — wave 2, first cut

Started from the user's note that the classic console filters "look pretty bad". They did: native `<select multiple size=3>` list boxes where legacy renders Chosen pickers. `src/skins/classic/components/Chosen.tsx` now reproduces Chosen's multi mode (chips, search field, "All" placeholder, drop-down, ZM's corner clear button; sizes and colours from `chosen.css` plus `skin.css`'s overrides) and every place legacy uses it moved over: the monitor filter row (console, montage, cycle, watch, review), the events list's Group/Monitor/Notes/Tags terms, the Log page's Level, the monitor editor's Groups and Montage Review's Monitor/Tags/Notes terms. Also in this cut: both montage hooks fetch monitors through `getAllMonitors()` (they asked for one page of 100), and the zones page buttons take legacy's blue.

Found only in a real browser: a click on a drop option was followed by a second click on the new chip's remove button and the pick vanished. The filter row wrapped each control in a `<label>`, and label activation re-targets the click; scripted clicks never showed it. The label is a sibling now, as legacy's `.term` markup has it, and a test asserts no control sits inside a label. The picker's search field also inherited the global unlayered `:focus-visible` ring, which a Tailwind utility cannot cancel; a plain `.chosen-search` rule in `index.css` does.

Gates: 4,644 unit tests across 346 files, lint, `tsc`, `i18n:check`, bundle 190.5 kB gz of 200. Browser-checked on the box: console, montage and events list pickers. Not checked in a browser: logs Level, the editor's Groups box, Montage Review. The two e2e specs that drove the old selects (`events.spec.ts`, `logs.spec.ts`) were edited but the seeded suite was not run.

**Still open from the wave-1 list:** logout modal; F8 blank first term; modern Deleted status chip; cycle Stream/Stills; `fid` on the event detail route; Montage Review's doubled Monitor select (R2); the rubric re-run.

### 2026-10-20 — wave 2, second cut: the new zm-api build

The box now runs zm-api master (installed by the user that morning) against ZoneMinder 1.39.41. The tracked spec was re-taken from it: 53 routes added, the four `/frames/{id}` routes gone with `Frames.Id`, Libvlc gone from `MonitorType`. Two regressions came with it and are fixed: every frames-page thumbnail asked a route that no longer exists (images are keyed on event id and frame number now), and the monitor editors still offered Libvlc. Then every wrapper for the new routes went in first (roles, encoder templates, menu items, monitor actions, push registrations, event videos and export, the job queue, privacy, audio level, PTZ light and audio, the event audit report, `q` search, `role_id`, storage `filesystem`, config `source`/`requires`), registered with the contract test, and five agents built the UI in worktrees, one legacy view each:

- **Options:** Roles tab and editor (`_options_roles.php`, `role.php`; the per-group / per-monitor permission tables wait on zm-api#196), Role column and select on Users, Encoder Templates tab, Menu tab (Reset disabled: zm-api#197), the privacy statement gate, and `useSystemMenu`, which now drives the classic navbar (order, hidden rows, labels, custom links) as `getNavBarHTML` does from `MenuItems`.
- **Storage and config:** one stat-strip entry per storage area with legacy's used-of-total arithmetic and 95/98 thresholds, Options → Storage disk space, conf-file rows read-only with legacy's note, `Requires` locking rows live, and both Audit pages on `/reports/event-audit`.
- **Events:** the Export dialog (zip; tar is not served), Download Video and Generate Video dialogs (they poll the event's file list; `/jobs` is dead on the box, zm-api#191 and #195), the Path row and "Event was not found at…" from the audit report, the Max link on `max_score_frame_id`, free-text `q` search.
- **Watch:** Enable/Disable Alarms, the `State:` line and frame colours from a 2 s poll of `/monitor-status/{id}`, popup and events refresh on alarm (the sound needs a route for `ZM_DIR_SOUNDS`, zm-api#194), Light / Indicator / Audio on the PTZ panel, manual monitor actions, and Force Alarm keyed on the live state.
- **Monitor editor:** the #159 fields in both editors, the encoder template picker, the Actions tab, the audio level meter, create defaults for the new columns.

Done alongside: legacy's logout modal behind the account link (other logged-in PHP sessions decoded client-side from `/sessions`, Config gated on `ZM_USER_SELF_EDIT`) and a modern account sheet; the modern Status chip's `Deleted`; the group modal's monitor picker on `ClassicChosen` (the eighth site); Cycle's inert `Stream` link; `fid` on the event route from the timeline and Montage Review; legacy `?view=options&tab=` and `?view=role` URLs. The entry bundle went 2.2 kB over budget after the merges; the English table (32.9 kB gz, keys repeated as values) is no longer bundled, only its 168 plural forms (`src/locales/en/plurals.json`, generated), and the entry is 166.8 kB gz.

**Closed as not planned upstream, so permanently blocked:** zm-api#138 (per-viewer rate, scale, overlay, pause) and #31 (filter execute, background, debug SQL). The rubric must score those rows as blocked, not missing.

Gates: 4948 unit tests across 383 files green, `tsc`, lint, `i18n:check`, build and budget. **Nothing in this cut was opened in a browser**: the dev server was down and the sandbox cannot reach the box through it. The agents proved their work with unit tests and curl against the box (a throwaway monitor round-tripped the new fields; a details-only export of event 33500 came back as a zip; alarms were disabled and re-enabled on monitor 1). First thing after this: `npm run dev`, then the console stat strip, a watch page with alarms, Options → Roles / Menu / Encoder Templates, the events Export and Generate dialogs, and the frames page.

**Still open:** the rubric re-run (the scores in §12 remain the agents' own), the seeded e2e suite (not run since wave 1; specs for the new dialogs and pickers are missing), the alarm sound, Generate Video until #191/#195, and the modern sidebar has no Privacy entry (reached through the Options rail).

### 2026-10-20 — re-measurement at b7dd13f (code-verified)

Four read-only agents re-scored every 2026-10-18 row against the merged tree with the same rubric (`legacy-requirements/review-2026-10-20/`, local). No browser was available, so every row is `verified: code`; each report ends with the rows to open first in a browser. Rows blocked on zm-api#138 and #31 stay blocked for good (closed as not planned).

| Area | Classic fidelity (10-18 → 10-20) | Modern parity | Scored rows | Blocked |
|---|---|---|---|---|
| Console | 68.4 → **87.7** | 60.5 | 81 | 1 (host shutdown, no ticket) |
| Watch | 59.5 → **91.4** | 82.8 | 64 | 10 (#138 ×6, #178, #182, #146, #194) |
| Events list + Filter + Timeline | 71.0 → **89.8** | 92.9 | 98 | 4 (#31 ×3, sort by Tags) |
| Event view + Frames + Stats | 72.4 → **92.4** | 94.9 | 99 | 0 |
| Montage + Cycle + Review | 66 → **88.9** | 84.0 | 72 | 2 (#138) |
| Monitor editor + Zones + Groups | 64.6 → **94.1** | 97.7 | 196 | 4 (probe, Id on create, #138) |
| Options + admin | 62 → **88** | 95 | 121 | 3 (#196 ×2, #197) |

Every classic area is past the Phase 3 bar of 85. Modern is under it on Console (no sort, columns, sequence editing, export, Name/Server/Storage filters, menu customisation), Watch (five-row events panel, no filter bar) and Montage/Review (ratio controls, scale slider, corner zoom).

Fixed the same day from the reports' findings: the timeline's scope with several groups or tags (it compared an array with `===`), Linked Monitors expressions overwritten on save (now a text input, the checkbox helper only for plain id lists), Deleted picks reaching the three walls, the navbar's `Watch` row captioned Cycle, Do Deletes editable on storage edits (#185), light/audio columns on the control tables (#177), the classic log Component filter as a multi-select (#186). Filed from the reports: zm-api#198, `GET /sessions` returns the PHP session blobs with password hashes to System viewers (the logout modal reads that route and needs four fields).

**Remaining classic gaps worth a browser first:** the events filter form (Chosen single selects, blank first `Id =` term, `StorageDiskSpace`), the event page toolbar (one icon row, legacy's order), the classic PTZ panel's styling and preset modal, picture-click PTZ moves, Montage Review's doubled Monitor select and shared cookies, the full Linked Monitors expression builder, the Control tab's Edit button, legacy's per-user tag recency, Reset in the Menu tab (#197), the role editor's permission tables (#196), the alarm sound (#194), Generate Video until #191/#195.

### 2026-12-06: browser measurement at def7571

R1's measurement (`docs/superpowers/plans/2026-12-05-release-r0-r1.md`, Tasks 3 to 10). Every row was opened in Chrome beside the PHP UI, in both skins, with the rubric unchanged (`legacy-requirements/review-2026-12-06/`, local). The box ran ZoneMinder 1.39.59, the new fidelity reference, and zm-api master 2bf3a04, which also served zm-web on port 8080 (Option D, `docs/DEPLOYMENT.md`). These scores replace the 2026-10-20 code-verified ones.

| Area | Classic | Modern | Scored rows | Note |
|---|---|---|---|---|
| Console | 81.1 (60) | 60.8 (45) | 74 | |
| Watch | 83.6 (48.5) | 79.3 (46) | 58 | 10 of 78 rows untestable (12.8 %), over the 10 % cap, so the area fails whatever its score |
| Events list + Filter + Timeline | 80.8 (80) | 89.4 (88.5) | 99 | |
| Event view + Frames + Stats | 87.8 (86) | 91.8 (90) | 98 | |
| Montage + Cycle + Review | 75.7 (56) | 77.7 (57.5) | 74 | |
| Monitor editor + Zones + Groups | 83.6 (173) | 93.7 (194) | 207 | |
| Options + admin | 76.2 (99) | 84.2 (109.5) | 130 | the report prints 76 and 84 |

Points (Σ) in brackets. Row-weighted over 740 scored rows: classic (60 + 48.5 + 80 + 86 + 56 + 173 + 99) / 740 = 602.5 / 740 = 81.4; modern (45 + 46 + 88.5 + 90 + 57.5 + 194 + 109.5) / 740 = 630.5 / 740 = 85.2.

The code-verified figures were optimistic. Every classic area had been above 85 on 2026-10-20; in a browser only event view is. Classic options fell from 88 to 76.2 and montage from 88.9 to 75.7.

Merged on 2026-12-06. #69 to #74 are in the measured build; #75 to #79 merged after it and are not yet re-scored (R2 Task 0.1):

- #69: the skin script that runs before first paint ships as a hashed file, so the CSP needs no inline script.
- #70: OpenAPI snapshot from the box, 220 paths (`src/test/openapi/openapi.json`).
- #71: watch plays the alarm sound on a new alarm (zm-api#194).
- #72: Options → Menu Reset (zm-api#197).
- #73: a preset's frame rate is sent as a number.
- #74: the role editor's per-group and per-monitor permission tables (zm-api#196).
- #75: an in-page monitor switch on watch starts the new stream; the cycle sidebar stays open; a non-capturing monitor joins the rotation; the modern cycle counter counts the cycle list.
- #76: List Matches on a filter resolves relative dates.
- #77: in-progress events play over HLS; every event autoplays on open; Replay All and Gapless keep playing.
- #78: Montage Review shows events that overlap the window; Cycle and Montage skip non-capturing and deleted monitors; Review gives every non-WebSite monitor a cell.
- #79: modern Clone opens the editor and saves nothing until Create; Clone clears the RTSP stream name in both skins.

Not a gap: "apply the last tag, then play the next event" matches legacy, whose `tagAndNext` applies the first available tag.

Filed during the measurement and the box upgrade: zm-api #304, #305, #306, #311, #312, #313, #318 and #319 (§7). zm-api #230 (a node serves only its own monitors) was fixed on 2026-12-05.

Fixtures left on the box for the re-measure, removed when R2 exits: user 8, monitors 71 to 75, role 1, filter 35, report 3, groups 13 and 14, zones 17 to 19 and 22, and the file `Event-45085-r1-s1.mp4`.

**Next:** `docs/superpowers/plans/2026-12-06-release-r2.md` builds to 87 per skin per area; `docs/superpowers/plans/2026-12-06-release-r3-test-hardening.md` adds the CI guards.

### 2026-12-06: re-measure at 84f9926, then R2 waves 0 to 2

**Re-measure (R2 Tasks 0.1 and 0.2).** The rows #75 to #79 fixed were scored again in Chrome beside the PHP UI, on the box serving `main` at 84f9926. Three fixtures (a WebSite monitor, a manual monitor action, a user with Events None) brought watch from 10 untestable rows to 5 of 78 (6.4 %), so no area is over the 10 % cap. Options LG3 is now blocked on zm-api#305, like console H8.

| Area | Classic | Modern | Scored rows |
|---|---|---|---|
| Console | 81.1 (60) | 61.5 (45.5) | 74 |
| Watch | 84.9 (53.5) | 80.2 (50.5) | 63 |
| Events list + Filter + Timeline | 81.3 (80.5) | 89.9 (89) | 99 |
| Event view + Frames + Stats | 90.8 (89) | 94.9 (93) | 98 |
| Montage + Cycle + Review | 78.6 (60.5) | 79.9 (61.5) | 77 |
| Monitor editor + Zones + Groups | 83.6 (173) | 93.7 (194) | 207 |
| Options + admin | 76.4 (98.5) | 84.5 (109) | 129 |

Row-weighted over 747 scored rows: classic 614.5 / 747 = 82.3; modern 642.5 / 747 = 86.0.

Rows that did not reach the score Task 0.1 expected: watch 43 modern (no monitor list on the page), events F25 in both skins (fixed since by #87), console T4 classic (Clone stays enabled with two rows ticked).

**Merged in R2 waves 0 to 2** (#81 to #92). Each row below was checked in a browser against the box by the agent that built it, beside the PHP UI where the legacy page could be opened. The scores after these merges are sums of those per-row checks. They are not an independent re-measure; that happens at R2 exit.

- #81 (S4): the classic monitor filter bar reads Group; montage labels sit inline; Montage Review has one Monitor select.
- #82 (S7): the Run State dialog opens on the active saved state in one flat list; Save takes only the New State box.
- #83 (S6): each storage area's free space in the classic header, the modern console and Options, Storage.
- #84 (0.3): `docs/MIGRATION.md`, 41 rows the PHP UI serves and 1.0 does not, each with its reason.
- #85 (S5): the modern Filters popover has legacy's terms: Name and Source as regular expressions, runtime Status, groups with their descendants, a Monitor list narrowed by the other terms.
- #86 (S3): classic selects that legacy draws with Chosen behave like Chosen (filter form, events list, Options, monitor editor).
- #87: filter dates are read as wall clocks in the server's time zone and sent as real instants. zm-api compares real UTC since zm-api#16; zm-web had been sending the viewer's wall clock stamped `Z`, so `StartDateTime >= -2 hours` listed nothing east of UTC.
- #88 (S1): classic draws edit controls disabled with legacy's reason for a user who can view but not edit.
- #89 (MON-4): Ratio for all tiles and per tile on the modern montage.
- #90 (MZ-1): Tag Events From ONVIF and Disable Go2RTC audio backchannel in both editors; Save creates a typed manufacturer and model, as legacy does.
- #91 (CON-3): the modern Monitors page opens on a table with selection, sort, a column chooser, page sizes and search, all kept across a reload.
- #92 (OPT-1): Scheduled Tasks at `/settings/cron` in both skins.

| Area | Classic | Modern | Scored rows | Gained (classic / modern) |
|---|---|---|---|---|
| Console | 84.5 (62.5) | 72.3 (53.5) | 74 | +2.5 / +8 |
| Watch | 85.7 (54) | 80.2 (50.5) | 63 | +0.5 / 0 |
| Events list + Filter + Timeline | 84.8 (84) | 90.4 (89.5) | 99 | +3.5 / +0.5 |
| Event view + Frames + Stats | 90.8 (89) | 94.9 (93) | 98 | 0 / 0 |
| Montage + Cycle + Review | 80.5 (62) | 84.4 (65) | 77 | +1.5 / +3.5 |
| Monitor editor + Zones + Groups | 85.5 (177) | 94.7 (196) | 207 | +4 / +2 |
| Options + admin | 81.4 (105) | 87.2 (112.5) | 129 | +6.5 / +3.5 |

Row-weighted over 747 scored rows: classic 633.5 / 747 = 84.8; modern 660 / 747 = 88.4. At 85 or above: classic 3 of 7 (watch, event view, monitor editor), modern 4 of 7 (events, event view, monitor editor, options).

**Merged in R2 wave 3** (#94 to #100), scored the same way: per-row browser checks by the agent that built each change.

- #94 (OPT-3): the modern Settings rail links Control profiles and Privacy; the capability summary lists Iris and White Bal.
- #95 (S2): classic Back follows legacy's rule. It is greyed on a direct load and live after moving inside the app.
- #97 (S8): Export data in six formats on the classic watch events table, the events list in both skins, classic frames and the classic log.
- #98 (MON-2): Montage Review has the Events button, the fps line and All Events; zoom keeps the playhead; legacy URL numbers are read.
- #99 (CON-4): the modern Monitors table has the period counts, legacy's Function wording, Source, Groups and Zones links, the totals footer and a toolbar that fits a phone.
- #96 and #100 fix tests only (the relative-date check, a timer in `TagChips` that fired after unmount).

| Area | Classic | Modern | Scored rows | Gained (classic / modern) |
|---|---|---|---|---|
| Console | 84.5 (62.5) | 83.1 (61.5) | 74 | 0 / +8 |
| Watch | 87.3 (55) | 80.2 (50.5) | 63 | +1 / 0 |
| Events list + Filter + Timeline | 85.4 (84.5) | 90.9 (90) | 99 | +0.5 / +0.5 |
| Event view + Frames + Stats | 91.8 (90) | 94.9 (93) | 98 | +1 / 0 |
| Montage + Cycle + Review | 86.4 (66.5) | 88.3 (68) | 77 | +4.5 / +3 |
| Monitor editor + Zones + Groups | 86.2 (178.5) | 94.7 (196) | 207 | +1.5 / 0 |
| Options + admin | 81.8 (105.5) | 91.5 (118) | 129 | +0.5 / +5.5 |

Row-weighted over 747 scored rows: classic 642.5 / 747 = 86.0; modern 677 / 747 = 90.6. At 85 or above: classic 5 of 7 (console and options are short), modern 5 of 7 (console and watch are short).

**Merged in R2 wave 4** (#102 to #108), scored the same way.

- #102 (CON-1): the classic navbar Log link shows its state colour; an empty period reads `0.00B`; Clone needs exactly one row; group segments open Montage Review for that group. Monitors without a Sequence list first in both skins, as legacy orders them. The classic group filter covers every group below the one picked.
- #103 (MZ-2): the classic editor header links to the monitor's events; Control Type has Edit in both skins; the Go2RTC back channel box is greyed unless Device Class is Camera; a clone gets a new web colour.
- #104 (OPT-2): the log page has a Monitor filter, daemon components link to their monitor, classic has Advanced search and legacy's Clear labels, modern picks several components.
- #105 (W-1): Left and Right switch monitors on watch; Show and Hide Zones; a user without Events view gets no events controls and no events request; classic no longer draws "Monitor is disabled" over a WebSite monitor.
- #107 (MON-1): Pause All in both skins; classic restores a layout's status position and stops scrolled-away tiles at once; WebSite tiles reload on the monitor's Refresh.
- #107 and #108: the viewing timeout reads `ZM_WEB_H_VIEWING_TIMEOUT` and its M and L siblings by `ZM_BANDWIDTH_DEFAULT`, on montage and on watch. Not scored: the box has no timeout set, so rows M24 and watch's timeout row wait for the R2 exit re-measure.
- #106 fixes a test only.

| Area | Classic | Modern | Scored rows | Gained (classic / modern) |
|---|---|---|---|---|
| Console | 87.8 (65) | 83.1 (61.5) | 74 | +2.5 / 0 |
| Watch | 91.3 (57.5) | 84.1 (53) | 63 | +2.5 / +2.5 |
| Events list + Filter + Timeline | 85.4 (84.5) | 90.9 (90) | 99 | 0 / 0 |
| Event view + Frames + Stats | 91.8 (90) | 94.9 (93) | 98 | 0 / 0 |
| Montage + Cycle + Review | 90.9 (70) | 90.9 (70) | 77 | +3.5 / +2 |
| Monitor editor + Zones + Groups | 87.4 (181) | 95.2 (197) | 207 | +2.5 / +1 |
| Options + admin | 84.1 (108.5) | 93.4 (120.5) | 129 | +3 / +2.5 |

Row-weighted over 747 scored rows: classic 656.5 / 747 = 87.9; modern 685 / 747 = 91.7. At 85 or above: classic 6 of 7 (options is short), modern 5 of 7 (console and watch are short).

Two of these points rest on unit tests, not a browser: watch row 60 in modern (the fixture user's password was not at hand) and the modern half of monitor row 144 (clone colour, shared code).

**Merged in R2 wave 5** (#110 to #114), scored the same way.

- #110 (MON-3): the classic cycle stays paused across Next, Previous, a filter change and a reload; the Stream link sits at the right end of the filter header. A saved modern montage layout keeps each tile's ratio.
- #111 (OPT-6): Clone on the control list in both skins, opening the form as "Clone of <name>" as legacy does; the classic toolbar and columns match legacy. The clear buttons on classic Chosen boxes no longer show through a modal's backdrop.
- #112 (CON-2): Restart for the selected monitors and Scan Network in both skins. Restart asks first, where legacy does not. The scan finds ONVIF cameras only; legacy's uses arp. A real restart has not been sent to the box; the request is checked against a stub.
- #113 (EV-3): the classic events toolbar and filter form wording follow legacy; Execute is always shown and disabled until an action is ticked. The events list sends one filter preview per load, not two. The classic events export writes times and sizes as the table shows them.
- #114 (W-2): a live start that fails shows the server's error and Retry after about 7.5 s in both skins (three tries on WebRTC, three on HLS). It used to take about a minute. A 429 never counts as a failure.

| Area | Classic | Modern | Scored rows | Gained (classic / modern) |
|---|---|---|---|---|
| Console | 90.5 (67) | 85.8 (63.5) | 74 | +2 / +2 |
| Watch | 92.1 (58) | 84.9 (53.5) | 63 | +0.5 / +0.5 |
| Events list + Filter + Timeline | 87.9 (87) | 90.9 (90) | 99 | +2.5 / 0 |
| Event view + Frames + Stats | 91.8 (90) | 94.9 (93) | 98 | 0 / 0 |
| Montage + Cycle + Review | 92.2 (71) | 90.9 (70) | 77 | +1 / 0 |
| Monitor editor + Zones + Groups | 87.4 (181) | 95.2 (197) | 207 | 0 / 0 |
| Options + admin | 85.7 (110.5) | 94.2 (121.5) | 129 | +2 / +1 |

Row-weighted over 747 scored rows: classic 664.5 / 747 = 89.0; modern 688.5 / 747 = 92.2. At 85 or above: classic 7 of 7, modern 6 of 7 (watch is at 84.9; W-3 in wave 6 is planned to add 6.5).

**Merged in R2 wave 6 and the last three tasks** (#116 to #123), scored the same way. Every build task in the R2 plan is now merged.

- #116 (OPT-4): classic drops the API Enabled column from the API tab and the Users list, as legacy did; the This Session hint and the failed-login message read as legacy's; option rows follow legacy's order in both skins.
- #117 (OPT-5): options whose hint lists choices are radios (three or fewer) or a select of names, in both skins. All 19 such options on the tabs classic draws match legacy for widget, choices and value.
- #118 (MZ-3): the classic monitor editor shows and hides the analysis, audio detection, Show and RTSP restream fields on legacy's conditions. A save on a monitor that is not a camera writes the Go2RTC back channel flag as 0, as legacy does.
- #119 (CON-5): a Sort mode on the modern Monitors table (drag, or move up and down) that saves the order by legacy's rule, which classic now shares. The monitor export uses ZoneMinder's key names in both skins; `Pass`, `ONVIF_Password`, `OutputCodecName` and `initial_scale` are absent because zm-api has no field for them.
- #120 (W-3): modern watch lists the monitor's newest 20 events in legacy's table (links, delete with confirm, column chooser, export, the open event marked), has the monitor filter and a monitor list behind a disclosure, and its footer shows the stream's real state.
- #121 (CON-6): the modern sidebar follows Options, Menu (order, hidden and renamed entries) inside its three groups; the help links show when `ZM_HOME_ABOUT` is on; the header version has legacy's title.
- #122 (W-4): classic watch has the greyed alarm bell on an Analysing None monitor, Auto in the player select, the player and tracks on the status line, legacy's PTZ panel with a centre stop button and a Control group, and the Set Preset modal.
- #123 (EV-2): double-click opens an event in both skins; the events strip remembers Monitor, Group, start bounds, Notes, Tags and Archived per browser, and a link that carries terms wins. The modern export writes cells as its table shows them.

| Area | Classic | Modern | Scored rows | Gained (classic / modern) |
|---|---|---|---|---|
| Console | 91.2 (67.5) | 91.9 (68) | 74 | +0.5 / +4.5 |
| Watch | 96.8 (61) | 96.8 (61) | 63 | +3 / +7.5 |
| Events list + Filter + Timeline | 89.9 (89) | 92.4 (91.5) | 99 | +2 / +1.5 |
| Event view + Frames + Stats | 91.8 (90) | 94.9 (93) | 98 | 0 / 0 |
| Montage + Cycle + Review | 92.2 (71) | 90.9 (70) | 77 | 0 / 0 |
| Monitor editor + Zones + Groups | 88.4 (183) | 95.2 (197) | 207 | +2 / 0 |
| Options + admin | 88.4 (114) | 95.0 (122.5) | 129 | +3.5 / +1 |

Row-weighted over 747 scored rows: classic 675.5 / 747 = 90.4; modern 703 / 747 = 94.1. Every area is at 87 or above in both skins by these sums. They are still the builders' own per-row checks; the independent re-measure at R2 exit decides whether the bar is met.

Known weak points in these sums, for the re-measure to look at first:

- Modern console H4: the sidebar keeps its groups where legacy's navbar is one flat list. Scored 1 because the plan asked for the groups to stay.
- Watch row 60 in modern and the modern half of monitor row 144 rest on unit tests.
- The viewing timeout (montage M24 and watch) is fixed but unscored: the box has no timeout set.
- A real Restart has never been sent to the box.

Open defect: the seeded check `modern watch lists 20 events with delete and export` crashes the page in CI's Firefox on every run since #120 ("Page crashed", on the seeded monitor that is rotated 270 degrees and holds the open event). Chromium, WebKit and mobile Chrome pass. It does not reproduce in Firefox on macOS. It blocks making `e2e (firefox)` a required check.

Still open from the re-measure and waves 4 to 6:

- WebSite monitors: a `default-src 'self'` policy with no `frame-src` blocks the embedded page, so the frame stays blank on the box.
- Log Advanced search has no PID, File or Line: zm-api cannot filter logs by them (no ticket yet). Options L23 stays at 0.5 in both skins.
- zm-api ignores `null` for `manufacturer_id` and `model_id` in a monitor PATCH, so a monitor cannot be set back to Unknown (no ticket yet).
- zm-api's `/monitor-status/{id}` answers `analysing: true` for a monitor whose row says Analysing None (no ticket yet). The watch page reads the monitor row.
- The modern scan wizard offers "Add camera" but not "Edit first".
- The sidebar's collapse chevron shows inside the phone-width drawer (fixed in #126).

Fixtures added on the box, removed when R2 exits: monitor 77 `zz-r2-website`, monitor action 1 on monitor 72, user 9 `zz_r2_noevents`, manufacturer 26 and model 29 (linked to monitor 73).

### 2026-12-06: independent re-measure at 06ec058 (R2 exit)

Seven measurers who built none of it scored the deployed build beside ZoneMinder 1.39.59 in Chrome, one area each. Each re-scored every row a pull request (#81 to #123) claimed, confirmed every unclaimed row under 1, and re-checked a sample of rows at 1 in both skins for regressions (16 to 40 rows per area). They wrote nothing to real data; saves and deletes were stopped in the browser and their request bodies recorded. Reports: `legacy-requirements/review-2026-12-06/` (local), each with an "R2 exit re-measure" section.

| Area | Classic | Modern | Scored rows | Against the builders' sums (classic / modern) | Untestable |
|---|---|---|---|---|---|
| Console | 89.9 (66.5) | 90.5 (67) | 74 | -1 / -1 | 8.0% |
| Watch | 96.8 (61) | 95.2 (60) | 63 | 0 / -1 | 6.4% |
| Events list + Filter + Timeline | 89.9 (89) | 90.4 (89.5) | 99 | 0 / -2 | 3.7% |
| Event view + Frames + Stats | 91.8 (90) | 94.9 (93) | 98 | 0 / 0 | 8.4% |
| Montage + Cycle + Review | 92.9 (71.5) | 92.2 (71) | 77 | +0.5 / +1 | 2.4% |
| Monitor editor + Zones + Groups | 88.2 (182.5) | 95.2 (197) | 207 | -0.5 / 0 | 0% |
| Options + admin | 88.0 (113.5) | 95.0 (122.5) | 129 | -0.5 / 0 | 4.6% |

Row-weighted over 747 scored rows: classic 674 / 747 = 90.2; modern 700 / 747 = 93.7. **Every area clears 85 in both skins, and every area is under the 10% untestable cap.** The lowest are classic options (88.0) and classic monitor editor (88.2), so every area is also above the planned 87.

Where the measurers scored differently from the builders:

- Console H4 modern, 1 to 0.5: the sidebar follows the operator's menu for hiding and renaming, but order only applies inside its three groups.
- Console T20 classic, 1 to 0.5: classic asks before a Restart; legacy does not.
- Console T2 classic, 1 to 0.5: Scan Network opens an ONVIF modal where legacy goes to its scan page (table, Add and Edit per row, Import CSV).
- Console C5 modern, 1 to 0.5 (a regression from #119): the Monitors table links a monitor that has no stream.
- Watch 43 modern, 1 to 0.5: a pick from the monitor list did not stop a running cycle.
- Events B5, B6, B7 modern, 1 to 0.5 each: the bulk Edit, Export and Download dialogs open inside the bulk bar and hang below the window. Older than R2; the first pass missed it.
- Events F27 modern, 1 to 0.5: Export Matches drops every term when one is server-side only, and offers all events. Older than R2.
- Montage R33 classic, 1 to 0.5: the Events button carries the window only after a monitor is picked.
- Montage M24, 0 to 1 in both skins: with the timeout faked in the browser's copy of the config, both skins stop the streams and ask "Are you still watching?". Not seen with the option really set, and legacy's prompt was not seen.
- Monitor 201 classic, 1 to 0.5: the Events button works but is grey and in the wrong place.
- Options L3 and P1 classic, 1 to 0.5 each: Back stayed live on a direct load of the Log and Reports pages. Options O10 classic, 0.5 to 1: the privacy page has legacy's select.

Rows that had only a unit test behind them now hold in a browser: watch 60 in modern (a user without Events permission) and monitor 144 in modern (clone).

Still unscored: watch 71 (the viewing timeout on the watch page) needs the option set on the box, and a real Restart has not been sent to the box.

Fixes after the re-measure, checked on the box at 5ddebe6 by a measurer who built none of them (`r2-exit/fix-check-5ddebe6.md`, local):

- #126: the sidebar's collapse chevron no longer shows in the phone-width drawer.
- #127: classic Back on the Log and Reports pages is greyed on a direct load (options L3 and P1, 0.5 to 1).
- #128: a pick from the modern monitor list stops the cycle (watch 43, 0.5 to 1).
- #130: modern Monitors links only monitors with a stream (console C5, 0.5 to 1); classic Restart posts at once (T20, 0.5 to 1, seen from the stopped request); Clone and Delete are hidden from a view-only user; group links carry the group to Montage Review; alarm state is read from `GET /monitor-status/{id}`, so nothing is PATCHed to read it.
- #131: the shared dialog renders at the top of the document, so the modern bulk Edit, Export and Download dialogs are centred and usable (events B5, B6 and B7, 0.5 to 1).
- #132: frames list newest first and the frames export writes local time; the classic alarm bell's tooltip and name agree; classic Add New Control greys with a row ticked; the modern Storage Server cell is blank with no server. Monitor 201 in classic is now blue but still sits in the right-hand group, so it stays at 0.5.
- #125: the Firefox crash in the seeded watch check was the test, not the app. Playwright 1.65's Firefox 159 segfaults on two role-and-name queries against a table named through `aria-labelledby`; the check now locates the table by attribute. `e2e (firefox)` passes again.

Two disputed rows were settled without a code change. Events F27 in modern could not be reproduced by any route at 5ddebe6 or on seeded data, and the code had not changed, so it is back at 1; how the first measurer got 562 events is unexplained. Montage R33 in classic is at 1: the toolbar Events button always carried the window, and the first measurer most likely pressed the navigation bar's Events link.

| Area | Classic | Modern | Scored rows |
|---|---|---|---|
| Console | 90.5 (67) | 91.2 (67.5) | 74 |
| Watch | 96.8 (61) | 96.0 (60.5) | 63 |
| Events list + Filter + Timeline | 89.9 (89) | 92.4 (91.5) | 99 |
| Event view + Frames + Stats | 91.8 (90) | 94.9 (93) | 98 |
| Montage + Cycle + Review | 93.5 (72) | 92.2 (71) | 77 |
| Monitor editor + Zones + Groups | 88.2 (182.5) | 95.2 (197) | 207 |
| Options + admin | 88.8 (114.5) | 95.0 (122.5) | 129 |

Row-weighted over 747 scored rows at 5ddebe6: classic 676 / 747 = 90.5; modern 703 / 747 = 94.1. No regression was found on the pages visited, across fifteen dialogs in both skins.

Defects the measurers saw that no row covers and that are not in a fix yet:

- Clone drops the camera password in both skins, because zm-api never returns passwords. A cloned monitor cannot reach a camera that needs one (needs zm-api).
- WebSite monitors: both skins show stream controls (protocol choice, Force Alarm, a zones thumbnail), and the modern console wall tries to stream one.
- The modern monitor counter on watch reads `6/6` on a monitor outside the cycle list.
- Montage Review: All Events pressed within about 1.5 seconds of Live shows the last 30 days for a few seconds before the full range loads.
- Classic Montage Review reads a refresh rate just after load where legacy says "evaluating fps", and keeps `fit=0` from a legacy URL on the next visit.
- A view-only session went back to the login page about 30 minutes after login. Cause not found.
- Event 45085, used by the earlier passes, no longer exists on the box.

### 2026-12-23: R4 parity gaps, built but not yet re-measured

Six areas were built against the rows under 1 in the 2026-12-06 review: the monitor editor, zones and groups, playback (event view, montage, cycle, review), the console and shell, events and filters, and options and admin. **The scores above still stand until someone who built none of this re-measures it in a browser on the box.** Everything below was checked with unit tests and the seeded browser suite only.

New pages in both skins: `/zones` (every monitor's zones), `/monitors/edit?ids=` (several monitors in one save), `/events/export`, `/events/tags`. Old `?view=zones`, `?view=monitors&mids[]=`, `?view=export&eids[]=` and `?view=frames` links reach them.

Found while merging, and fixed:

- Setting a monitor's Server to none reported success and changed nothing: zm-api skips a `null`. The editor sends 0.
- Neither the user's Home View nor `ZM_WEB_HOMEVIEW` applied at sign-in, because the redirect left before either had loaded.
- Safari does not focus a button that is clicked. Typing in a classic single select did nothing after a mouse click, and Escape left the Columns menu open.
- The event playback clock used the browser's timezone and the event's times the server's.
- Monitor filters now outlast the session, so classic montage, review and watch say "N filters on" while the filter row is folded.
- The modern events, log, review, watch and console toolbars ran off the right edge on laptop widths. They wrap.
- A token lasting more than 24.8 days overflowed the refresh timer, which then fired at once.

Differences from legacy kept on purpose: deleting a zone asks first (159), zones sort by measured area (156), the modern title is `<Name> · ZoneMinder` (72), and `/events/export` opened with no selection lists nothing where legacy lists every event.

Partly done:

- E15: relative dates, "or", `!=` and Name terms keep the banner instead of filling the filter strip.
- F36: the filter log panel has no Advanced search and does not remember its columns or page size.
- L9: the timeline's "any tag" and "no tag" read the first 1,000 tagged events.
- S4 in modern: the sidebar expands or collapses, with no top layout. S3: classic has one stylesheet, so there is no CSS select.
- Console T2 and T7, montage M12, and monitor rows 14, 19, 147 and 165.

Waiting on zm-api:

| Row | What is missing |
|---|---|
| Monitor Manufacturer and Model | a set value cannot be cleared: `null` is skipped and `manufacturer_id: 0` answers 500 |
| E1 | `UpdateUserRequest` has no `username`; create refuses spaces and `@` |
| L23 | `GET /logs` has no PID, File or Line filter |
| F24 | sounds can be fetched by name but not listed |
| Export page | zip only: no tar and no compression setting |
| `ZM_USER_SELF_EDIT` | saving your own language or Home View answers 403 |

Not proven: a scheduled monitor action has not been accepted by a real zm-api. The seeded monitor has no control that can switch a light, and the API refused it for that reason.

Older defects seen on the way and left alone: log Start and End, and the montage review dates, are read in the viewer's timezone where legacy uses the server's; `ZM_*_FORMAT_PATTERN` is read as strftime only, where legacy uses ICU patterns.

## 13. Release plan for 1.0 (2026-12-05)

Both skins gate 1.0. The design is `docs/superpowers/specs/2026-12-05-release-1.0-design.md`; it sets the phases, how the 85 is calculated, the browser matrix and the listed omissions. Where it disagrees with Sections 9 and 10 above, it wins.

| Phase | Contents | Exit | Status |
|---|---|---|---|
| **R0** Catch up | Level with upstream; API snapshot re-taken from zmdev; closed zm-api tickets checked against the box and consumed; PR queue cleared | CI green, snapshot matches the box | Done 2026-12-06: upstream levelled, `/sessions` use removed (#60), browser matrix (#61), snapshot re-taken (#70), closed tickets consumed (#64, #71, #72, #74). Plan: `docs/superpowers/plans/2026-12-05-release-r0-r1.md` |
| **R1** Browser measurement | All 671 rows scored in a browser beside the PHP UI, both skins; Firefox and WebKit pass per page; real-device checklist | No row `verified: code`; ranked gap list with estimates | Measured 2026-12-06 in Chrome (§12). Not done: the Firefox and WebKit per-page pass, the device checklist, fixture cleanup (Task 11) |
| **R2** Build to the measured gaps | Modern console, watch, montage and review; classic by rank | Every area at 85 or more in both skins on browser-verified rows | Planned: `docs/superpowers/plans/2026-12-06-release-r2.md` |
| **R3** Test hardening | Five-project browser matrix required in CI; flow coverage manifest; changed-UI check; visual baselines; axe baseline at zero; nightly live run and spec diff | All of those are CI failures, not conventions | Matrix shipped (#61); `e2e (firefox)`, `e2e (webkit)` and `e2e (mobile-chrome)` not yet required, promotion about 2026-12-12. The rest planned: `docs/superpowers/plans/2026-12-06-release-r3-test-hardening.md` |
| **R4** Release preparation | Migration notes, deployment docs followed on a clean machine, CHANGELOG, Section 10 walked with evidence | Section 10 all green | Not planned yet |
| **R5** Release candidate | `v1.0.0-rc.1` as zmdev's only UI; device pass on each rc | At least 14 days, the last 7 with no P0 or P1; then `v1.0.0` | Not planned yet |

Found on 2026-12-05 while writing this: `main` had not moved since 2026-10-30; `/api/v3/sessions` is gone from zm-api (#198) and the logout modal still reads it; zm-api #34, #36, #136, #137, #146, #173 and #191 to #198 are closed upstream but the box's spec shows no route for several of them; CI runs e2e on desktop Chromium and one iPhone-profile file only, with no Firefox project.
