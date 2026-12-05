import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import {
  CRON_FREQUENCIES,
  cronFromPickers,
  cronToParts,
  describeSchedule,
  frequencyLabel,
  isValidCronCommand,
  isValidCronSpec,
} from './schedule';

const t = ((s: string, o?: Record<string, string>) =>
  o ? s.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => o[k] ?? '') : s) as unknown as TFunction;

describe('cronFromPickers', () => {
  it('turns "daily at 03:00" into 0 3 * * *', () => {
    expect(cronFromPickers('daily', '03:00')).toBe('0 3 * * *');
  });

  it('maps each frequency to the day-of-week field legacy uses', () => {
    expect(cronFromPickers('weekdays', '23:59')).toBe('59 23 * * 1-5');
    expect(cronFromPickers('weekends', '00:05')).toBe('5 0 * * 0,6');
    expect(cronFromPickers('sunday', '12:30')).toBe('30 12 * * 0');
    expect(cronFromPickers('saturday', '12:30:15')).toBe('30 12 * * 6');
  });

  it('refuses parts that do not describe a time', () => {
    expect(cronFromPickers('', '03:00')).toBeNull();
    expect(cronFromPickers('daily', '')).toBeNull();
    expect(cronFromPickers('daily', '24:00')).toBeNull();
    expect(cronFromPickers('daily', '10:60')).toBeNull();
  });
});

describe('cronToParts', () => {
  it('reads 0 3 * * * back as daily at 03:00', () => {
    expect(cronToParts('0 3 * * *')).toEqual({ frequency: 'daily', hour: 3, minute: 0 });
  });

  it('round-trips every frequency the pickers offer', () => {
    for (const f of CRON_FREQUENCIES) {
      const spec = cronFromPickers(f, '07:45');
      expect(cronToParts(spec!)).toEqual({ frequency: f, hour: 7, minute: 45 });
    }
  });

  it('treats a day-of-week 7 as Sunday', () => {
    expect(cronToParts('0 1 * * 7')).toEqual({ frequency: 'sunday', hour: 1, minute: 0 });
  });

  it('gives null for anything the pickers cannot draw', () => {
    expect(cronToParts('*/5 * * * *')).toBeNull();
    expect(cronToParts('0 * * * *')).toBeNull(); // hourly is not a picker choice
    expect(cronToParts('0 3 1 * *')).toBeNull();
    expect(cronToParts('0 3 * * 1,3')).toBeNull();
    expect(cronToParts('0 3-4 * * *')).toBeNull();
    expect(cronToParts('nonsense')).toBeNull();
  });
});

describe('isValidCronSpec', () => {
  it('accepts stars, lists, ranges and steps', () => {
    for (const spec of ['0 3 * * *', '*/5 * * * *', '0-30/10 1,2 1-31 1-12 0-7', ' 0  3 * * * ']) {
      expect(isValidCronSpec(spec), spec).toBe(true);
    }
  });

  it('refuses what legacy refuses', () => {
    for (const spec of [
      '', '0 3 * *', '0 3 * * * *', '60 3 * * *', '0 24 * * *', '0 3 0 * *', '0 3 * 13 *',
      '0 3 * * 8', '5/10 * * * *', '*/0 * * * *', '3-1 * * * *', '0 3 * * MON', '1,,2 * * * *',
      '0 3 * * *%', `0 3 * * *\n`, '1-2-3 * * * *', '*/5/2 * * * *', `${'1,'.repeat(40)}1 * * * *`,
    ]) {
      expect(isValidCronSpec(spec), JSON.stringify(spec)).toBe(false);
    }
  });
});

describe('describeSchedule', () => {
  it('reads a picker schedule as the sentence the pickers make', () => {
    expect(describeSchedule(t, '0 3 * * *')).toBe('Every day at 03:00');
    expect(describeSchedule(t, '5 22 * * 1-5')).toBe('Every weekday (Mon-Fri) at 22:05');
  });

  it('shows any other schedule as the spec itself', () => {
    expect(describeSchedule(t, '*/5 * * * *')).toBe('*/5 * * * *');
  });

  it('labels every frequency', () => {
    expect(CRON_FREQUENCIES.map((f) => frequencyLabel(t, f))).toEqual([
      'day', 'weekday (Mon-Fri)', 'weekend day (Sat & Sun)', 'Monday', 'Tuesday', 'Wednesday',
      'Thursday', 'Friday', 'Saturday', 'Sunday',
    ]);
  });
});

describe('isValidCronCommand', () => {
  it('accepts a one-line command with escaped percents', () => {
    expect(isValidCronCommand('/usr/bin/zmaudit.pl')).toBe(true);
    expect(isValidCronCommand('date +\\%F')).toBe(true);
    expect(isValidCronCommand('echo a\\\\')).toBe(true);
  });

  it('refuses what legacy refuses', () => {
    expect(isValidCronCommand('   ')).toBe(false);
    expect(isValidCronCommand('a\nb')).toBe(false);
    expect(isValidCronCommand('date +%F')).toBe(false);
    expect(isValidCronCommand('echo a\\')).toBe(false);
  });
});
