import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EXPORT_FORMATS,
  buildExportText,
  downloadBlob,
  downloadRows,
  exportRows,
  exportStamp,
  type ExportColumn,
} from './tableExport';

const columns: ExportColumn[] = [
  { key: 'id', label: 'Id' },
  { key: 'name', label: 'Name' },
  { key: 'notes', label: 'Notes' },
];

const rows = [
  { id: 1, name: 'Front "door"', notes: 'a, b\nc' },
  { id: 2, name: "O'Brien <gate> & co", notes: null },
];

describe('EXPORT_FORMATS', () => {
  it('lists legacy bootstrap-table formats in its order', () => {
    expect(EXPORT_FORMATS.map((f) => f.label)).toEqual(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
  });
});

describe('buildExportText', () => {
  it('csv quotes fields holding a comma, quote or newline and doubles quotes', () => {
    expect(buildExportText(rows, columns, 'csv', 'events')).toBe(
      'Id,Name,Notes\n1,"Front ""door""","a, b\nc"\n2,O\'Brien <gate> & co,',
    );
  });

  it('txt is the csv body', () => {
    expect(buildExportText(rows, columns, 'txt', 'events')).toBe(buildExportText(rows, columns, 'csv', 'events'));
  });

  it('json carries the header row and one object per row keyed by label', () => {
    const text = buildExportText(rows, columns, 'json', 'events');
    expect(JSON.parse(text)).toEqual({
      header: [['Id', 'Name', 'Notes']],
      data: [
        { Id: 1, Name: 'Front "door"', Notes: 'a, b\nc' },
        { Id: 2, Name: "O'Brien <gate> & co", Notes: '' },
      ],
    });
  });

  it('xml lists fields then numbered rows with escaped text', () => {
    expect(buildExportText(rows, columns, 'xml', 'events')).toBe(
      '<?xml version="1.0" encoding="utf-8"?><tabledata>'
      + '<fields><field>Id</field><field>Name</field><field>Notes</field></fields>'
      + '<data>'
      + '<row id="1"><column-1>1</column-1><column-2>Front &quot;door&quot;</column-2><column-3>a, b\nc</column-3></row>'
      + '<row id="2"><column-1>2</column-1><column-2>O&apos;Brien &lt;gate&gt; &amp; co</column-2><column-3></column-3></row>'
      + '</data></tabledata>',
    );
  });

  it('sql writes one INSERT per row with doubled single quotes', () => {
    expect(buildExportText(rows, columns, 'sql', 'zm-events')).toBe(
      "INSERT INTO `zm-events` (`Id`,`Name`,`Notes`) VALUES ('1','Front \"door\"','a, b\nc');\n"
      + "INSERT INTO `zm-events` (`Id`,`Name`,`Notes`) VALUES ('2','O''Brien <gate> & co','');",
    );
  });

  it('sql doubles backticks inside identifiers', () => {
    expect(buildExportText([{ a: 1 }], [{ key: 'a', label: 'we`ird' }], 'sql', 't`n')).toBe(
      "INSERT INTO `t``n` (`we``ird`) VALUES ('1');",
    );
  });

  it('excel is an HTML table with escaped cells', () => {
    const text = buildExportText(rows, columns, 'excel', 'events');
    expect(text).toContain('xmlns:x="urn:schemas-microsoft-com:office:excel"');
    expect(text).toContain('<x:Name>events</x:Name>');
    expect(text).toContain('<thead><tr><th>Id</th><th>Name</th><th>Notes</th></tr></thead>');
    expect(text).toContain(
      '<tr><td>1</td><td>Front &quot;door&quot;</td><td>a, b<br>c</td></tr>'
      + '<tr><td>2</td><td>O&#39;Brien &lt;gate&gt; &amp; co</td><td></td></tr>',
    );
  });

  it('sql doubles backslashes, so a trailing one cannot escape the closing quote', () => {
    const sql = buildExportText([{ id: 1, name: 'C:\\tmp\\', notes: "x\\' OR 1" }], columns, 'sql', 'Events');
    expect(sql).toBe("INSERT INTO `Events` (`Id`,`Name`,`Notes`) VALUES ('1','C:\\\\tmp\\\\','x\\\\'' OR 1');");
  });

  describe('text a spreadsheet would run as a formula', () => {
    const risky = [{ id: -5, name: '=HYPERLINK("http://x","y")', notes: '@SUM(A1)' }, { id: 2, name: '+1+1', notes: '-2.5' }];

    it('csv and txt lead it with an apostrophe; numbers stay as they are', () => {
      const csv = buildExportText(risky, columns, 'csv', 'Events');
      expect(csv.split('\n').slice(1)).toEqual([
        `-5,"'=HYPERLINK(""http://x"",""y"")",'@SUM(A1)`,
        "2,'+1+1,-2.5",
      ]);
      expect(buildExportText(risky, columns, 'txt', 'Events')).toBe(csv);
    });

    it('excel does the same', () => {
      const xls = buildExportText(risky, columns, 'excel', 'Events');
      expect(xls).toContain("<td>-5</td><td>&#39;=HYPERLINK(&quot;http://x&quot;,&quot;y&quot;)</td><td>&#39;@SUM(A1)</td>");
      expect(xls).toContain("<td>2</td><td>&#39;+1+1</td><td>-2.5</td>");
    });

    it('json, xml and sql keep the text as written', () => {
      expect(JSON.parse(buildExportText(risky, columns, 'json', 'Events')).data[0].Name).toBe('=HYPERLINK("http://x","y")');
      expect(buildExportText(risky, columns, 'xml', 'Events')).toContain('<column-3>@SUM(A1)</column-3>');
      expect(buildExportText(risky, columns, 'sql', 'Events')).toContain("'+1+1'");
    });
  });

  it('no rows still gives the header', () => {
    expect(buildExportText([], columns, 'csv', 'x')).toBe('Id,Name,Notes');
    expect(buildExportText([], columns, 'sql', 'x')).toBe('');
  });
});

describe('exportRows', () => {
  it.each([
    ['json', 'events.json', 'application/json'],
    ['xml', 'events.xml', 'application/xml'],
    ['csv', 'events.csv', 'text/csv'],
    ['txt', 'events.txt', 'text/plain'],
    ['sql', 'events.sql', 'application/sql'],
    ['excel', 'events.xls', 'application/vnd.ms-excel'],
  ] as const)('%s names the file %s', async (format, fileName, mime) => {
    const out = exportRows(rows, columns, format, 'events');
    expect(out.fileName).toBe(fileName);
    expect(out.blob.type).toContain(mime);
  });

  it('csv starts with a UTF-8 BOM so Excel reads it as UTF-8', async () => {
    const { blob } = exportRows(rows, columns, 'csv', 'events');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  });

  it('names the SQL table apart from the file when asked', async () => {
    const { blob, fileName } = exportRows(rows, columns, 'sql', 'zm-events-2026', 'Events');
    expect(fileName).toBe('zm-events-2026.sql');
    expect(await blob.text()).toMatch(/^INSERT INTO `Events` \(/);
  });

  it('json has no BOM, so it parses as is', async () => {
    const { blob } = exportRows(rows, columns, 'json', 'events');
    expect(JSON.parse(await blob.text()).data).toHaveLength(2);
  });
});

describe('downloadBlob', () => {
  afterEach(() => vi.restoreAllMocks());

  it('clicks a temporary link with the file name and frees the URL', () => {
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadBlob(new Blob(['a']), 'f.json');
    expect(click).toHaveBeenCalledTimes(1);
    const a = click.mock.contexts[0] as HTMLAnchorElement;
    expect(a.download).toBe('f.json');
    expect(revoke).toHaveBeenCalledWith('blob:x');
    expect(document.querySelector('a[download]')).toBeNull();
  });
});

describe('downloadRows and exportStamp', () => {
  afterEach(() => vi.restoreAllMocks());

  it('saves the built file under its format name', async () => {
    const create = vi.fn<(b: Blob) => string>(() => 'blob:y');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadRows(rows, columns, 'txt', 'zm-logs-x');
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('zm-logs-x.txt');
    expect(await create.mock.calls[0][0].text()).toMatch(/^Id,Name,Notes\n/);
  });

  it('stamps file names without colons or dots', () => {
    expect(exportStamp(new Date('2026-12-06T09:05:18.123Z'))).toBe('2026-12-06T09-05-18-123Z');
  });
});
