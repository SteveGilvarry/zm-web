import type { ZmEvent } from '@/types';
import { EVENTS_COLUMNS, type EventsColumnKey } from '@/stores/eventsColumns';
import { buildExportText, type ExportColumn, type ExportRow } from '@/lib/tableExport';
import { formatDurationHms } from './duration';

export interface EventsCsvLookups {
  monitorName: (monitorId: number) => string;
  storageName: (storageId: number) => string;
}

/**
 * How a skin's table renders times and sizes, for an export that writes the
 * cells as shown (legacy's bootstrap-table export). Without them the export
 * keeps ISO UTC times and bytes.
 */
export interface EventsExportCells {
  formatTime?: (iso: string) => string;
  formatSize?: (bytes: number) => string;
  formatDuration?: (seconds: number | string | null | undefined) => string;
}

/** One cell of the legacy bootstrap-table CSV export, by column key. */
export function eventCsvField(
  e: ZmEvent, key: EventsColumnKey, lookups: EventsCsvLookups & EventsExportCells,
): string | number {
  const time = (iso: string | null | undefined) => (iso ? (lookups.formatTime?.(iso) || iso) : '');
  switch (key) {
    case 'id': return e.id;
    case 'name': return e.name;
    case 'archived': return e.archived === 1 ? 'Yes' : 'No';
    case 'emailed': return e.emailed === 1 ? 'Yes' : 'No';
    case 'monitor': return lookups.monitorName(e.monitor_id);
    case 'cause': return e.cause ?? '';
    case 'tags': return (e.tags ?? []).map((t) => t.name).join(' ');
    case 'time': return time(e.start_date_time);
    case 'end': return time(e.end_date_time);
    case 'duration': return (lookups.formatDuration ?? formatDurationHms)(e.length);
    case 'frames': return e.frames ?? 0;
    case 'alarm_frames': return e.alarm_frames ?? 0;
    case 'tot_score': return e.tot_score ?? 0;
    case 'avg_score': return e.avg_score ?? 0;
    case 'max_score': return e.max_score ?? 0;
    case 'storage': return lookups.storageName(e.storage_id);
    case 'disk_space': return e.disk_space != null && lookups.formatSize ? lookups.formatSize(e.disk_space) : (e.disk_space ?? 0);
    case 'notes': return e.notes ?? '';
  }
}

/**
 * The visible page as export rows and columns (legacy bootstrap-table
 * "Export", any format). Header uses the English column labels so the file
 * is stable across UI languages.
 */
export function eventsExportTable(
  events: ZmEvent[],
  columns: EventsColumnKey[],
  lookups: EventsCsvLookups & EventsExportCells,
): { rows: ExportRow[]; columns: ExportColumn[] } {
  // Notes is a watch-table column only, so EVENTS_COLUMNS has no label for it.
  const labelOf = (k: EventsColumnKey) => EVENTS_COLUMNS.find((c) => c.key === k)?.label ?? (k === 'notes' ? 'Notes' : k);
  return {
    columns: columns.map((key) => ({ key, label: labelOf(key) })),
    rows: events.map((e) => Object.fromEntries(columns.map((c) => [c, eventCsvField(e, c, lookups)]))),
  };
}

/** The visible page as CSV. */
export function eventsToCsv(events: ZmEvent[], columns: EventsColumnKey[], lookups: EventsCsvLookups): string {
  const table = eventsExportTable(events, columns, lookups);
  return buildExportText(table.rows, table.columns, 'csv', 'zm-events');
}
