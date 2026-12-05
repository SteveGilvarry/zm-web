import { describe, expect, it } from 'vitest';
import type { LogEntry } from '@/api/logs';
import {
  componentMonitorId, dateInputToUnix, logComponentParam, monitorLogComponents, parseLogTime, summarizeLogs,
} from './filter';

function makeLog(over: Partial<LogEntry> = {}): LogEntry {
  return {
    id: 1,
    time_key: '2026-06-01T10:00:00Z',
    level: 0,
    code: 'INF',
    component: 'zmc',
    message: 'starting capture',
    pid: 4321,
    server_id: null,
    file: 'zm_monitor.cpp',
    line: 123,
    ...over,
  };
}

describe('parseLogTime', () => {
  it('parses ISO-8601 strings', () => {
    expect(parseLogTime('2026-06-01T10:00:00Z')).toBe(Date.UTC(2026, 5, 1, 10, 0, 0));
  });

  it('parses Unix epoch seconds (with optional microseconds)', () => {
    // 1704067200 = 2024-01-01T00:00:00Z
    expect(parseLogTime('1704067200')).toBe(1704067200_000);
    expect(parseLogTime('1704067200.5')).toBe(1704067200_500);
  });

  it('returns NaN for unparseable input', () => {
    expect(Number.isNaN(parseLogTime('not-a-date'))).toBe(true);
    expect(Number.isNaN(parseLogTime(''))).toBe(true);
  });
});

// The message search, the date range and the severity threshold are all
// query params now (zm-api#21), so the only thing left here is the
// conversion the toolbar needs to build them.
describe('dateInputToUnix', () => {
  it('returns null for empty input', () => {
    expect(dateInputToUnix('')).toBeNull();
  });

  it('returns null for unparseable input', () => {
    expect(dateInputToUnix('not-a-date')).toBeNull();
  });

  it('converts a datetime-local value to whole Unix seconds', () => {
    expect(dateInputToUnix('2026-06-01T10:30:00Z')).toBe(Date.UTC(2026, 5, 1, 10, 30) / 1000);
  });
});

describe('summarizeLogs', () => {
  it('returns zeros for an empty list', () => {
    expect(summarizeLogs([])).toEqual({ errors: 0, warnings: 0, info: 0, debug: 0 });
  });

  it('buckets entries on ZoneMinder\'s scale (0=INF, -1=WAR, -2=ERR, -3=FAT, -4=PNC, 1+=DBG)', () => {
    const logs = [
      makeLog({ level: -4, code: 'PNC' }),
      makeLog({ level: -3, code: 'FAT' }),
      makeLog({ level: -2, code: 'ERR' }),
      makeLog({ level: -1, code: 'WAR' }),
      makeLog({ level: 0, code: 'INF' }),
      makeLog({ level: 1, code: 'DBG' }),
      makeLog({ level: 3, code: 'DBG' }),
    ];
    expect(summarizeLogs(logs)).toEqual({ errors: 3, warnings: 1, info: 1, debug: 2 });
  });
});

describe('monitorLogComponents', () => {
  it('names the four daemons a monitor logs as (ajax/log.php:267)', () => {
    expect(monitorLogComponents(4)).toEqual(['zmc_m4', 'zma_m4', 'zms_m4', 'zmtrack_m4']);
  });
});

describe('logComponentParam', () => {
  it('is undefined with no component and no monitor', () => {
    expect(logComponentParam([], undefined)).toBeUndefined();
  });
  it('joins the picked components', () => {
    expect(logComponentParam(['web_php', 'zmdc'], undefined)).toBe('web_php,zmdc');
  });
  it('sends the monitor daemons when only a monitor is picked', () => {
    expect(logComponentParam([], 4)).toBe('zmc_m4,zma_m4,zms_m4,zmtrack_m4');
  });
  it('keeps only the picked components that belong to the monitor when both are set', () => {
    expect(logComponentParam(['zmc_m4', 'web_php'], 4)).toBe('zmc_m4');
  });
  it('is null, matching nothing, when the two pick disjoint sets', () => {
    expect(logComponentParam(['web_php'], 4)).toBeNull();
  });
});

describe('componentMonitorId', () => {
  it('reads the monitor id out of a daemon component', () => {
    expect(componentMonitorId('zmc_m4')).toBe(4);
    expect(componentMonitorId('zma_m12')).toBe(12);
    expect(componentMonitorId('zms_m3')).toBe(3);
    expect(componentMonitorId('zmtrack_m7')).toBe(7);
  });
  it('is undefined for anything else', () => {
    expect(componentMonitorId('zmc')).toBeUndefined();
    expect(componentMonitorId('web_php')).toBeUndefined();
    expect(componentMonitorId('zmc_m4x')).toBeUndefined();
    expect(componentMonitorId('xzmc_m4')).toBeUndefined();
  });
});
