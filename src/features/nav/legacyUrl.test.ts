import { exportIdsFromSearch, parseEventsExportSearch } from '@/features/events/eventsSearch';
import { describe, expect, it } from 'vitest';
import { mapLegacyUrl, targetHref } from './legacyUrl';

const map = (qs: string, path = '/') => mapLegacyUrl(path, qs);

describe('mapLegacyUrl', () => {
  it('returns null for non-legacy URLs', () => {
    expect(map('')).toBeNull();
    expect(map('?skin=classic')).toBeNull();
    expect(map('?monitor_id=3', '/events')).toBeNull();
  });

  it('sends a bare index.php to the console', () => {
    expect(map('', '/index.php')).toEqual({ to: '/', search: {} });
    expect(map('', '/zm/index.php')).toEqual({ to: '/', search: {} });
    expect(map('?view=nonsense', '/index.php')).toEqual({ to: '/', search: {} });
    expect(map('?view=nonsense', '/')).toBeNull();
  });

  it('maps watch / monitor / zones', () => {
    expect(map('?view=watch&mid=4')).toEqual({ to: '/monitors/4', search: {} });
    expect(map('?view=monitor&mid=4')).toEqual({ to: '/monitors/4', search: { edit: true } });
    expect(map('?view=monitor')).toEqual({ to: '/monitors', search: { new: true } });
    expect(map('?view=monitors&mids[]=4&mids[]=7')).toEqual({ to: '/monitors/edit', search: { ids: '4,7' } });
    expect(map('?view=monitors')).toEqual({ to: '/monitors', search: {} });
    // With no monitor, legacy lists every monitor's zones.
    expect(map('?view=zones')).toEqual({ to: '/zones', search: {} });
    expect(map('?view=zones&mid=4')).toEqual({ to: '/monitors/4/zones', search: {} });
    // One zone opens in the editor; zid=0 is legacy's Add New Zone.
    expect(map('?view=zone&mid=4&zid=9')).toEqual({ to: '/monitors/4/zones', search: { zid: 9 } });
    expect(map('?view=zone&mid=4&zid=0')).toEqual({ to: '/monitors/4/zones', search: { zid: 'new' } });
    expect(map('?view=zone&mid=4')).toEqual({ to: '/monitors/4/zones', search: {} });
    expect(map('?view=zone')).toEqual({ to: '/monitors', search: {} });
    expect(map('?view=watch&mid=abc')).toEqual({ to: '/monitors', search: {} });
  });

  it('maps event links (emailed %EPS% form)', () => {
    expect(map('?view=event&eid=1234')).toEqual({ to: '/events/1234', search: {} });
    expect(map('?view=frames&eid=1234')).toEqual({ to: '/events/1234/frames', search: {} });
    expect(map('?view=event')).toEqual({ to: '/events', search: {} });
  });

  it('maps Export with its picked events', () => {
    const target = map('?view=export&eids[]=12&eids[]=9')!;
    expect(target).toEqual({ to: '/events/export', search: { eids: '12,9' } });
    expect(exportIdsFromSearch(parseEventsExportSearch(target.search))).toEqual([12, 9]);
    expect(map('?view=export')).toEqual({ to: '/events', search: {} });
  });

  it('maps the events list and carries over MonitorId / Archived terms only', () => {
    expect(map('?view=events')).toEqual({ to: '/events', search: {} });
    expect(
      map(
        '?view=events&filter[Query][terms][0][attr]=MonitorId&filter[Query][terms][0][op]=%3D&filter[Query][terms][0][val]=3' +
          '&filter[Query][terms][1][cnj]=and&filter[Query][terms][1][attr]=Archived&filter[Query][terms][1][op]=%3D&filter[Query][terms][1][val]=1',
      ),
    ).toEqual({ to: '/events', search: { monitor_id: 3, archived: true } });
    // A term the dashboard cannot express is dropped, not mis-mapped.
    expect(
      map('?view=events&filter[Query][terms][0][attr]=StartDateTime&filter[Query][terms][0][op]=>%3D&filter[Query][terms][0][val]=-1+hour'),
    ).toEqual({ to: '/events', search: {} });
    expect(
      map('?view=events&filter[Query][terms][0][attr]=MonitorId&filter[Query][terms][0][op]=!%3D&filter[Query][terms][0][val]=3'),
    ).toEqual({ to: '/events', search: {} });
  });

  it('maps the filter row\'s GroupId[] on montage, montagereview and cycle', () => {
    for (const view of ['montage', 'montagereview', 'cycle']) {
      const to = `/${view}`;
      expect(map(`?view=${view}&GroupId[]=2`)).toEqual({ to, search: { group: 2 } });
      expect(map(`?view=${view}&GroupId%5B%5D=2&GroupId%5B%5D=5`)).toEqual({ to, search: { group: '2,5' } });
      expect(map(`?view=${view}&GroupId[0]=2&GroupId[1]=x`)).toEqual({ to, search: { group: 2 } });
      expect(map(`?view=${view}&GroupId=3`)).toEqual({ to, search: { group: 3 } });
      expect(map(`?view=${view}&GroupId[]=`)).toEqual({ to, search: {} });
    }
  });

  it('maps montage, montagereview, cycle', () => {
    expect(map('?view=montage')).toEqual({ to: '/montage', search: {} });
    expect(map('?view=montage&group=2')).toEqual({ to: '/montage', search: { group: 2 } });
    // montage.php's own request params: layout, zones, caption, kiosk header.
    expect(map('?view=montage&zmMontageLayout=7&showZones=1&monitorStatusPositionSelected=showOnHover&header=0')).toEqual({
      to: '/montage',
      search: { layout: 7, show_zones: 1, status_position: 'showOnHover', header: '0' },
    });
    expect(map('?view=montage&showZones=0')).toEqual({ to: '/montage', search: { show_zones: 0 } });
    expect(
      map('?view=montagereview&MonitorId=5&minTime=2026-08-01T00:00:00&maxTime=2026-08-02T00:00:00'),
    ).toEqual({
      to: '/montagereview',
      search: { monitor_id: 5, min_time: '2026-08-01T00:00:00', max_time: '2026-08-02T00:00:00' },
    });
    expect(map('?view=cycle&mid=2')).toEqual({ to: '/cycle', search: { monitor_id: 2 } });
    expect(map('?view=cycle')).toEqual({ to: '/cycle', search: {} });
  });

  it('maps the timeline with its filter and window', () => {
    expect(map('?view=timeline')).toEqual({ to: '/timeline', search: {} });
    expect(
      map('?view=timeline&filter[Query][terms][0][attr]=MonitorId&filter[Query][terms][0][op]=%3D&filter[Query][terms][0][val]=3'
        + '&midTime=2026-08-21%2014:00:00&range=7200'),
    ).toEqual({
      to: '/timeline',
      search: { monitor_id: 3, mid_time: '2026-08-21 14:00:00', range: 7200 },
    });
    expect(map('?view=timeline&minTime=2026-08-21%2000:00:00&maxTime=2026-08-21%2023:59:59')).toEqual({
      to: '/timeline',
      search: { min_time: '2026-08-21 00:00:00', max_time: '2026-08-21 23:59:59' },
    });
  });

  it('maps options tabs to settings sub-pages', () => {
    expect(map('?view=options')).toEqual({ to: '/settings', search: {} });
    expect(map('?view=options&tab=users')).toEqual({ to: '/settings/users', search: {} });
    expect(map('?view=options&tab=servers')).toEqual({ to: '/settings/servers', search: {} });
    expect(map('?view=options&tab=storage')).toEqual({ to: '/settings/storage', search: {} });
    expect(map('?view=options&tab=control')).toEqual({ to: '/settings/ptz-controls', search: {} });
    expect(map('?view=options&tab=privacy')).toEqual({ to: '/settings/privacy', search: {} });
    expect(map('?view=options&tab=roles')).toEqual({ to: '/settings/roles', search: {} });
    expect(map('?view=options&tab=encoderTemplates')).toEqual({ to: '/settings/encoder-templates', search: {} });
    expect(map('?view=options&tab=menu')).toEqual({ to: '/settings/menu', search: {} });
    expect(map('?view=options&tab=cron')).toEqual({ to: '/settings/cron', search: {} });
    expect(map('?view=cron')).toEqual({ to: '/settings/cron', search: {} });
    expect(map('?view=options&tab=mqtt')).toEqual({ to: '/settings', search: { tab: 'mqtt' } });
    expect(map('?view=state')).toEqual({ to: '/settings/state', search: {} });
    expect(map('?view=user&uid=7')).toEqual({ to: '/settings/users', search: { uid: 7 } });
    expect(map('?view=role&rid=3')).toEqual({ to: '/settings/roles/3', search: {} });
    expect(map('?view=role')).toEqual({ to: '/settings/roles', search: {} });
    expect(map('?view=controlcaps')).toEqual({ to: '/settings/ptz-controls', search: {} });
  });

  it('maps filters, logs, groups, reports, audit, console', () => {
    expect(map('?view=filter&Id=9')).toEqual({ to: '/filters', search: { id: 9 } });
    expect(map('?view=filter')).toEqual({ to: '/filters', search: {} });
    expect(map('?view=log')).toEqual({ to: '/logs', search: {} });
    expect(map('?view=groups')).toEqual({ to: '/groups', search: {} });
    expect(map('?view=reports')).toEqual({ to: '/reports', search: {} });
    expect(map('?view=report&id=3')).toEqual({ to: '/reports/3', search: {} });
    expect(map('?view=report_event_audit')).toEqual({ to: '/audit', search: {} });
    expect(map('?view=console')).toEqual({ to: '/', search: {} });
    expect(map('?view=logout')).toEqual({ to: '/login', search: {} });
  });
});

describe('targetHref', () => {
  it('serialises with sorted keys and no trailing ?', () => {
    expect(targetHref({ to: '/events', search: {} })).toBe('/events');
    expect(targetHref({ to: '/events', search: { monitor_id: 3, archived: true } })).toBe(
      '/events?archived=true&monitor_id=3',
    );
  });
});
