/**
 * Filter dates are wall clocks in the filter zone (ZM_TIMEZONE, else the
 * viewer's) and go to zm-api as real UTC instants. Measured on the dev box
 * on 2026-12-06: an event that started 07:50:57 in Melbourne (UTC+11) comes
 * back as `2026-12-05T20:50:57Z`, and `start_time gte` compares a real
 * instant. Sending the wall clock with `Z` stuck on listed nothing east of
 * UTC. Every case pins its zone.
 */
import { describe, expect, it } from 'vitest';
import { viewerTimeZone } from '@/lib/datetime';
import { resolveDateValue, toQueryDateTime, toRfc3339 } from './attrs';

// The dev-box moment: 09:50:57 on Sunday 6 December in Melbourne.
const now = new Date('2026-12-05T22:50:57Z');

describe('relative values are offsets from the real instant', () => {
  it.each([
    ['Australia/Melbourne'], // UTC+11
    ['America/Los_Angeles'], // UTC-8
    ['UTC'],
    ['Pacific/Kiritimati'],  // UTC+14
  ])('-2 hours is two real hours ago in %s', (zone) => {
    expect(toQueryDateTime('-2 hours', now, zone)).toBe('2026-12-05T20:50:57Z');
    expect(toQueryDateTime('2 hours ago', now, zone)).toBe('2026-12-05T20:50:57Z');
    expect(toQueryDateTime('+30 minutes', now, zone)).toBe('2026-12-05T23:20:57Z');
    expect(toQueryDateTime('now', now, zone)).toBe('2026-12-05T22:50:57Z');
  });
});

describe('absolute values are wall clocks in the filter zone', () => {
  it.each([
    ['Australia/Melbourne', '2026-12-05T20:00:00Z'],
    ['America/Los_Angeles', '2026-12-06T15:00:00Z'],
    ['UTC',                 '2026-12-06T07:00:00Z'],
  ])('2026-12-06 07:00 in %s is %s', (zone, expected) => {
    expect(toQueryDateTime('2026-12-06 07:00', now, zone)).toBe(expected);
    expect(toQueryDateTime('2026-12-06T07:00', now, zone)).toBe(expected);
    expect(toRfc3339('2026-12-06 07:00:00', zone)).toBe(expected);
  });

  it('a date alone is midnight in the filter zone', () => {
    expect(toQueryDateTime('2026-12-06', now, 'Australia/Melbourne')).toBe('2026-12-05T13:00:00Z');
    expect(toQueryDateTime('2026-12-06', now, 'America/Los_Angeles')).toBe('2026-12-06T08:00:00Z');
  });

  it('the default zone is the viewer\'s', () => {
    const zone = viewerTimeZone();
    expect(toQueryDateTime('2026-12-06 07:00', now)).toBe(toQueryDateTime('2026-12-06 07:00', now, zone));
    expect(toQueryDateTime('today', now)).toBe(toQueryDateTime('today', now, zone));
  });
});

describe('calendar words and day arithmetic follow the filter zone\'s calendar', () => {
  it('today is the filter zone\'s midnight, which can be a different date', () => {
    // 09:50 Sunday in Melbourne is 14:50 Saturday in Los Angeles.
    expect(toQueryDateTime('today', now, 'Australia/Melbourne')).toBe('2026-12-05T13:00:00Z');
    expect(toQueryDateTime('midnight', now, 'Australia/Melbourne')).toBe('2026-12-05T13:00:00Z');
    expect(toQueryDateTime('yesterday', now, 'Australia/Melbourne')).toBe('2026-12-04T13:00:00Z');
    expect(toQueryDateTime('tomorrow', now, 'Australia/Melbourne')).toBe('2026-12-06T13:00:00Z');
    expect(toQueryDateTime('today', now, 'America/Los_Angeles')).toBe('2026-12-05T08:00:00Z');
    expect(toQueryDateTime('today', now, 'UTC')).toBe('2026-12-05T00:00:00Z');
  });

  it('-1 day keeps the wall clock across a daylight-saving change', () => {
    // 12:00 PDT on Monday 9 March 2026; Sunday 8 March sprang forward.
    const monday = new Date('2026-03-09T19:00:00Z');
    expect(resolveDateValue('-1 day', monday, 'America/Los_Angeles'))
      .toBe(Date.parse('2026-03-08T19:00:00Z'));
    // Saturday 7 March was still PST: 12:00 there is 20:00Z.
    expect(resolveDateValue('-2 days', monday, 'America/Los_Angeles'))
      .toBe(Date.parse('2026-03-07T20:00:00Z'));
    // Hours are elapsed time, so -48 hours lands an hour later on the wall.
    expect(resolveDateValue('-48 hours', monday, 'America/Los_Angeles'))
      .toBe(Date.parse('2026-03-07T19:00:00Z'));
  });

  it('weeks, months and years are calendar steps too', () => {
    expect(toQueryDateTime('-1 week', now, 'Australia/Melbourne')).toBe('2026-11-28T22:50:57Z');
    // 6 June is AEST (UTC+10), so the same 09:50:57 wall clock is 23:50:57Z.
    expect(toQueryDateTime('-6 months', now, 'Australia/Melbourne')).toBe('2026-06-05T23:50:57Z');
    expect(toQueryDateTime('-1 year', now, 'Australia/Melbourne')).toBe('2025-12-05T22:50:57Z');
  });
});
