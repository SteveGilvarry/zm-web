/**
 * Wall clock in an IANA zone <-> epoch, with nothing but `Intl`.
 *
 * ZoneMinder evaluates filter dates in the server's zone (PHP's strtotime
 * and MySQL both run in `ZM_TIMEZONE`), while zm-api takes and returns real
 * UTC instants. These helpers convert between the two. A blank or unknown
 * zone means the viewer's own.
 *
 * Daylight saving is resolved deterministically: a wall clock that does not
 * exist (spring forward) moves forward by the gap, as strtotime does, and a
 * wall clock that happens twice (fall back) takes the first occurrence.
 */

export interface WallClock {
  year: number;
  /** 1-12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface ZonedParts extends WallClock {
  /** 0 = Sunday ... 6 = Saturday, like `Date.getDay()`. */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone ?? '';
  let f = formatters.get(key);
  if (!f) {
    const opts: Intl.DateTimeFormatOptions = {
      hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
      weekday: 'short',
    };
    try {
      f = new Intl.DateTimeFormat('en-US', { ...opts, ...(timeZone ? { timeZone } : {}) });
    } catch {
      // An unknown zone name: fall back to the viewer's zone rather than throw.
      f = new Intl.DateTimeFormat('en-US', opts);
    }
    formatters.set(key, f);
  }
  return f;
}

function clean(timeZone: string | null | undefined): string | undefined {
  return timeZone?.trim() || undefined;
}

/** The wall clock an instant shows in `timeZone` (default: the viewer's). */
export function zonedParts(ms: number, timeZone?: string | null): ZonedParts {
  const out: ZonedParts = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, weekday: 0 };
  for (const p of formatter(clean(timeZone)).formatToParts(new Date(ms))) {
    switch (p.type) {
      case 'year': out.year = Number(p.value); break;
      case 'month': out.month = Number(p.value); break;
      case 'day': out.day = Number(p.value); break;
      case 'hour': out.hour = Number(p.value) % 24; break;
      case 'minute': out.minute = Number(p.value); break;
      case 'second': out.second = Number(p.value); break;
      case 'weekday': out.weekday = WEEKDAYS[p.value] ?? 0; break;
    }
  }
  return out;
}

function wallAsUtc(w: WallClock): number {
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
}

/** Zone offset at an instant, in ms (east of UTC is positive). */
function offsetAt(ms: number, timeZone: string | undefined): number {
  const whole = Math.floor(ms / 1000) * 1000;
  return wallAsUtc(zonedParts(whole, timeZone)) - whole;
}

const DAY_MS = 86_400_000;

/**
 * The instant a wall clock names in `timeZone` (default: the viewer's).
 * Overflowing fields normalise the way `Date.UTC` does (`month: 13` is
 * January next year), which is what calendar arithmetic relies on.
 */
export function wallClockToEpoch(wall: WallClock, timeZone?: string | null): number {
  const zone = clean(timeZone);
  const target = wallAsUtc(wall);
  // The offsets a day either side bracket any single transition near here.
  const before = target - offsetAt(target - DAY_MS, zone);
  const after = target - offsetAt(target + DAY_MS, zone);
  const valid = (t: number) => wallAsUtc(zonedParts(t, zone)) === target;
  const okBefore = valid(before);
  const okAfter = valid(after);
  if (okBefore && okAfter) return Math.min(before, after); // repeated: first occurrence
  if (okBefore) return before;
  if (okAfter) return after;
  // Skipped: read the wall clock with the offset in force before the gap,
  // which lands the same distance past the gap's end.
  return before;
}

/**
 * Calendar arithmetic on the zone's calendar: move `ms` by whole years,
 * months and days keeping its wall clock (or snapping to midnight), so
 * `+1 day` across a daylight-saving change is 23 or 25 hours.
 */
export function addCalendar(
  ms: number,
  delta: { years?: number; months?: number; days?: number; midnight?: boolean },
  timeZone?: string | null,
): number {
  const p = zonedParts(ms, timeZone);
  return wallClockToEpoch({
    year: p.year + (delta.years ?? 0),
    month: p.month + (delta.months ?? 0),
    day: p.day + (delta.days ?? 0),
    hour: delta.midnight ? 0 : p.hour,
    minute: delta.midnight ? 0 : p.minute,
    second: delta.midnight ? 0 : p.second,
  }, timeZone) + (delta.midnight ? 0 : ms - Math.floor(ms / 1000) * 1000);
}

/** An instant as zm-api's strict RFC 3339 UTC form, without milliseconds. */
export function toUtcRfc3339(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}
