# Detection page implementation plan

> **For agentic workers:** use superpowers:executing-plans, task by task.

**Goal:** a page per zm-next monitor that says what it looks for, where, when it records and whether it works.

**Architecture:** one hook (`useDetectionPage`) holds data and verbs. One shared body (`DetectionPage`) lays it out through a `FormLook`, and each skin's page brings its own chrome, as the zm-next settings form does today. The detection form leaves the monitor editor, which keeps a summary and a link.

**Tech stack:** React 19, TanStack Router and Query, Tailwind v4, vitest + MSW, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-detection-page-design.md`. This plan is its first pull request. "Back to default" and the Advanced link come with the second (#163), where the pipeline API calls and page are.

## Global constraints

- Without zm-next, or with an older zm-api, no screen changes and no new request is made.
- The page never writes a pipeline. It writes `/monitors/{id}/detection` only.
- All text through `t()`, logical CSS only, semantic tokens only in modern, no `skin ===` branches.
- Bundle budget: 200 kB JS, 18 kB CSS.

## Review focus

1. Capture or analysis turned off: says it is off and why, never "Working".
2. WebRTC that never connects: the picture falls back to stills, and no box is drawn over an older picture.
3. Leaving with unsaved settings: asks first. Saving, then leaving, doesn't.
4. A refused setting that sits under "More settings": that part opens and shows the message.
5. A rotated camera: zones and boxes land where the camera's own picture has them.

### Task 1: what the page says (pure functions)

**Files:** create `src/features/zmnext/detection/zoneRoles.ts`, `workingState.ts`, `src/features/zmnext/workerText.ts`; modify `src/skins/modern/components/ZmNextPanel.tsx` to use `workerText`; tests beside each.

**Produces:**
- `zoneRoles(zones: Zone[]): { looksIn: Zone[]; ignores: Zone[]; cancels: Zone[]; hides: Zone[] }`. Active, Inclusive and Exclusive look in; Inactive ignores; Preclusive cancels; Privacy hides.
- `workingState(monitor, health: WorkerHealth | undefined, failed: boolean, stored: boolean): Working`, where `Working = { kind: 'captureOff' | 'analysisOff' | 'loading' | 'unknown' | 'down' | 'starting' | 'camera' | 'degraded' | 'ok'; tone: 'ok' | 'warn' | 'danger' | 'idle'; … }`. First match wins, in that order of kinds. A stored pipeline ignores Analysing, so `analysisOff` needs `!stored`.
- `streamStateText(t, state)`, `effectText(t, effect, component)`.

- [ ] Tests: every zone type; each kind, with capture off beating a stopped worker, and a failed camera beating a degraded part.
- [ ] Implement, run `npx vitest run src/features/zmnext src/skins/modern/components`, commit.

### Task 2: the picture

**Files:** modify `src/features/zones/ZonesPicture.tsx` (`player?`, `onPlayerFailed?`, `children` inside the zoom box), `ZoneLiveView.tsx` (`onFailed?`), `src/features/zmnext/DetectionOverlay.tsx` (split out `DetectionBoxes({ monitor, boxes, frame, fullscreen })`), `useLiveDetections.ts` (`enabled = true`); create `src/features/zmnext/detection/DetectionPicture.tsx`.

- [ ] Tests: boxes over WebRTC, none over stills or HLS; a failed stream goes to stills; `enabled: false` opens no stream; the watch page's overlay tests still pass.
- [ ] Implement, run the zones, zmnext and watch tests, commit.

### Task 3: the hook and the page in both skins

**Files:** create `src/features/zmnext/detection/{useDetectionPage.ts,DetectionPage.tsx}`, `src/skins/{modern,classic}/pages/monitors.detection.tsx`, `src/skins/classic/components/formLook.ts` (moved out of `ClassicMonitorEditor.tsx`), `src/routes/monitors/$monitorId_.detection.tsx`; modify `pageKeys.ts`, `types.ts`, `routeComponents.tsx`, `routes.mount.test.tsx`, `SettingsForm.tsx` (`flat?: boolean`, and `only` sets the order), `DetectionSettings.tsx`.

- "Looks for" holds `class_filter`, `conf_threshold`, `still_after`, in that order. "More settings" holds the others flat, and opens itself when one of them has an error.
- Last event: `getEvents({ monitor_id, page_size: 1, sort: 'start_time', direction: 'desc' })`, every 30 s.
- [ ] Tests in both skins: on zmc, on an older zm-api, with a stored pipeline, view-only, change and save, refusal, leaving unsaved, no zones, each kind of zone, each Recording value.
- [ ] Implement, regenerate the route tree, `npm run i18n:extract`, commit.

### Task 4: the ways in, and the editor without the form

**Files:** modify `MonitorEditor.tsx`, `ClassicMonitorEditor.tsx`, `useMonitorEditor.ts` (drops `detection`), `ZmNextPanel.tsx`, classic watch; create `src/features/zmnext/detection/DetectionSummary.tsx`; move the form's tests from `MonitorEditorZmNext.test.tsx` and `ClassicMonitorEditorZmNext.test.tsx` to the page's.

- [ ] Tests: the Analysis tab shows the summary and link on zm-next and nothing on zmc; leaving the editor with unsaved edits asks; no link on the watch page for zmc.
- [ ] Implement, commit.

### Task 5: end to end, and the record

**Files:** `e2e/{routes.ts,routes.spec.ts,flows.ts,zmnext-detection.spec.ts,a11y-baseline.json}`, visual baselines from CI, `CHANGELOG.md`.

- [ ] Flow in each skin: open the page, choose an object, save, see it after a reload.
- [ ] Full unit suite, lint, build, bundle budget, i18n check. Seeded e2e on the fork's CI.
- [ ] Look at both skins and a phone width against warlock's monitor 105, recording left off.
- [ ] One fresh reviewer over the whole branch, then the pull request.
