/**
 * Table export in legacy ZoneMinder's six formats. Legacy's bootstrap tables
 * get these from tableExport.jquery.plugin (`exportTypes: json, xml, csv, txt,
 * sql, excel`, exportDataType `basic`: the rows on the current page, visible
 * columns only). This builds the same files from the rows a page already
 * holds, with no dependency.
 *
 * Where legacy is unsafe it is not copied: XML and HTML text is escaped
 * (legacy writes it raw), SQL quotes identifiers and doubles quotes and
 * backslashes, and text a spreadsheet would run as a formula is defused.
 */

export type ExportFormat = 'json' | 'xml' | 'csv' | 'txt' | 'sql' | 'excel';

export interface ExportColumn {
  key: string;
  /** Header text. Callers pass the English label so files stay stable across UI languages. */
  label: string;
}

export type ExportRow = Record<string, unknown>;

/** The menu entries, in legacy's order, with legacy's labels. */
export const EXPORT_FORMATS: readonly { format: ExportFormat; label: string }[] = [
  { format: 'json', label: 'JSON' },
  { format: 'xml', label: 'XML' },
  { format: 'csv', label: 'CSV' },
  { format: 'txt', label: 'TXT' },
  { format: 'sql', label: 'SQL' },
  { format: 'excel', label: 'MS-Excel' },
];

const FILE: Record<ExportFormat, { ext: string; mime: string }> = {
  json: { ext: 'json', mime: 'application/json;charset=utf-8' },
  xml: { ext: 'xml', mime: 'application/xml;charset=utf-8' },
  csv: { ext: 'csv', mime: 'text/csv;charset=utf-8' },
  txt: { ext: 'txt', mime: 'text/plain;charset=utf-8' },
  sql: { ext: 'sql', mime: 'application/sql;charset=utf-8' },
  excel: { ext: 'xls', mime: 'application/vnd.ms-excel;charset=utf-8' },
};

/** A cell as text: null and undefined are empty. */
function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

/**
 * Escape a single CSV field per RFC 4180: wrap in double quotes when the
 * value holds a comma, newline, CR or quote, and double embedded quotes.
 */
export function escapeCsvField(value: unknown): string {
  const s = text(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const XML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => XML_ENTITIES[c]);
const escapeHtml = (s: string) => escapeXml(s).replace(/&apos;/g, '&#39;');
const sqlIdent = (s: string) => `\`${s.replace(/`/g, '``')}\``;
// MySQL reads a backslash as an escape, so it is doubled along with the quote.
const sqlValue = (v: unknown) => `'${text(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;

/**
 * A cell for a file a spreadsheet opens (CSV, TXT, MS-Excel). Text that
 * starts with `=`, `+`, `-`, `@`, tab or CR would run as a formula there, and
 * event notes and log messages can hold text from outside. Such text gets a
 * leading apostrophe; plain numbers are left alone.
 */
function sheetText(value: unknown): string {
  const s = text(value);
  if (typeof value === 'number') return s;
  return /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
}

function toCsv(rows: ExportRow[], columns: ExportColumn[]): string {
  const header = columns.map((c) => escapeCsvField(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => escapeCsvField(sheetText(r[c.key]))).join(','));
  return [header, ...body].join('\n');
}

function toJson(rows: ExportRow[], columns: ExportColumn[]): string {
  // tableExport's jsonScope "all": the header rows, then one object per row
  // keyed by header text. Numbers stay numbers, as the plugin outputs them.
  const data = rows.map((r) => Object.fromEntries(columns.map((c) => {
    const v = r[c.key];
    return [c.label, typeof v === 'number' ? v : text(v)];
  })));
  return JSON.stringify({ header: [columns.map((c) => c.label)], data });
}

function toXml(rows: ExportRow[], columns: ExportColumn[]): string {
  const fields = columns.map((c) => `<field>${escapeXml(c.label)}</field>`).join('');
  const data = rows.map((r, i) => {
    const cells = columns.map((c, j) => `<column-${j + 1}>${escapeXml(text(r[c.key]))}</column-${j + 1}>`).join('');
    return `<row id="${i + 1}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="utf-8"?><tabledata><fields>${fields}</fields><data>${data}</data></tabledata>`;
}

function toSql(rows: ExportRow[], columns: ExportColumn[], table: string): string {
  const head = `INSERT INTO ${sqlIdent(table)} (${columns.map((c) => sqlIdent(c.label)).join(',')}) VALUES `;
  return rows.map((r) => `${head}(${columns.map((c) => sqlValue(r[c.key])).join(',')});`).join('\n');
}

function toExcel(rows: ExportRow[], columns: ExportColumn[], sheet: string): string {
  // The plugin's default "xlshtml": an HTML table Excel opens as a sheet.
  const cell = (tag: 'th' | 'td', v: unknown) => `<${tag}>${escapeHtml(text(v)).replace(/\r?\n/g, '<br>')}</${tag}>`;
  const head = `<tr>${columns.map((c) => cell('th', c.label)).join('')}</tr>`;
  const body = rows.map((r) => `<tr>${columns.map((c) => cell('td', sheetText(r[c.key]))).join('')}</tr>`).join('');
  return '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">'
    + '<head><meta charset="utf-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>'
    + `<x:Name>${escapeHtml(sheet)}</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>`
    + '</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head>'
    + `<body><table><thead>${head}</thead><tbody>${body}</tbody></table></body></html>`;
}

/** The file body for one format. `baseName` names the SQL table and the Excel sheet. */
export function buildExportText(rows: ExportRow[], columns: ExportColumn[], format: ExportFormat, baseName: string): string {
  switch (format) {
    case 'csv':
    case 'txt': return toCsv(rows, columns);
    case 'json': return toJson(rows, columns);
    case 'xml': return toXml(rows, columns);
    case 'sql': return toSql(rows, columns, baseName);
    case 'excel': return toExcel(rows, columns, baseName);
  }
}

/**
 * The file for one format: its body as a Blob and `<baseName>.<ext>`.
 * `tableName` names the SQL table and the Excel sheet; it defaults to
 * `baseName`, but a file name carrying a timestamp makes a poor table name.
 */
export function exportRows(
  rows: ExportRow[],
  columns: ExportColumn[],
  format: ExportFormat,
  baseName: string,
  tableName: string = baseName,
): { blob: Blob; fileName: string } {
  const { ext, mime } = FILE[format];
  const body = buildExportText(rows, columns, format, tableName);
  // A BOM makes Excel read CSV as UTF-8, as the plugin's csvUseBOM does.
  const parts = format === 'csv' ? ['﻿', body] : [body];
  return { blob: new Blob(parts, { type: mime }), fileName: `${baseName}.${ext}` };
}

/** Save a Blob through a temporary download link. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Build and save in one step: what an Export menu entry does. */
export function downloadRows(
  rows: ExportRow[],
  columns: ExportColumn[],
  format: ExportFormat,
  baseName: string,
  tableName: string = baseName,
): void {
  const { blob, fileName } = exportRows(rows, columns, format, baseName, tableName);
  downloadBlob(blob, fileName);
}

/** A file-name-safe timestamp, as the existing CSV exports use. */
export function exportStamp(now: Date = new Date()): string {
  return now.toISOString().replace(/[:.]/g, '-');
}
