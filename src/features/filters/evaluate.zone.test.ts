/**
 * The client evaluator compares real instants and decomposes Date, Time and
 * Weekday in the filter zone, as MySQL does for the daemon in ZM_TIMEZONE.
 * The event is the dev-box one: 07:50:57 on Sunday 6 December in Melbourne,
 * which zm-api returns as `2026-12-05T20:50:57Z`.
 */
import { describe, expect, it } from 'vitest';
import { evaluateFilter } from './evaluate';
import type { FilterTerm } from '@/api/filters';
import type { ZmEvent } from '@/types';

const event = {
  id: 1, monitor_id: 1, name: 'Event', frames: 1, alarm_frames: 0, tot_score: 0,
  start_date_time: '2026-12-05T20:50:57Z',
  end_date_time: '2026-12-05T20:51:30Z',
} as unknown as ZmEvent;

// 09:50:57 in Melbourne, two hours after the event.
const now = new Date('2026-12-05T22:50:57Z');

const hit = (term: Omit<FilterTerm, 'cnj'>, timeZone?: string) =>
  evaluateFilter({ terms: [term as FilterTerm] }, [event], { now, timeZone }).length === 1;

describe('evaluateFilter in the filter zone', () => {
  it.each(['Australia/Melbourne', 'America/Los_Angeles', 'UTC', 'Pacific/Kiritimati'])(
    'StartDateTime >= -2 hours compares real instants in %s',
    (zone) => {
      expect(hit({ attr: 'StartDateTime', op: '>=', val: '-2 hours' }, zone)).toBe(true);
      expect(hit({ attr: 'StartDateTime', op: '>=', val: '-1 hour' }, zone)).toBe(false);
    },
  );

  it('an absolute value is a wall clock in the filter zone', () => {
    const term = { attr: 'StartDateTime', op: '>=', val: '2026-12-06 07:00' } as const;
    expect(hit(term, 'Australia/Melbourne')).toBe(true);   // 07:00 AEDT is before 07:50 AEDT
    expect(hit(term, 'America/Los_Angeles')).toBe(false);  // 07:00 PST on the 6th is a day later
    expect(hit(term, 'UTC')).toBe(false);
  });

  it('StartDate, StartTime and StartWeekday decompose in the filter zone', () => {
    expect(hit({ attr: 'StartDate', op: '=', val: '2026-12-06' }, 'Australia/Melbourne')).toBe(true);
    expect(hit({ attr: 'StartDate', op: '=', val: '2026-12-05' }, 'America/Los_Angeles')).toBe(true);
    expect(hit({ attr: 'StartTime', op: '>=', val: '07:00' }, 'Australia/Melbourne')).toBe(true);
    expect(hit({ attr: 'StartTime', op: '<', val: '08:00' }, 'Australia/Melbourne')).toBe(true);
    expect(hit({ attr: 'StartTime', op: '>=', val: '12:00' }, 'America/Los_Angeles')).toBe(true);
    expect(hit({ attr: 'StartTime', op: '>=', val: '21:00' }, 'UTC')).toBe(false);
    // MySQL WEEKDAY(): Sunday is 6, Saturday is 5.
    expect(hit({ attr: 'StartWeekday', op: '=', val: '6' }, 'Australia/Melbourne')).toBe(true);
    expect(hit({ attr: 'StartWeekday', op: '=', val: '5' }, 'America/Los_Angeles')).toBe(true);
    expect(hit({ attr: 'EndWeekday', op: '=', val: '5' }, 'UTC')).toBe(true);
  });

  it('a StartDate relative value lands on the filter zone\'s calendar', () => {
    expect(hit({ attr: 'StartDate', op: '=', val: 'today' }, 'Australia/Melbourne')).toBe(true);
    expect(hit({ attr: 'StartDate', op: '=', val: 'today' }, 'America/Los_Angeles')).toBe(true);
    expect(hit({ attr: 'StartDate', op: '=', val: 'yesterday' }, 'Australia/Melbourne')).toBe(false);
  });

  it('Current* attributes read the clock in the filter zone', () => {
    expect(hit({ attr: 'CurrentDate', op: '=', val: '2026-12-06' }, 'Australia/Melbourne')).toBe(true);
    expect(hit({ attr: 'CurrentTime', op: '<', val: '10:00' }, 'Australia/Melbourne')).toBe(true);
    expect(hit({ attr: 'CurrentWeekday', op: '=', val: '5' }, 'America/Los_Angeles')).toBe(true);
  });
});
