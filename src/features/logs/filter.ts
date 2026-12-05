import { LOG_LEVEL, type LogEntry } from '@/api/logs';

/**
 * Parse a value out of a Logs `time_key` field. The backend ships these
 * as either an ISO-8601 string or as a Unix epoch (with optional
 * microseconds suffix), so we accept both.
 *
 * Returns NaN for unparseable input so callers can simply drop unmatched rows.
 */
export function parseLogTime(timeKey: string): number {
  if (!timeKey) return NaN;
  // Numeric (possibly fractional) epoch
  if (/^-?\d+(\.\d+)?$/.test(timeKey)) {
    const seconds = Number(timeKey);
    return seconds * 1000;
  }
  return Date.parse(timeKey);
}

/**
 * Translate the form's `datetime-local` value (local wall clock) into the
 * Unix seconds the API's `start` / `end` bounds take. Returns null for
 * empty / unparseable input so callers can treat that as "not set".
 */
export function dateInputToUnix(value: string): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

/**
 * Bucket the rows on screen into the summary-strip counts, on ZoneMinder's
 * scale (lower = more severe):
 *   - errors:   level <= -2  (ERROR, FATAL, PANIC)
 *   - warnings: level === -1
 *   - info:     level === 0
 *   - debug:    level >= 1
 *
 * These describe the page in front of the operator, not the whole table —
 * the strip's own readout carries the server-wide total beside them.
 */
export function summarizeLogs(
  logs: LogEntry[],
): { errors: number; warnings: number; info: number; debug: number } {
  let errors = 0;
  let warnings = 0;
  let info = 0;
  let debug = 0;
  for (const log of logs) {
    if (log.level <= LOG_LEVEL.ERROR) errors++;
    else if (log.level === LOG_LEVEL.WARNING) warnings++;
    else if (log.level === LOG_LEVEL.INFO) info++;
    else debug++;
  }
  return { errors, warnings, info, debug };
}


/**
 * The components a monitor's daemons log as. Legacy's Monitor filter
 * (`ajax/log.php:248-272`, #8230) matches exactly these four; zm-api has no
 * monitor id on a log row, so the same list goes out as `component`.
 */
export function monitorLogComponents(monitorId: number): string[] {
  return ['zmc_m', 'zma_m', 'zms_m', 'zmtrack_m'].map((prefix) => `${prefix}${monitorId}`);
}

/**
 * The `component` the API gets for the Component picks and the Monitor
 * filter together. Legacy ANDs the two, so with both set only the picked
 * components that belong to the monitor survive. Undefined means no filter;
 * null means the two exclude each other and nothing can match.
 */
export function logComponentParam(
  components: readonly string[],
  monitorId: number | undefined,
): string | undefined | null {
  if (monitorId === undefined) return components.length ? components.join(',') : undefined;
  const daemons = monitorLogComponents(monitorId);
  if (!components.length) return daemons.join(',');
  const both = components.filter((c) => daemons.includes(c));
  return both.length ? both.join(',') : null;
}

/**
 * The monitor a daemon component belongs to (`zmc_m4` is monitor 4), the
 * pattern legacy links (`ajax/log.php:491`, #8223). Undefined otherwise.
 */
export function componentMonitorId(component: string): number | undefined {
  const m = /^(?:zmc|zma|zms|zmtrack)_m(\d+)$/.exec(component);
  return m ? Number(m[1]) : undefined;
}
