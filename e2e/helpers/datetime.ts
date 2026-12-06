/**
 * A `datetime-local` value with its seconds. The input drops `:00` when the
 * time falls on a whole minute (`2026-12-06T10:15`), while a URL or request
 * keeps them (`2026-12-06T10:15:00`). Compare both sides through this, or the
 * check fails about once a minute.
 */
export function withSeconds(value: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00` : value;
}
