/**
 * Wall clock in an IANA zone <-> epoch. Every case pins its zone, so the
 * results do not depend on the machine running the suite (CI also runs it
 * at TZ=Pacific/Kiritimati).
 */
import { describe, expect, it } from 'vitest';
import { addCalendar, wallClockToEpoch, zonedParts } from './timezone';

const iso = (ms: number) => new Date(ms).toISOString();

describe('zonedParts', () => {
  it('reads an instant as the wall clock of a zone', () => {
    const ms = Date.parse('2026-12-05T20:50:57Z');
    expect(zonedParts(ms, 'Australia/Melbourne')).toEqual({
      year: 2026, month: 12, day: 6, hour: 7, minute: 50, second: 57, weekday: 0,
    });
    expect(zonedParts(ms, 'America/Los_Angeles')).toMatchObject({ day: 5, hour: 12, weekday: 6 });
    expect(zonedParts(ms, 'UTC')).toMatchObject({ day: 5, hour: 20, weekday: 6 });
  });

  it('writes midnight as hour 0, not 24', () => {
    expect(zonedParts(Date.parse('2026-05-24T00:00:00Z'), 'UTC').hour).toBe(0);
  });

  it('falls back to the viewer zone for a blank or unknown zone', () => {
    const ms = Date.parse('2026-05-24T12:00:00Z');
    const viewer = zonedParts(ms);
    expect(zonedParts(ms, '')).toEqual(viewer);
    expect(zonedParts(ms, 'Not/AZone')).toEqual(viewer);
  });
});

describe('wallClockToEpoch', () => {
  const wall = (s: string) => {
    const [d, t = '00:00:00'] = s.split(' ');
    const [year, month, day] = d.split('-').map(Number);
    const [hour, minute, second = 0] = t.split(':').map(Number);
    return { year, month, day, hour, minute, second };
  };

  it.each([
    ['Australia/Melbourne', '2026-12-06 07:50:57', '2026-12-05T20:50:57.000Z'], // UTC+11
    ['America/Los_Angeles', '2026-12-06 07:50:57', '2026-12-06T15:50:57.000Z'], // UTC-8
    ['UTC',                 '2026-12-06 07:50:57', '2026-12-06T07:50:57.000Z'],
    ['Pacific/Kiritimati',  '2026-12-06 07:50:57', '2026-12-05T17:50:57.000Z'], // UTC+14
    ['Asia/Kolkata',        '2026-12-06 07:50:57', '2026-12-06T02:20:57.000Z'], // UTC+5:30
  ])('%s %s is %s', (zone, w, expected) => {
    expect(iso(wallClockToEpoch(wall(w), zone))).toBe(expected);
  });

  it('round-trips through zonedParts', () => {
    const ms = Date.parse('2026-07-01T03:04:05Z');
    for (const zone of ['Australia/Melbourne', 'America/Los_Angeles', 'Europe/London', 'UTC']) {
      expect(wallClockToEpoch(zonedParts(ms, zone), zone)).toBe(ms);
    }
  });

  it('normalises overflowing fields like Date.UTC does', () => {
    expect(iso(wallClockToEpoch({ ...wall('2026-01-31 12:00'), month: 2 }, 'UTC')))
      .toBe('2026-03-03T12:00:00.000Z');
  });

  describe('daylight saving', () => {
    it('a skipped wall clock moves forward by the gap (spring forward)', () => {
      // Los Angeles skips 02:00-03:00 on 2026-03-08; 02:30 becomes 03:30 PDT.
      expect(iso(wallClockToEpoch(wall('2026-03-08 02:30'), 'America/Los_Angeles')))
        .toBe('2026-03-08T10:30:00.000Z');
      // Melbourne skips 02:00-03:00 on 2026-10-04; 02:15 becomes 03:15 AEDT.
      expect(iso(wallClockToEpoch(wall('2026-10-04 02:15'), 'Australia/Melbourne')))
        .toBe('2026-10-03T16:15:00.000Z');
    });

    it('a repeated wall clock takes the first occurrence (fall back)', () => {
      // Los Angeles repeats 01:00-02:00 on 2026-11-01; first 01:30 is PDT.
      expect(iso(wallClockToEpoch(wall('2026-11-01 01:30'), 'America/Los_Angeles')))
        .toBe('2026-11-01T08:30:00.000Z');
      // Melbourne repeats 02:00-03:00 on 2026-04-05; first 02:30 is AEDT.
      expect(iso(wallClockToEpoch(wall('2026-04-05 02:30'), 'Australia/Melbourne')))
        .toBe('2026-04-04T15:30:00.000Z');
    });

    it('either side of a change keeps its own offset', () => {
      expect(iso(wallClockToEpoch(wall('2026-03-08 01:59:59'), 'America/Los_Angeles')))
        .toBe('2026-03-08T09:59:59.000Z');
      expect(iso(wallClockToEpoch(wall('2026-03-08 03:00'), 'America/Los_Angeles')))
        .toBe('2026-03-08T10:00:00.000Z');
    });
  });
});

describe('addCalendar', () => {
  it('adds days on the zone calendar, keeping the wall clock across a change', () => {
    // 2026-03-07 12:00 PST plus one day is 2026-03-08 12:00 PDT: 23 hours later.
    const from = Date.parse('2026-03-07T20:00:00Z');
    const to = addCalendar(from, { days: 1 }, 'America/Los_Angeles');
    expect(iso(to)).toBe('2026-03-08T19:00:00.000Z');
  });

  it('adds months and years, overflowing the way strtotime does', () => {
    const jan31 = Date.parse('2026-01-31T01:00:00Z'); // 12:00 in Melbourne
    expect(iso(addCalendar(jan31, { months: 1 }, 'Australia/Melbourne')))
      .toBe('2026-03-03T01:00:00.000Z');
    expect(iso(addCalendar(jan31, { years: -1 }, 'Australia/Melbourne')))
      .toBe('2025-01-31T01:00:00.000Z');
  });

  it('can set the time of day, for midnight', () => {
    const ms = Date.parse('2026-12-05T20:50:57Z'); // 07:50:57 on the 6th in Melbourne
    expect(iso(addCalendar(ms, { days: -1, midnight: true }, 'Australia/Melbourne')))
      .toBe('2026-12-04T13:00:00.000Z'); // 00:00 on the 5th, AEDT
    expect(iso(addCalendar(ms, { midnight: true }, 'America/Los_Angeles')))
      .toBe('2026-12-05T08:00:00.000Z'); // 00:00 on the 5th, PST
  });
});
