/**
 * Legacy ZoneMinder URL compatibility.
 *
 * The PHP UI addresses everything as `index.php?view=<name>&…`. Bookmarks,
 * emailed event links (`%EPS%`), and the notification scripts all produce
 * them. `mapLegacyUrl` turns such a URL into a dashboard route so those links
 * keep working; the root route applies it before anything renders.
 *
 * Pure: takes a pathname + search string, returns a target or null when the
 * URL is not a legacy one.
 */

import { parseGroupSearch } from '@/features/monitors/groupSearch';
import { monitorIdsParam, parseMonitorIds } from '@/features/monitors/monitorIds';
import { ALL_ZONES_PATH } from './allZones';

export type SearchValue = string | number | boolean;

export interface LegacyTarget {
  to: string;
  search: Record<string, SearchValue>;
}

/** `?view=options&tab=…` → sub-page. Other tabs land on /settings with `tab`. */
const OPTIONS_TABS: Record<string, string> = {
  users: '/settings/users',
  servers: '/settings/servers',
  storage: '/settings/storage',
  control: '/settings/ptz-controls',
  roles: '/settings/roles',
  encoderTemplates: '/settings/encoder-templates',
  menu: '/settings/menu',
  privacy: '/settings/privacy',
  cron: '/settings/cron',
};

const toInt = (v: string | null): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/**
 * The filter row's Group pick (`_monitor_filters.php` `getFilterSelection`):
 * `GroupId=1`, `GroupId[]=1&GroupId[]=2`, or the older `group=1`.
 */
function groupParam(params: URLSearchParams): SearchValue | undefined {
  const ids: string[] = [];
  for (const [key, value] of params) {
    if (/^(GroupId(\[\d*\])?|group)$/.test(key)) ids.push(value);
  }
  return parseGroupSearch(ids.join(','));
}

/** Read legacy `filter[Query][terms][N][attr|op|val]` triples. */
function filterTerms(params: URLSearchParams): Array<{ attr: string; op: string; val: string }> {
  const byIndex = new Map<string, { attr?: string; op?: string; val?: string }>();
  for (const [key, value] of params) {
    const m = /^filter\[Query\]\[terms\]\[(\d+)\]\[(attr|op|val)\]$/.exec(key);
    if (!m) continue;
    const term = byIndex.get(m[1]) ?? {};
    term[m[2] as 'attr' | 'op' | 'val'] = value;
    byIndex.set(m[1], term);
  }
  return [...byIndex.values()]
    .filter((t): t is { attr: string; op: string; val: string } => !!t.attr && !!t.val)
    .map((t) => ({ attr: t.attr, op: t.op ?? '=', val: t.val }));
}

/**
 * Events list: only the terms the dashboard's `/events` search already
 * understands are carried over (MonitorId =, Archived =). Anything else means
 * the link lands on the plain list rather than a wrong subset.
 */
function eventsTarget(params: URLSearchParams): LegacyTarget {
  const search: Record<string, SearchValue> = {};
  for (const term of filterTerms(params)) {
    if (term.op !== '=' && term.op !== '==') continue;
    if (term.attr === 'MonitorId') {
      const id = toInt(term.val);
      if (id != null) search.monitor_id = id;
    } else if (term.attr === 'Archived') {
      search.archived = term.val === '1';
    }
  }
  return { to: '/events', search };
}

export function mapLegacyUrl(pathname: string, searchString: string): LegacyTarget | null {
  const params = new URLSearchParams(searchString.startsWith('?') ? searchString.slice(1) : searchString);
  const view = params.get('view');
  const isIndexPhp = /(^|\/)index\.php$/.test(pathname);
  if (view == null) return isIndexPhp ? { to: '/', search: {} } : null;

  const mid = toInt(params.get('mid'));
  const eid = toInt(params.get('eid'));
  const id = toInt(params.get('id')) ?? toInt(params.get('Id'));

  switch (view) {
    case 'console':
    case 'login':
    case 'postlogin':
      return { to: '/', search: {} };
    case 'logout':
      return { to: '/login', search: {} };
    case 'watch':
      return mid != null ? { to: `/monitors/${mid}`, search: {} } : { to: '/monitors', search: {} };
    case 'monitor':
      // Editor. The watch page hosts it; `edit` asks it to open on load.
      return mid != null
        ? { to: `/monitors/${mid}`, search: { edit: true } }
        : { to: '/monitors', search: { new: true } };
    case 'monitors': {
      const mids = parseMonitorIds([...params].filter(([k]) => /^mids\[\d*\]$/.test(k)).map(([, v]) => v));
      const ids = monitorIdsParam(mids);
      return ids === undefined ? { to: '/monitors', search: {} } : { to: '/monitors/edit', search: { ids } };
    }
    case 'zones':
      return mid != null ? { to: `/monitors/${mid}/zones`, search: {} } : { to: ALL_ZONES_PATH, search: {} };
    case 'zone': {
      if (mid == null) return { to: '/monitors', search: {} };
      // `zid=0` is legacy's Add New Zone.
      const zid = params.get('zid');
      const open = zid == null ? null : zid === '0' ? 'new' : toInt(zid);
      return { to: `/monitors/${mid}/zones`, search: open != null ? { zid: open } : {} };
    }
    case 'frames':
      return eid != null ? { to: `/events/${eid}/frames`, search: {} } : { to: '/events', search: {} };
    case 'event':
    case 'frame':
      return eid != null ? { to: `/events/${eid}`, search: {} } : { to: '/events', search: {} };
    case 'export': {
      // `eids[]=1&eids[]=2` (events.js) or `eid=`. A filter's terms do not all
      // carry over, and exporting too much is worse than picking again.
      const eids = [...params]
        .filter(([k]) => /^eids?(\[\d*\])?$/.test(k)).map(([, v]) => toInt(v)).filter((v) => v != null);
      return eids.length > 0 ? { to: '/events/export', search: { eids: eids.join(',') } } : eventsTarget(params);
    }
    case 'events':
      return eventsTarget(params);
    case 'montage': {
      const search: Record<string, SearchValue> = {};
      const group = groupParam(params);
      if (group != null) search.group = group;
      const layout = toInt(params.get('zmMontageLayout'));
      if (layout != null) search.layout = layout;
      const showZones = params.get('showZones');
      if (showZones != null) search.show_zones = showZones === '1' ? 1 : 0;
      const position = params.get('monitorStatusPositionSelected');
      if (position) search.status_position = position;
      const header = params.get('header');
      if (header) search.header = header;
      return { to: '/montage', search };
    }
    case 'timeline': {
      // The events filter it was opened with, plus the chart's window.
      const search = eventsTarget(params).search;
      const keys = [['minTime', 'min_time'], ['maxTime', 'max_time'], ['midTime', 'mid_time']] as const;
      for (const [legacy, ours] of keys) {
        const value = params.get(legacy);
        if (value) search[ours] = value;
      }
      const range = toInt(params.get('range'));
      if (range) search.range = range;
      return { to: '/timeline', search };
    }
    case 'montagereview': {
      const search: Record<string, SearchValue> = {};
      const monitorId = toInt(params.get('MonitorId') ?? params.get('mid'));
      if (monitorId != null) search.monitor_id = monitorId;
      const group = groupParam(params);
      if (group != null) search.group = group;
      const min = params.get('minTime');
      const max = params.get('maxTime');
      if (min) search.min_time = min;
      if (max) search.max_time = max;
      // Playhead, speed, scale, live and fit ride along unchanged; `z<id>`
      // is one zoom scale per monitor.
      for (const key of ['current', 'speed', 'scale', 'live', 'fit'] as const) {
        const value = params.get(key);
        if (value) search[key] = value;
      }
      for (const [key, value] of params.entries()) {
        if (/^z\d+$/.test(key) && value) search[key] = value;
      }
      return { to: '/montagereview', search };
    }
    case 'cycle': {
      const search: Record<string, SearchValue> = {};
      if (mid != null) search.monitor_id = mid;
      const group = groupParam(params);
      if (group != null) search.group = group;
      return { to: '/cycle', search };
    }
    case 'options': {
      const tab = params.get('tab');
      if (tab && OPTIONS_TABS[tab]) return { to: OPTIONS_TABS[tab], search: {} };
      return { to: '/settings', search: tab ? { tab } : {} };
    }
    case 'state':
      return { to: '/settings/state', search: {} };
    case 'cron':
      return { to: '/settings/cron', search: {} };
    case 'role': {
      const rid = toInt(params.get('rid'));
      return rid != null && rid > 0
        ? { to: `/settings/roles/${rid}`, search: {} }
        : { to: '/settings/roles', search: {} };
    }
    case 'user':
    case 'users': {
      const uid = toInt(params.get('uid'));
      return { to: '/settings/users', search: uid != null ? { uid } : {} };
    }
    case 'server':
    case 'servers':
      return { to: '/settings/servers', search: {} };
    case 'storage':
      return { to: '/settings/storage', search: {} };
    case 'controlcaps':
    case 'controlcap':
      return { to: '/settings/ptz-controls', search: {} };
    case 'filter':
      return { to: '/filters', search: id != null ? { id } : {} };
    case 'log':
      return { to: '/logs', search: {} };
    case 'groups':
    case 'group':
      return { to: '/groups', search: {} };
    case 'reports':
      return { to: '/reports', search: {} };
    case 'report':
      return id != null ? { to: `/reports/${id}`, search: {} } : { to: '/reports', search: {} };
    case 'report_event_audit':
      return { to: '/audit', search: {} };
    default:
      // Unknown legacy view: a PHP path still needs a home; an SPA path is
      // left alone so the router can 404 it honestly.
      return isIndexPhp ? { to: '/', search: {} } : null;
  }
}

/** `{to, search}` → `/path?a=1&b=x` (search keys sorted for stable URLs). */
export function targetHref(target: LegacyTarget): string {
  const qs = new URLSearchParams();
  for (const key of Object.keys(target.search).sort()) qs.set(key, String(target.search[key]));
  const s = qs.toString();
  return s ? `${target.to}?${s}` : target.to;
}
