/** One usable row of an "Import CSV" file. */
export interface CsvMonitor {
  name: string;
  url: string;
  group: string;
}

/** Split CSV text into rows of fields: quoted fields, doubled quotes, any line ending. */
function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    rows.push([...row, field]);
    row = [];
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') endRow();
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

/**
 * Read legacy's camera spreadsheet, `Name,URL,Group` per row
 * (ajax/add_monitors.php, `import`). A byte order mark and a header row are
 * skipped, and so is a row with no URL.
 */
export function parseMonitorCsv(text: string): CsvMonitor[] {
  return csvRows(text.replace(/^\uFEFF/, '')).flatMap((cells, i) => {
    if (cells.length < 2) return [];
    const [name, url, group = ''] = cells.map((c) => c.trim());
    const isHeader = i === 0 && name.toLowerCase() === 'name' && url.toLowerCase() === 'url';
    return url === '' || isHeader ? [] : [{ name, url, group }];
  });
}
