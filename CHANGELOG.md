# Changelog

All notable changes to zm-web are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semantic versioning](https://semver.org/spec/v2.0.0.html).

zm-web talks only to [zm-api](https://github.com/ZoneMinder/zm-api). Where
a release depends on a backend change, the zm-api issue is named — features
gated on an unreleased backend are shown disabled with a reason rather than
silently doing nothing.

## [Unreleased]

### Added

- A Detection page for each monitor on zm-next: what it looks for, where it
  looks, when it records and whether it is working, beside the live picture.
  The detection settings moved there from the monitor editor. Monitors on
  zmc are unchanged.
- **The stages behind it**, under Advanced on that page: add, move, set up and
  remove what zm-next runs for one monitor, such as tracking, rules, number
  plates and MQTT, or edit it all as JSON. A monitor follows its own settings
  until you save its stages, and can go back to them. Stages can't be saved for
  a monitor with a privacy zone, because zm-api would then record that part.

## [1.0.0-alpha.1] - 2026-12-28

The first published release of zm-web, ZoneMinder's web interface rewritten
without PHP. It is an alpha: try it beside the PHP interface, which keeps
working.

0.9.0 was a milestone in the source and was never published. The lists below are
what changed since then. Its own section in `CHANGELOG.md` has the rest.

### Before you install

- **You need zm-api 3.0.0-alpha.3 or newer, and that needs ZoneMinder 1.39.62.**
  Back up the database first and follow
  [zm-api's install guide](https://zoneminder.github.io/zm-api/getting-started/install.html).
- **Install the zm-web package on the same host.** zm-api then serves the
  interface at `http://your-server:8080/`, and the PHP one stays at `/zm`.
  [Commands for each distro](https://github.com/ZoneMinder/zm-web/blob/v1.0.0-alpha.1/docs/DEPLOYMENT.md#option-d-the-package-served-by-zm-api).
- **If zm-api runs your cameras**, in takeover mode, the package doesn't restart
  it. Restart it yourself when a few seconds without recording is fine.
- **Pick a look** in Settings, Appearance: modern, or classic if you want
  ZoneMinder's own layout.
- [What the PHP interface does that this one doesn't](https://github.com/ZoneMinder/zm-web/blob/v1.0.0-alpha.1/docs/MIGRATION.md),
  and why.

### Known issues

- **Use HTTPS, and don't share copied media links.** The addresses of thumbnails,
  video and live streams contain your login token, so they can end up in proxy
  logs and browser history. The refresh token is kept in the browser's local
  storage. zm-api alpha.3 has what zm-web needs to fix the first part, and
  zm-web doesn't use it yet.
- People have checked the pages in Chrome. In Firefox, Safari and phone-sized
  browsers only automated tests have, and live video on real phones is untested.
- The newest pages have passed automated tests, but nobody has used them on a
  real server yet: editing several monitors at once, all zones on one page, and
  the event Export and Manage Tags pages.
- Cloning a monitor drops the camera's password. Type it in again on the copy.
- A view-only user may be sent back to the login page after about 30 minutes.
- The Log page's Start and End, and Montage Review's dates, use your browser's
  timezone and not the server's.
- Only single-server installs have been tested.
- There are no packages for Ubuntu 22.04, RHEL, Rocky or Alma, because zm-api has
  none. There is no apt, dnf or zypper repository, so download each new version
  from the release page.

### Added

- **Packages for Debian, Ubuntu, Fedora, openSUSE and Arch.** Install one next to
  zm-api and zm-api serves this interface on its own port, with no web server to
  set up. See Option D in `docs/DEPLOYMENT.md`.
- **Monitor tools on the console**: reorder monitors, restart capture on the ones
  you pick, and scan the network for cameras.
- **Tables export** in the six formats the PHP interface offers.
- **Arrow keys switch monitors** on the watch page, and Show Zones draws the zones
  over the picture.
- **Edit several monitors at once**: tick them on the console and press Edit.
- **All zones on one page**, with undo, arrow-key nudging and your own presets.
- **Scheduled monitor actions**, and "Also clone the zones" when cloning.
- **Export and Manage Tags pages** for events, a large preview when you hover
  a thumbnail, and an "All" page size.
- **Zoom in the event player** remembered per monitor, and a stills viewer.
- **Column choosers and table exports** on Reports and Encoder Templates.
- **Navbar styles** in classic (Normal, Collapsed, Left) and a menu that folds
  on narrow screens.
- Links to the PHP UI's zones, multi-monitor, export and frames pages open
  the matching page here.
- **Support for zm-next**, the optional capture and detection engine. Without it
  nothing here changes. It needs a zm-next from 26 December 2026 or later. The
  next items are part of it.
- **zm-next worker status** on the watch page: whether it runs, which camera
  streams are failing and why, and what it is running without. Only monitors
  on zm-next show it.
- **Live detection boxes** over a zm-next monitor's WebRTC picture. Off until
  you turn them on from the watch toolbar; each browser remembers its choice.
- **Choose the capture engine** of a monitor, zmc or zm-next, on the monitor
  editor's General tab. Offered only where zm-next can run; monitors stay on zmc
  until someone switches them.
- **Console status for zm-next monitors** goes by the worker's own status. The
  frame rate is left out while the worker reports none. Alarm state, the alarm
  sound and Force Alarm work as they do for other monitors.
- **Settings for zm-next monitors**: the monitor and zone editors leave out what
  zm-next doesn't use, without changing the saved values, in both skins.
- **Detection settings per monitor** on zm-next, on the monitor editor's
  Analysis tab: model, confidence, objects to look for, motion sensitivity and
  more. Each shows its default and can go back to it.

### Changed

- Monitor filters are kept between sessions. Pages that fold the filters away
  say how many are on.
- Zones are saved in the unit they were stored in, percent or pixels.

### Fixed

- Sign-in goes to your own Home View, then the site's.
- A monitor's Server can be set back to none.
- Safari: selects and the Columns menu respond to the keyboard after a click.
- The playback clock uses the server's timezone.
- Toolbars no longer run off the screen on laptops.
- The event player's controls fit on a portrait camera's picture.

## 0.9.0 - 2026-08-23

The beta milestone from
`docs/PRODUCTION-READINESS-PLAN.md`. Correct, deployable and secure, with
both skins usable. Never tagged or published.

### Added

- **Two real skins on one codebase.** Modern (a content-first ops console)
  and Classic (a reproduction of the ZoneMinder 1.39 layout). A skin is a
  package with its own shell, tokens and one lazy page per route; routes are
  thin lookups and all data lives in shared feature hooks. Classic owns all
  23 pages on legacy layouts.
- **Live viewing** over WebRTC with automatic HLS fallback, including the
  Safari paths, rotated cameras, digital pinch-zoom, a volume control, and
  viewport-gated console thumbnails with a concurrency cap.
- **Montage, Montage Review and Cycle**, with a master clock, per-cell
  playback, event bars, Fit, zoom and pan.
- **Events**: a dense table with server-side sort, a column chooser, bulk
  view / download / edit / archive / delete, CSV export, tags, and a
  per-frame scrubber.
- **Filters** that round-trip ZoneMinder's own `terms` format byte for byte,
  with first-class actions and server-side preview.
- **Administration**: monitor editor at legacy field depth for every source
  type, ONVIF discovery, monitor presets, zones, groups, users, servers,
  storage, PTZ control profiles, logs, the windowed audit report, and the
  ZoneMinder configuration editor.
- **Internationalisation.** Every string extracted (1,739 keys, English text
  as the key), 26 catalogues, RTL via logical CSS with `dir`/`lang` on the
  document, and per-language CLDR plural categories.
- **Permission model** driven by the eight levels in the JWT, gating routes,
  navigation and edit affordances.
- **Deployment**: a multi-stage container serving the build behind nginx with
  `/api` proxying and WebSocket upgrade, a runtime-configurable API base, and
  nginx/Caddy samples. See `docs/DEPLOYMENT.md`.

### Fixed

Every P0 and P1 in the 2026-08-21 gap register except F-23, notably:

- Filter edits never persisted and used a wire format incompatible with
  ZoneMinder's — saving one could have driven `zmfilter.pl` to delete every
  event.
- Add Monitor and Clone both returned 422 against a real backend.
- The zone units toggle rewrote pixel coordinates as percentages and saved
  them, disabling motion detection on affected monitors.
- Storage edits silently failed (PUT to a PATCH-only route).
- `ZM_AUTH_HASH_SECRET` and other private settings rendered in clear.
- Backend-down rendered as "no events found" on 21 of 24 routes.

### Security

- Secrets are masked; camera passwords are write-only.
- `npm audit --omit=dev` is clean and gates CI.
- Referrer policy set; devtools moved out of production dependencies.

### Known gaps

- **F-23**: the refresh token is still in `localStorage`, and media URLs
  carry the session token as a query parameter. Waiting on zm-api#34
  (media-scoped tokens) and zm-api#27 (token revocation).
- **Classic fidelity is unmeasured** against fresh captures of the legacy UI.
- Features gated on open zm-api issues are disabled with a reason: writable
  user permissions (#23), zone motion settings (#22), per-frame images (#26),
  bulk event export (#30), filter execute (#31), audit rollups (#36).

[Unreleased]: https://github.com/ZoneMinder/zm-web/compare/v1.0.0-alpha.1...HEAD
[1.0.0-alpha.1]: https://github.com/ZoneMinder/zm-web/releases/tag/v1.0.0-alpha.1
