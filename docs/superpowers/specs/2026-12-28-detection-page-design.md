# Detection page for zm-next monitors

_Written 2026-12-28. Status: awaiting approval. Steve picked the approach (B) on
2026-12-28. The details below are proposals until he approves this page._

## Why

PR #163 lets you edit a zm-next monitor's pipeline as a list of stages. Four
reviewers (a home user, an interaction designer, a CCTV engineer and an
accessibility specialist) looked at it. You have to know what a decoder and a
tracker are, type the corners of an area as numbers, and work out for yourself
whether any of it does something. Three of the four wanted plain jobs in front
and the stages behind them. The fourth wanted the list and form reworked.

Someone with a camera wants to say "tell me about people on the driveway" and see
that it works. That is what this page is for.

## Goals

1. One page answers three questions about a camera: what it looks for, where, and
   whether it is working.
2. Nobody needs the stages for that.
3. The stages stay available to people who want them, and can't quietly make a
   camera worse.

## Not in this version

- Line crossing, "stays too long", number plates, faces, sounds, MQTT and
  webhooks as jobs. They come next, see "After this".
- A node diagram. No reviewer wanted one.
- Editing privacy zones in a new way. Privacy masks are parked.
- Settings for many cameras at once.

## What must not happen

- An install without zm-next, or with an older zm-api, looks different from
  today. No link, tab or menu item appears there.
- The page stores a pipeline. Only the Advanced page does that, when asked.
- The page offers something this server can't do without saying what is missing.

## The page

`/monitors/{id}/detection`, in both skins, for monitors on zm-next. The watch page
and the monitor editor's Analysis tab link to it.

```
Front Gate / Detection                                   [Reset] [Save]
+----------------------------------+-----------------------------------+
|                                  | Looks for                         |
|   live picture                   |   person, car                     |
|   zones drawn on it              |   [person x] [car x] [+ Add]      |
|   boxes as things are found      |   How sure it must be    35 %     |
|                                  |   Ignore parked after    30 s     |
|                                  +-----------------------------------+
|                                  | Looks in                          |
|                                  |   Driveway, Porch                 |
|                                  |   Ignores: Street                 |
+----------------------------------+-----------------------------------+
| o Working. Sees: person 91 %     | Records                           |
|   Last event 2 minutes ago       |   When it finds something         |
+----------------------------------+-----------------------------------+
  More settings                                    Advanced: the stages
```

On a phone the picture comes first and the three parts follow in one column.

**Looks for.** The class choice, confidence and parked-object settings that
`/monitors/{id}/detection` already takes. "More settings" holds the rest: only
when something moves, motion sensitivity, frame rate, model, hardware. Every
setting shows its default and can go back to it, as now.

**Looks in.** The monitor's own zones, by name, in three groups: looks in (Active,
Inclusive, Exclusive), ignores (Inactive), and hidden (Privacy). A Preclusive zone
is listed as "movement here cancels the alarm". With no zone it says "the whole
picture". Clicking a zone, in the list or on the picture, opens the zone editor
that exists. This page doesn't get a second one.

**Records.** What the monitor's Recording setting means in words: always, when it
finds something, or never. It links to that setting. "Never" says plainly that
nothing is kept.

**Is it working.** One line under the picture, from the worker's status:

| State | What it says |
|---|---|
| Running, and something is in view | Working. Sees: person 91 % |
| Running, nothing in view | Working. Nothing in view |
| Running without a part | The part and what stops working, in the warning colour |
| Camera fails, worker stopped or gave up | The reason, in the alarm colour, linking to the watch page |
| Analysing is None | Off, because Analysing is None, linking to the setting |

Next to it is when the last event was, linking to that event. zm-api doesn't
store what an event was triggered by, so the page can't say "last person".

**Saving** sends the detection settings and nothing else. The worker takes them at
once. A refused setting is marked and keeps its message until it is fixed.
Leaving with unsaved changes asks first, as the monitor editor does.

**View-only users** see all of it without Save.

**A camera with a stored pipeline** ignores these settings, so the page says "This
camera runs its own stages" and offers Advanced and Back to default. The picture
and the working line stay.

**The Analysis tab** in the monitor editor loses its detection form and shows a
one-line summary with a link here. Two places to set the same thing would
disagree sooner or later.

## Advanced: the stages

PR #163's page, linked from the bottom of this one, with these repairs before it
merges:

1. **It won't save for a camera with privacy zones**, and says why. zm-api drops
   the mask when it runs a stored pipeline, so the camera would be recorded
   unmasked. zm-api isn't changing that for now (Steve, 2026-12-28). It also says
   so if a camera with a stored pipeline has a privacy zone already.
   Adding a privacy zone to such a camera shows the same warning in the zone
   editor.
2. **It starts from the camera's own detection settings.** Today the first save
   goes back to the server's.
3. **It doesn't offer stages that do nothing here.** Some need a frame size zm-api
   doesn't fill in yet, and some need a model the server lacks. They are listed
   apart, with the reason.
4. **It warns about results nobody receives**: a rule without an area or line, and
   rules, plates and faces with no MQTT or webhook to send them.
5. **Each camera gets its own MQTT client id**, because two with the same one keep
   disconnecting each other.
6. **The form**: settings in a sensible order and not by alphabet, normal-sized
   help text, focus moves to a stage when it is added or opened, two screens on a
   phone, and nested stages are nested for screen readers too.
7. Leaving the JSON view with unsaved text asks first, and so does Refresh in
   classic.

## Approaches

| | What | Trade-off |
|---|---|---|
| A | Repair #163's page only | Least work. You still have to understand stages |
| **B** | **A page of plain jobs, stages behind Advanced** | **Two pages to keep. Picked by Steve, 2026-12-28** |
| C | Jobs only | Simplest. New zm-next plugins wait for us to build a job for each |

## How it gets built

- Two pull requests, each useful alone: this page first, then #163 with the
  repairs, rebased on it.
- Data and saving live in one hook that both skins use. It reuses
  `useDetectionSettings`, `SettingsForm`, `useLiveDetections`, `workerHealth`, and
  the live picture and zone drawing the zones pages have.
- No new zm-api work.
- Tests: the hook and both pages, the "not available" cases against today's
  screens, an e2e flow in each skin, accessibility and visual baselines. Then a
  run on warlock's monitor 105, with recording left off.

## After this

Jobs that need more than the detector: an area someone enters or stays in, a line
something crosses, plates, faces, sounds, and where results go. Each is a row on
this page, with its shape on the picture and the missing models named before you
add it. zm-api has to keep them on top of the camera's settings, because today
they need a stored pipeline, which replaces those settings. That gets its own
design, and the fields are agreed with zm-api first.
