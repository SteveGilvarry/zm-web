import { describe, expect, it } from 'vitest';
import { parseMonitorCsv } from './importCsv';

describe('parseMonitorCsv — legacy add_monitors import', () => {
  it('skips the byte order mark, the header row, short rows and rows with no URL', () => {
    const text = '\uFEFFName,URL,Group\r\nDrive, rtsp://10.0.0.5/a ,MN1\r\nonly a name\r\nNo url,,MN1\r\nGate,rtsp://10.0.0.6/a\r\n';
    expect(parseMonitorCsv(text)).toEqual([
      { name: 'Drive', url: 'rtsp://10.0.0.5/a', group: 'MN1' },
      { name: 'Gate', url: 'rtsp://10.0.0.6/a', group: '' },
    ]);
  });

  it('reads quoted fields with commas, doubled quotes and line breaks', () => {
    expect(parseMonitorCsv('"Yard, ""north""","rtsp://h/a,b","G\n1"')).toEqual([
      { name: 'Yard, "north"', url: 'rtsp://h/a,b', group: 'G\n1' },
    ]);
  });

  it('takes a file without a header, and gives nothing for an empty one', () => {
    expect(parseMonitorCsv('Drive,rtsp://10.0.0.5/a')).toHaveLength(1);
    expect(parseMonitorCsv('')).toEqual([]);
  });
});
