import type { PageKey } from './routes';

/**
 * Every operator flow the e2e suite must exercise, in each skin it lists.
 *
 * A flow is something an operator does that crosses more than one control or
 * request: pick a monitor while the cycle runs, clone a monitor, export a
 * filter's matches. A single static assertion is not a flow.
 *
 * `flow-coverage.spec.ts` reads this list. A spec claims a flow with
 * `@flow:<id>` in its test title, plus `@skin:classic`, `@skin:modern`, or
 * `@skin:${skin}` inside a `for (const skin of SKINS)` loop.
 *
 * `rows` are the parity row ids the flow guards, as
 * `<report>:<row>` over the local reports in
 * `legacy-requirements/review-2026-12-06/` (console, watch, events,
 * event-view, montage, monitor, options). The first entries in each group
 * are the flows #69 to #132 fixed or the R2 exit measurers disputed.
 *
 * A flow the seeded stack cannot run (it has no cameras, so no stream ever
 * connects) lists no skins and says why in `note`.
 */
export interface Flow {
  /** kebab-case, `<area>.<what>`, unique. */
  id: string;
  page: PageKey;
  skins: ('classic' | 'modern')[];
  rows?: string[];
  note?: string;
}

const BOTH: Flow['skins'] = ['classic', 'modern'];

export const FLOWS: Flow[] = [
  // Console and the monitors table. Classic `/monitors` renders the console.
  { id: 'monitors.restart', page: 'monitors.list', skins: BOTH, rows: ['console:T20'] },
  { id: 'monitors.clone', page: 'monitors.list', skins: BOTH, rows: ['console:T4', 'monitor:144'] },
  { id: 'monitors.clone-zones', page: 'monitors.list', skins: BOTH, rows: ['monitor:207'] },
  { id: 'monitors.bulk-edit', page: 'monitors.edit', skins: BOTH, rows: ['console:T6'] },
  { id: 'monitors.scan-network', page: 'monitors.list', skins: ['classic'], rows: ['console:T2'] },
  { id: 'monitors.group-link-to-review', page: 'monitors.list', skins: BOTH, rows: ['console:C7'] },
  { id: 'monitors.open-watch', page: 'monitors.list', skins: BOTH, rows: ['console:C2', 'console:C5'] },
  { id: 'monitors.view-only', page: 'monitors.list', skins: BOTH, rows: ['console:T3', 'options:G1'] },
  { id: 'monitors.sort-order', page: 'monitors.list', skins: ['modern'], rows: ['console:T10'] },
  { id: 'monitors.table-state', page: 'monitors.list', skins: ['modern'], rows: ['console:T14', 'console:T17'] },
  { id: 'monitors.footer-events', page: 'monitors.list', skins: ['modern'], rows: ['console:FT3'] },
  { id: 'console.filter-bar', page: 'console', skins: BOTH, rows: ['console:F1', 'console:F11'] },
  { id: 'console.name-regex', page: 'console', skins: ['modern'], rows: ['console:F2'] },
  { id: 'console.sidebar-follows-menu', page: 'console', skins: ['modern'], rows: ['console:H4'] },
  { id: 'console.run-state', page: 'settings.state', skins: BOTH, rows: ['console:M1', 'options:X2'] },

  // Watch, and the monitor editor it opens.
  { id: 'watch.switch-monitor', page: 'monitors.watch', skins: BOTH },
  { id: 'watch.arrow-keys', page: 'monitors.watch', skins: BOTH, rows: ['watch:76'] },
  { id: 'watch.cycle-advances', page: 'monitors.watch', skins: BOTH, rows: ['watch:41', 'watch:42'] },
  { id: 'watch.cycle-pick-stops', page: 'monitors.watch', skins: BOTH, rows: ['watch:43'] },
  { id: 'watch.protocol-switch', page: 'monitors.watch', skins: BOTH, rows: ['watch:15'] },
  { id: 'watch.show-zones', page: 'monitors.watch', skins: BOTH, rows: ['watch:75'] },
  { id: 'watch.force-alarm', page: 'monitors.watch', skins: BOTH, rows: ['watch:7'] },
  { id: 'watch.events-table', page: 'monitors.watch', skins: BOTH, rows: ['watch:61', 'watch:64', 'watch:66', 'watch:67'] },
  { id: 'watch.ptz-stop', page: 'monitors.watch', skins: ['classic'], rows: ['watch:45'] },
  { id: 'watch.stills', page: 'monitors.watch', skins: ['modern'] },
  { id: 'watch.start-failure-retry', page: 'monitors.watch', skins: BOTH, rows: ['watch:21'] },
  { id: 'watch.view-only', page: 'monitors.watch', skins: BOTH, rows: ['watch:74'] },
  { id: 'watch.viewing-timeout', page: 'monitors.watch', skins: BOTH, rows: ['watch:71'] },
  { id: 'watch.classic-back', page: 'monitors.watch', skins: ['classic'], rows: ['watch:2'] },
  {
    id: 'watch.live-video',
    page: 'monitors.watch',
    skins: [],
    rows: ['watch:17'],
    note: 'No cameras on the seeded stack, so /live/<id>/start answers 503 and no player connects. live-playback.spec.ts runs against a real box.',
  },
  {
    id: 'watch.alarm-sound',
    page: 'monitors.watch',
    skins: [],
    rows: ['watch:31a'],
    note: 'Needs a new alarm from a running zmc; the seeded stack has no capture daemons.',
  },
  { id: 'monitor-editor.save-field', page: 'monitors.watch', skins: BOTH, rows: ['watch:4', 'monitor:11'] },
  { id: 'monitor-editor.onvif-tags', page: 'monitors.watch', skins: BOTH, rows: ['monitor:203'] },
  { id: 'monitor-editor.events-link', page: 'monitors.watch', skins: ['classic'], rows: ['monitor:201'] },
  { id: 'monitor-editor.scheduled-action', page: 'monitors.watch', skins: BOTH, rows: ['monitor:206'] },
  { id: 'monitor-editor.analysis-fields', page: 'monitors.watch', skins: ['classic'], rows: ['monitor:58'] },

  // Montage.
  { id: 'montage.viewing-timeout', page: 'montage', skins: BOTH, rows: ['montage:M24'] },
  { id: 'montage.pause-all', page: 'montage', skins: BOTH, rows: ['montage:M30'] },
  { id: 'montage.layout-preset', page: 'montage', skins: ['modern'], rows: ['montage:M10'] },
  { id: 'montage.saved-layout', page: 'montage', skins: ['modern'], rows: ['montage:M10'] },
  { id: 'montage.ratio', page: 'montage', skins: ['modern'], rows: ['montage:M8'] },
  { id: 'montage.group-filter', page: 'montage', skins: ['classic'], rows: ['montage:M2'] },
  { id: 'montage.legacy-group-link', page: 'montage', skins: BOTH, rows: ['montage:M26'] },

  // Cycle.
  { id: 'cycle.transport', page: 'cycle', skins: BOTH, rows: ['montage:C10'] },
  { id: 'cycle.pick', page: 'cycle', skins: BOTH, rows: ['montage:C8'] },
  { id: 'cycle.pause-persists', page: 'cycle', skins: ['classic'], rows: ['montage:C10'] },

  // Montage Review.
  { id: 'review.events-button', page: 'montagereview', skins: BOTH, rows: ['montage:R33'] },
  { id: 'review.overlapping-events', page: 'montagereview', skins: BOTH, rows: ['montage:R34'] },
  { id: 'review.range-buttons', page: 'montagereview', skins: BOTH, rows: ['montage:R17'] },
  { id: 'review.fit-and-scale', page: 'montagereview', skins: ['modern'], rows: ['montage:R20'] },

  // Events list.
  { id: 'events.list-matches-relative-date', page: 'events.list', skins: BOTH, rows: ['events:F25'] },
  { id: 'events.bulk-dialogs-fit', page: 'events.list', skins: BOTH, rows: ['events:B5', 'events:B6', 'events:B7'] },
  { id: 'events.bulk-edit', page: 'events.list', skins: BOTH, rows: ['events:B5'] },
  { id: 'events.bulk-delete', page: 'events.list', skins: BOTH, rows: ['events:B8'] },
  { id: 'events.bulk-archive', page: 'events.list', skins: BOTH, rows: ['events:B3'] },
  { id: 'events.double-click-opens', page: 'events.list', skins: BOTH, rows: ['events:E18'] },
  { id: 'events.strip-remembers', page: 'events.list', skins: BOTH, rows: ['events:E14'] },
  { id: 'events.export', page: 'events.list', skins: BOTH, rows: ['events:T3'] },
  { id: 'events.clear-default-window', page: 'events.list', skins: BOTH, rows: ['events:E8'] },
  { id: 'events.monitor-filter', page: 'events.list', skins: BOTH, rows: ['events:E7'] },
  { id: 'events.sort', page: 'events.list', skins: BOTH, rows: ['events:T9'] },
  { id: 'events.paging', page: 'events.list', skins: BOTH, rows: ['events:T7'] },
  { id: 'events.archived-filter', page: 'events.list', skins: BOTH, rows: ['events:E12'] },
  { id: 'events.name-search', page: 'events.list', skins: BOTH, rows: ['events:T1'] },
  { id: 'events.view-only', page: 'events.list', skins: ['classic'], rows: ['events:B9'] },
  { id: 'events.terms-in-strip', page: 'events.list', skins: BOTH, rows: ['events:E15'] },
  { id: 'events.show-all-rows', page: 'events.list', skins: BOTH, rows: ['events:T4', 'events:T6'] },
  { id: 'events.hover-preview', page: 'events.list', skins: BOTH, rows: ['events:C1'] },
  { id: 'events.manage-tags', page: 'events.tags', skins: BOTH, rows: ['events:E19'] },
  { id: 'events.export-page', page: 'events.export', skins: BOTH, rows: ['events:B6', 'event-view:T5'] },

  // Filters.
  { id: 'filters.export-matches', page: 'filters', skins: BOTH, rows: ['events:F27'] },
  { id: 'filters.debug-count', page: 'filters', skins: BOTH, rows: ['events:F42'] },
  { id: 'filters.tag-action', page: 'filters', skins: BOTH, rows: ['events:F43'] },
  { id: 'filters.crud', page: 'filters', skins: ['modern'], rows: ['events:F30', 'events:F31'] },
  { id: 'filters.preview', page: 'filters', skins: BOTH },
  { id: 'filters.saved-actions', page: 'filters', skins: BOTH, rows: ['events:F17', 'events:F24'] },
  { id: 'filters.unreadable-refused', page: 'filters', skins: BOTH, rows: ['events:F34'] },
  { id: 'filters.choose-filter', page: 'filters', skins: ['classic'], rows: ['events:F1'] },
  { id: 'filters.execute-gate', page: 'filters', skins: ['classic'], rows: ['events:F29'] },

  // Event view.
  { id: 'event.replay-all', page: 'events.detail', skins: BOTH, rows: ['event-view:H3'] },
  { id: 'event.in-progress-hls', page: 'events.detail', skins: BOTH, rows: ['event-view:P4'] },
  { id: 'event.prev-next', page: 'events.detail', skins: BOTH, rows: ['event-view:P12', 'event-view:N1'] },
  { id: 'event.delete-then-next', page: 'events.detail', skins: BOTH, rows: ['event-view:T12'] },
  { id: 'event.archive', page: 'events.detail', skins: BOTH, rows: ['event-view:T3'] },
  { id: 'event.edit', page: 'events.detail', skins: BOTH, rows: ['event-view:T4'] },
  { id: 'event.open-frames', page: 'events.detail', skins: BOTH, rows: ['event-view:T9'] },
  { id: 'event.classic-back', page: 'events.detail', skins: ['classic'], rows: ['event-view:T1'] },
  {
    id: 'event.autoplay',
    page: 'events.detail',
    skins: [],
    rows: ['event-view:P27'],
    note: 'The seeded events have no video files, so nothing plays. live-playback.spec.ts plays one on a real box.',
  },

  // Frames, frame and stats.
  { id: 'events-frames.export', page: 'events.frames', skins: BOTH, rows: ['event-view:F7'] },
  { id: 'events-stats.open-from-frames', page: 'events.stats', skins: BOTH, rows: ['event-view:F13'] },
  { id: 'events-frame.walk', page: 'events.frame', skins: BOTH, rows: ['event-view:V7'] },

  // Timeline.
  { id: 'timeline.open-event', page: 'timeline', skins: BOTH, rows: ['events:L7'] },
  { id: 'timeline.any-tag', page: 'timeline', skins: BOTH, rows: ['events:L9'] },

  // Groups and zones.
  { id: 'groups.create-delete', page: 'groups', skins: BOTH, rows: ['monitor:193', 'monitor:197'] },
  { id: 'zones.save', page: 'monitors.zones', skins: BOTH, rows: ['monitor:162', 'monitor:163'] },
  { id: 'zones.undo', page: 'monitors.zones', skins: BOTH, rows: ['monitor:208', 'monitor:209'] },
  { id: 'zones.presets', page: 'monitors.zones', skins: BOTH, rows: ['monitor:211'] },
  { id: 'detection.save', page: 'monitors.detection', skins: BOTH },
  { id: 'stages.save', page: 'monitors.pipeline', skins: BOTH },
  { id: 'zones.all-open-zone', page: 'zones.all', skins: BOTH, rows: ['console:C16', 'console:FT4'] },

  // Logs.
  { id: 'logs.classic-back', page: 'logs', skins: ['classic'], rows: ['options:L3'] },
  { id: 'logs.monitor-filter', page: 'logs', skins: BOTH, rows: ['options:L21'] },
  { id: 'logs.level-filter', page: 'logs', skins: BOTH, rows: ['options:L8'] },
  { id: 'logs.component-filter', page: 'logs', skins: BOTH, rows: ['options:L7'] },
  { id: 'logs.paging', page: 'logs', skins: BOTH, rows: ['options:L16'] },
  { id: 'logs.date-picker', page: 'logs', skins: ['classic'], rows: ['options:L10'] },
  { id: 'logs.clear-label', page: 'logs', skins: ['classic'], rows: ['options:L4'] },

  // Reports and audit.
  { id: 'reports.classic-back', page: 'reports.list', skins: ['classic'], rows: ['options:P1'] },
  { id: 'reports.table-tools', page: 'reports.list', skins: BOTH, rows: ['options:P4'] },
  { id: 'reports.create', page: 'reports.list', skins: BOTH },
  { id: 'reports.open', page: 'reports.detail', skins: BOTH, rows: ['options:Q2'] },
  { id: 'audit.widen-window', page: 'audit', skins: BOTH },

  // Options and admin.
  { id: 'options.search', page: 'settings.options', skins: BOTH, rows: ['options:O5'] },
  { id: 'options.switch-skin', page: 'settings.options', skins: BOTH, rows: ['options:S2'] },
  { id: 'users.search', page: 'settings.users', skins: BOTH },
  { id: 'users.one-page-form', page: 'settings.users', skins: ['classic'], rows: ['options:U6', 'options:E10', 'options:E12'] },
  { id: 'servers.register-delete', page: 'settings.servers', skins: BOTH, rows: ['options:V2'] },
  { id: 'storage.edit', page: 'settings.storage', skins: BOTH, rows: ['options:T6'] },
  { id: 'ptz-controls.clone', page: 'settings.ptzControls', skins: BOTH, rows: ['options:K10'] },
  { id: 'api-tokens.revoke', page: 'settings.apiTokens', skins: BOTH, rows: ['options:A2'] },
  { id: 'ai.tabs', page: 'settings.ai', skins: BOTH, rows: ['options:I1', 'options:I2', 'options:I3'] },
  { id: 'roles.new', page: 'settings.roles', skins: BOTH, rows: ['options:R1'] },
  { id: 'roles.monitor-permission', page: 'settings.roles.edit', skins: BOTH, rows: ['options:R4'] },
  { id: 'encoder-templates.new', page: 'settings.encoderTemplates', skins: BOTH, rows: ['options:O7'] },
  { id: 'menu.add', page: 'settings.menu', skins: BOTH, rows: ['options:O8'] },
  { id: 'menu.reset', page: 'settings.menu', skins: ['modern'], rows: ['options:O8b'] },
  { id: 'privacy.answer', page: 'settings.privacy', skins: BOTH, rows: ['options:O10'] },
  { id: 'cron.crud', page: 'settings.cron', skins: BOTH, rows: ['options:CR1', 'options:CR2', 'options:CR3'] },

  // Login.
  { id: 'login.sign-in', page: 'login', skins: ['modern'], rows: ['options:LG1'] },
  { id: 'login.bad-credentials', page: 'login', skins: BOTH, rows: ['options:LG2'] },
  { id: 'login.expired-session', page: 'login', skins: ['modern'], rows: ['console:M3'] },
];
