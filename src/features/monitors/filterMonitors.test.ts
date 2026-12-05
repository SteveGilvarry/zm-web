import { describe, expect, it } from 'vitest';
import type { Group } from '@/api/groups';
import type { Monitor } from '@/types';
import type { MonitorRuntime } from './useMonitorStatuses';
import {
  applyMonitorFilter,
  descendantGroupIds,
  filterMonitors,
  type MonitorFilterContext,
  type MonitorFilterSelections,
} from './filterMonitors';

function mk(id: number, name: string, overrides: Partial<Monitor> = {}): Monitor {
  return {
    id,
    name,
    type: 'Ffmpeg',
    capturing: 'Always',
    analysing: 'Always',
    recording: 'OnMotion',
    enabled: 1,
    ...overrides,
  } as unknown as Monitor;
}

const MONS: Monitor[] = [
  mk(1, 'Front Door', { path: 'rtsp://user:pw@198.51.100.7/stream1' }),
  mk(2, 'Driveway East', { path: 'rtsp://192.0.2.15:554/live' }),
  mk(3, 'Back Driveway', { host: 'cam3.lan', path: '/live' }),
  mk(4, 'Yard', { capturing: 'None', type: 'Local', device: '/dev/video0' }),
];

const SEL: MonitorFilterSelections = {
  groupIds: [], name: '', capturing: [], analysing: [], recording: [],
  status: [], source: '', monitorIds: [],
};

function runtime(id: number, status: string): MonitorRuntime {
  return {
    monitorId: id, status, captureFps: 0, analysisFps: 0,
    captureFpsRaw: '0', analysisFpsRaw: '0', bandwidth: 0, updatedOn: '',
  };
}

const CTX: MonitorFilterContext = { groupMembership: new Map() };
const ids = (list: Monitor[]) => list.map((m) => m.id);

describe('filterMonitors: Name', () => {
  it('reads the name as a regular expression when it compiles', () => {
    expect(ids(filterMonitors(MONS, { ...SEL, name: '^Drive' }, CTX))).toEqual([2]);
  });

  it('falls back to a substring when the expression does not compile', () => {
    expect(ids(filterMonitors(MONS, { ...SEL, name: 'Drive(' }, CTX))).toEqual([]);
    expect(ids(filterMonitors(MONS, { ...SEL, name: 'driveway' }, CTX))).toEqual([2, 3]);
  });
});

describe('filterMonitors: Group', () => {
  const groups = [
    { id: 13, name: 'Site', parent_id: null },
    { id: 14, name: 'Gate', parent_id: 13 },
    { id: 15, name: 'Post', parent_id: 14 },
  ] as unknown as Group[];
  const membership = new Map<number, Set<number>>([
    [14, new Set([2])],
    [15, new Set([3])],
  ]);

  it('a parent group returns the monitors of its child groups, all the way down', () => {
    const out = filterMonitors(MONS, { ...SEL, groupIds: [13] }, { groupMembership: membership, groups });
    expect(ids(out)).toEqual([2, 3]);
  });

  it('expands to descendants without hanging on a parent loop', () => {
    const loop = [
      { id: 1, name: 'A', parent_id: 2 },
      { id: 2, name: 'B', parent_id: 1 },
    ] as unknown as Group[];
    expect(descendantGroupIds([1], loop).sort()).toEqual([1, 2]);
  });
});

describe('filterMonitors: Status over runtime state', () => {
  const runtimeById = {
    1: runtime(1, 'Connected'),
    2: runtime(2, 'Running'),
    3: runtime(3, 'Unknown'),
  };

  it('Not Capturing returns the monitor whose runtime status says so', () => {
    const out = filterMonitors(MONS, { ...SEL, status: ['Running'] }, { ...CTX, runtimeById });
    expect(ids(out)).toEqual([2]);
  });

  it('a monitor with no runtime row counts as Not Running', () => {
    const out = filterMonitors(MONS, { ...SEL, status: ['NotRunning'] }, { ...CTX, runtimeById });
    expect(ids(out)).toEqual([4]);
  });

  it('shows deleted monitors only while Deleted is picked', () => {
    const pool = [...MONS, mk(9, 'Old Gate', { deleted: 1 })];
    const ctx = { ...CTX, runtimeById };
    expect(ids(filterMonitors(pool, { ...SEL, status: ['Deleted'] }, ctx))).toEqual([9]);
    expect(ids(filterMonitors(pool, { ...SEL, status: ['Connected'] }, ctx))).toEqual([1]);
    expect(ids(filterMonitors(pool, { ...SEL, status: ['Connected', 'Deleted'] }, ctx))).toEqual([1, 9]);
  });
});

describe('filterMonitors: Source', () => {
  it('matches text inside the path', () => {
    expect(ids(filterMonitors(MONS, { ...SEL, source: '192.0.2' }, CTX))).toEqual([2]);
  });

  it('matches the host, and the device of a local camera', () => {
    expect(ids(filterMonitors(MONS, { ...SEL, source: 'cam3' }, CTX))).toEqual([3]);
    expect(ids(filterMonitors(MONS, { ...SEL, source: 'video0' }, CTX))).toEqual([4]);
  });
});

describe('applyMonitorFilter: the Monitor list', () => {
  it('with Capturing = None the Monitor options hold only None monitors', () => {
    const { monitorOptions } = applyMonitorFilter(MONS, { ...SEL, capturing: ['None'] }, CTX);
    expect(ids(monitorOptions)).toEqual([4]);
  });

  it('narrows to the picked monitors that pass the other terms', () => {
    const { filtered } = applyMonitorFilter(MONS, { ...SEL, name: 'Drive', monitorIds: [3, 4] }, CTX);
    expect(ids(filtered)).toEqual([3]);
  });

  it('drops a Monitor pick none of which passes the other terms, as legacy does', () => {
    const { filtered } = applyMonitorFilter(MONS, { ...SEL, name: 'Drive', monitorIds: [4] }, CTX);
    expect(ids(filtered)).toEqual([2, 3]);
  });
});
