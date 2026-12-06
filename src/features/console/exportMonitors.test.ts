/**
 * Legacy EXPORT (ajax/console.php `exportMonitorsJSON`): live monitors in
 * Sequence order, instance fields dropped, group names and zones attached.
 */
import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { Monitor } from '@/types';
import type { Zone } from '@/api/zones';
import { useAuthStore } from '@/stores/auth';
import { buildMonitorsExport, fetchMonitorsExport, isoLocal } from './exportMonitors';

const mon = (over: Partial<Monitor>) => ({
  id: 1, name: 'Cam', sequence: 1, server_id: 2, storage_id: 3, zone_count: 1, deleted: false,
  capturing: 'Always', path: 'rtsp://x', ...over,
}) as unknown as Monitor;
const zone = (over: Partial<Zone>) => ({ id: 10, monitor_id: 1, name: 'All', type: 'Active', ...over }) as unknown as Zone;

describe('buildMonitorsExport', () => {
  it('drops instance fields, orders by sequence, skips deleted, attaches groups and zones', () => {
    const doc = buildMonitorsExport({
      version: '1.39.41',
      now: new Date('2026-10-18T12:00:00Z'),
      monitors: [mon({ id: 2, name: 'Back', sequence: 2 }), mon({ id: 1, name: 'Front', sequence: 1 }), mon({ id: 3, deleted: true })],
      zonesByMonitor: { 1: [zone({})] },
      groups: [{ id: 5, name: 'Outside' }],
      groupMonitors: [{ id: 1, group_id: 5, monitor_id: 1 }, { id: 2, group_id: 99, monitor_id: 1 }],
    });
    expect(doc.version).toBe('1.39.41');
    expect(doc.monitors.map((m) => m.Name)).toEqual(['Front', 'Back']);
    const front = doc.monitors[0];
    for (const k of ['Id', 'Deleted', 'ServerId', 'StorageId', 'Sequence', 'ZoneCount', 'id', 'name', 'sequence']) {
      expect(front).not.toHaveProperty(k);
    }
    expect(front).toMatchObject({ Capturing: 'Always', Path: 'rtsp://x', Groups: ['Outside'], GroupIds: [5, 99] });
    expect(front.Zones).toEqual([expect.objectContaining({ Name: 'All', Type: 'Active' })]);
    expect(front.Zones[0]).not.toHaveProperty('Id');
    expect(front.Zones[0]).not.toHaveProperty('MonitorId');
    expect(doc.monitors[1]).toMatchObject({ Groups: [], GroupIds: [], Zones: [] });
  });

  it('writes ZoneMinder\'s column names in Monitor.php order, Groups and Zones last', () => {
    const doc = buildMonitorsExport({
      version: '1.39.59', now: new Date('2026-10-18T12:00:00Z'),
      monitors: [mon({ notes: '', model_id: null, manufacturer_id: 7, onvif_url: 'http://cam/onvif', rtsp2_web_enabled: 1, save_jpe_gs: 3, initial_scale: 100 } as Partial<Monitor>)],
      zonesByMonitor: {}, groups: [], groupMonitors: [],
    });
    const keys = Object.keys(doc.monitors[0]);
    expect(keys.slice(0, 4)).toEqual(['Name', 'Notes', 'ManufacturerId', 'ModelId']);
    expect(keys.slice(-2)).toEqual(['Groups', 'Zones']);
    expect(doc.monitors[0]).toMatchObject({ ManufacturerId: 7, ONVIF_URL: 'http://cam/onvif', RTSP2WebEnabled: 1, SaveJPEGs: 3 });
    // Legacy's keys that zm-api serves no field for stay out rather than being made up.
    for (const k of ['Pass', 'ONVIF_Password', 'OutputCodecName', 'initial_scale']) expect(keys).not.toContain(k);
    // Fields zm-api adds that legacy's Monitor has no column for stay out too.
    expect(keys).not.toContain('function');
    expect(keys).not.toContain('Function');
    expect(keys.every((k) => !/^[a-z]+_[a-z]/.test(k) || k === 'use_Amcrest_API')).toBe(true);
  });

  it('stamps exported the way PHP date(\'c\') does: seconds and the local offset', () => {
    const doc = buildMonitorsExport({
      version: '1.39.59', now: new Date('2026-10-18T12:00:00.250Z'),
      monitors: [], zonesByMonitor: {}, groups: [], groupMonitors: [],
    });
    expect(Object.keys(doc)).toEqual(['version', 'exported', 'monitors']);
    expect(doc.exported).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
    expect(new Date(doc.exported).getTime()).toBe(new Date('2026-10-18T12:00:00Z').getTime());
  });
});

describe('isoLocal', () => {
  it('prints a negative and a positive offset', () => {
    const at = new Date('2026-10-18T12:00:00Z');
    expect(isoLocal(at, -600)).toBe('2026-10-18T22:00:00+10:00');
    expect(isoLocal(at, 330)).toBe('2026-10-18T06:30:00-05:30');
    expect(isoLocal(at, 0)).toBe('2026-10-18T12:00:00+00:00');
  });
});

const paged = (items: unknown[]) => HttpResponse.json({ items, total: items.length, per_page: 500, current_page: 1, last_page: 1 });
const zoneCalls: string[] = [];
const server = setupServer(
  http.get('/api/v3/monitors', () => paged([mon({ id: 1 }), mon({ id: 4, deleted: true })])),
  http.get('/api/v3/groups', () => paged([])),
  http.get('/api/v3/groups-monitors', () => paged([])),
  http.get('/api/v3/host/getVersion', () => HttpResponse.json({ version: '1.39.41', api_version: '3', db_version: '1.39.41' })),
  http.get('/api/v3/monitors/:id/zones', ({ params }) => { zoneCalls.push(String(params.id)); return paged([zone({})]); }),
);
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', isAuthenticated: true, user: null });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => server.resetHandlers());
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

describe('fetchMonitorsExport', () => {
  it('asks for zones of live monitors only', async () => {
    const doc = await fetchMonitorsExport(new Date('2026-10-18T12:00:00Z'));
    expect(zoneCalls).toEqual(['1']);
    expect(doc.monitors).toHaveLength(1);
    expect(doc.monitors[0].Zones).toHaveLength(1);
  });
});
