import type { TFunction } from 'i18next';

/**
 * The scheduled task editor's two pickers, "Every <frequency> at <time>", and
 * the cron spec they stand for. A port of legacy `includes/CronTab.php`
 * (`cronFrequencies`, `cronToParts`, `cronScheduleIsValid`) and
 * `views/js/cron.js` (`cronSpecFromPickers`). zm-api checks the spec again on
 * save; this is so the form can say so before the round trip.
 */

/** Frequency to cron's day-of-week field. Cron numbers Sunday 0 to Saturday 6. */
const FREQUENCY_DOW = {
  daily: '*',
  weekdays: '1-5',
  weekends: '0,6',
  monday: '1',
  tuesday: '2',
  wednesday: '3',
  thursday: '4',
  friday: '5',
  saturday: '6',
  sunday: '0',
} as const;

export type CronFrequency = keyof typeof FREQUENCY_DOW;

/** In legacy's select order (`views/cron.php` `$frequency_options`). */
export const CRON_FREQUENCIES = Object.keys(FREQUENCY_DOW) as CronFrequency[];

export interface ScheduleParts {
  frequency: CronFrequency;
  hour: number;
  minute: number;
}

const isFrequency = (f: string): f is CronFrequency => Object.hasOwn(FREQUENCY_DOW, f);

/** Build a spec from the pickers; null when they do not describe a time. */
export function cronFromPickers(frequency: string, time: string): string | null {
  if (!isFrequency(frequency)) return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return `${minute} ${hour} * * ${FREQUENCY_DOW[frequency]}`;
}

const RANGES: ReadonlyArray<[number, number]> = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
const DIGITS = /^\d+$/;

/** Five cron fields of numbers, `*`, lists, ranges and steps, as legacy accepts. */
export function isValidCronSpec(spec: string): boolean {
  // No newline, carriage return or percent may reach a crontab line, and the
  // column is varchar(64).
  if (/[\r\n%]/.test(spec) || spec.length > 64) return false;
  const fields = spec.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  return fields.every((field, i) => {
    const [lo, hi] = RANGES[i];
    return field.split(',').every((raw) => {
      let item = raw;
      if (item.includes('/')) {
        const parts = item.split('/');
        if (parts.length !== 2 || !DIGITS.test(parts[1]) || Number(parts[1]) < 1) return false;
        item = parts[0];
        // cron rejects a step after a plain number: 5/10 is not 5-59/10.
        if (item !== '*' && !item.includes('-')) return false;
      }
      if (item === '*') return true;
      if (item.includes('-')) {
        const parts = item.split('-');
        if (parts.length !== 2 || !DIGITS.test(parts[0]) || !DIGITS.test(parts[1])) return false;
        const from = Number(parts[0]);
        const to = Number(parts[1]);
        return from >= lo && to <= hi && from <= to;
      }
      if (!DIGITS.test(item)) return false;
      const value = Number(item);
      return value >= lo && value <= hi;
    });
  });
}

/**
 * Read a spec back into the pickers, or null when they cannot draw it. Legacy
 * also knows "hourly" but never offers it in the select, so an hourly spec is
 * shown as cron, as legacy shows it.
 */
export function cronToParts(spec: string): ScheduleParts | null {
  if (!isValidCronSpec(spec)) return null;
  const [minute, hour, dom, month, rawDow] = spec.trim().split(/\s+/);
  if (dom !== '*' || month !== '*' || !DIGITS.test(minute) || !DIGITS.test(hour)) return null;
  const dow = rawDow === '7' ? '0' : rawDow;
  const frequency = CRON_FREQUENCIES.find((f) => FREQUENCY_DOW[f] === dow);
  if (!frequency) return null;
  return { frequency, hour: Number(hour), minute: Number(minute) };
}

/** The select's words, legacy `ScheduleEvery*`. */
export function frequencyLabel(t: TFunction, f: CronFrequency): string {
  switch (f) {
    case 'daily': return t('day');
    case 'weekdays': return t('weekday (Mon-Fri)');
    case 'weekends': return t('weekend day (Sat & Sun)');
    case 'monday': return t('Monday');
    case 'tuesday': return t('Tuesday');
    case 'wednesday': return t('Wednesday');
    case 'thursday': return t('Thursday');
    case 'friday': return t('Friday');
    case 'saturday': return t('Saturday');
    case 'sunday': return t('Sunday');
  }
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** `HH:MM`, as `<input type="time">` takes it. */
export const partsTime = (p: ScheduleParts) => `${pad2(p.hour)}:${pad2(p.minute)}`;

/** The When column: "Every day at 03:00", or the spec when the pickers cannot say it. */
export function describeSchedule(t: TFunction, spec: string): string {
  const parts = cronToParts(spec);
  if (!parts) return spec;
  return t('Every {{frequency}} at {{time}}', {
    frequency: frequencyLabel(t, parts.frequency),
    time: partsTime(parts),
  });
}

/**
 * Legacy `cronCommandIsValid`: one line, every `%` written `\%`, and no lone
 * trailing backslash (it would escape the space before ZoneMinder's marker).
 */
export function isValidCronCommand(command: string): boolean {
  const c = command.trim();
  if (c === '' || /[\r\n]/.test(c)) return false;
  if (c.replaceAll('\\\\', '').replaceAll('\\%', '').includes('%')) return false;
  const trailing = /\\*$/.exec(c)![0].length;
  return trailing % 2 === 0;
}
