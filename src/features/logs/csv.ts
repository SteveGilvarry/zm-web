import type { LogEntry } from '@/api/logs';
import { levelLabel } from '@/api/logs';
import { buildExportText, downloadBlob, type ExportColumn, type ExportRow } from '@/lib/tableExport';

export { escapeCsvField } from '@/lib/tableExport';

/** Columns we can export. Mirrors the table column picker. */
export type LogColumnKey =
  | 'timestamp'
  | 'level'
  | 'component'
  | 'server'
  | 'pid'
  | 'file'
  | 'line'
  | 'message';

export const LOG_COLUMN_LABELS: Record<LogColumnKey, string> = {
  timestamp: 'Timestamp',
  level: 'Level',
  component: 'Component',
  server: 'Server',
  pid: 'PID',
  file: 'File',
  line: 'Line',
  message: 'Message',
};

/** Pull a column value out of a LogEntry, in a CSV-friendly representation. */
export function logFieldFor(log: LogEntry, key: LogColumnKey): string | number | null {
  switch (key) {
    case 'timestamp': return log.time_key;
    case 'level':     return levelLabel(log.level);
    case 'component': return log.component;
    case 'server':    return log.server_id ?? '';
    case 'pid':       return log.pid ?? '';
    case 'file':      return log.file ?? '';
    case 'line':      return log.line ?? '';
    case 'message':   return log.message;
  }
}

/** Log entries as export rows and columns, only the columns asked for, in that order. */
export function logsExportTable(logs: LogEntry[], columns: LogColumnKey[]): { rows: ExportRow[]; columns: ExportColumn[] } {
  return {
    columns: columns.map((key) => ({ key, label: LOG_COLUMN_LABELS[key] })),
    rows: logs.map((log) => Object.fromEntries(columns.map((c) => [c, logFieldFor(log, c)]))),
  };
}

/**
 * Build a CSV document from log entries, only including the columns the
 * caller asks for (in the order they're given). First row is the header.
 */
export function logsToCsv(logs: LogEntry[], columns: LogColumnKey[]): string {
  const table = logsExportTable(logs, columns);
  return buildExportText(table.rows, table.columns, 'csv', 'zm-logs');
}

/** Trigger a browser download of the given CSV string. */
export function downloadCsv(filename: string, csv: string): void {
  // Prepend a UTF-8 BOM so Excel reliably opens it as UTF-8.
  downloadBlob(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' }), filename);
}
