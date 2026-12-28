import type { PageKey } from './types';

/**
 * Runtime list of every page key (types cannot be enumerated at runtime).
 * Keep in sync with `PageKey` in `types.ts`; the registry test checks that
 * the fallback skin implements all of them.
 */
export const ALL_PAGE_KEYS: readonly PageKey[] = [
  'login',
  'console',
  'monitors.list',
  'monitors.edit',
  'monitors.watch',
  'monitors.zones',
  'monitors.detection',
  'monitors.pipeline',
  'zones.all',
  'montage',
  'montagereview',
  'cycle',
  'timeline',
  'events.list',
  'events.detail',
  'events.frames',
  'events.frame',
  'events.stats',
  'events.tags',
  'events.export',
  'filters',
  'groups',
  'logs',
  'reports.list',
  'reports.detail',
  'audit',
  'settings.options',
  'settings.users',
  'settings.servers',
  'settings.storage',
  'settings.state',
  'settings.ptzControls',
  'settings.apiTokens',
  'settings.ai',
  'settings.roles',
  'settings.roles.edit',
  'settings.encoderTemplates',
  'settings.menu',
  'settings.privacy',
  'settings.cron',
];
