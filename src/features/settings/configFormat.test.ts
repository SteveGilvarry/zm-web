import { describe, expect, it } from 'vitest';
import {
  configDefaultValue,
  configPatternError,
  formatConfigValue,
  hintChoices,
  isAtDefault,
  parseHint,
  perlPatternToRegExp,
} from './configFormat';
import type { ZmConfig } from '@/types';

const row = (over: Partial<ZmConfig>): ZmConfig => ({
  id: 1, name: 'ZM_X', value: '', type: 'string', category: 'system',
  readonly: 0, private: 0, system: 0, source: 'db', ...over,
});

describe('perlPatternToRegExp', () => {
  it('translates the common qr// spellings from the dev box', () => {
    expect(perlPatternToRegExp('(?^i:^([yn]))')).toEqual(/^([yn])/i);
    expect(perlPatternToRegExp('(?^:^(\\d+)$)')).toEqual(/^(\d+)$/);
    expect(perlPatternToRegExp('(?^:^((?:/[^/]*)+?)/?$)')).toEqual(/^((?:\/[^/]*)+?)\/?$/);
    expect(perlPatternToRegExp('(?^:.)')).toEqual(/./);
  });

  it('refuses what it cannot express and empty input', () => {
    expect(perlPatternToRegExp(null)).toBeNull();
    expect(perlPatternToRegExp('(?^x:^ (\\d+) $)')).toBeNull();
    expect(perlPatternToRegExp('(?^:\\A\\d+\\Z)')).toBeNull();
    expect(perlPatternToRegExp('(?^:^(+)$)')).toBeNull();
  });
});

describe('configPatternError', () => {
  it('flags a mismatch and accepts a match', () => {
    const c = row({ type: 'integer', pattern: '(?^:^(\\d+)$)' });
    expect(configPatternError(c, '12x')).toMatch(/pattern/);
    expect(configPatternError(c, '120')).toBeNull();
  });

  it('skips booleans, empty values and untranslatable patterns', () => {
    expect(configPatternError(row({ type: 'boolean', pattern: '(?^i:^([yn]))' }), '1')).toBeNull();
    expect(configPatternError(row({ pattern: '(?^:^(.+)$)' }), '')).toBeNull();
    expect(configPatternError(row({ pattern: '(?^:\\A.\\Z)' }), 'whatever')).toBeNull();
  });
});

describe('configDefaultValue / isAtDefault', () => {
  it('maps boolean yes/no defaults onto the stored 0/1', () => {
    expect(configDefaultValue(row({ type: 'boolean', default_value: 'no' }))).toBe('0');
    expect(configDefaultValue(row({ type: 'boolean', default_value: 'yes' }))).toBe('1');
    expect(configDefaultValue(row({ type: 'integer', default_value: '25' }))).toBe('25');
    expect(configDefaultValue(row({ default_value: null }))).toBeNull();
  });

  it('treats a missing default as already-at-default', () => {
    expect(isAtDefault(row({ value: 'x', default_value: null }))).toBe(true);
    expect(isAtDefault(row({ type: 'boolean', value: '0', default_value: 'no' }))).toBe(true);
    expect(isAtDefault(row({ type: 'integer', value: '30', default_value: '25' }))).toBe(false);
  });
});

// Every distinct hint in ZoneMinder 1.39.59's ConfigData.pm.in.
const LOG_LEVELS = 'None=-6|Audit=-5|Panic=-4|Fatal=-3|Error=-2|Warning=-1|Info=0|Debug=1';

describe('parseHint', () => {
  it('splits Name=value pairs into labelled values', () => {
    expect(parseHint('None=-6|Panic=-4|Debug=1')).toEqual([
      { value: '-6', label: 'None' },
      { value: '-4', label: 'Panic' },
      { value: '1', label: 'Debug' },
    ]);
    expect(parseHint(LOG_LEVELS)).toHaveLength(8);
  });

  it('keeps bare choices as their own label, whatever characters they hold', () => {
    expect(parseHint('1.1|1.0')).toEqual([{ value: '1.1', label: '1.1' }, { value: '1.0', label: '1.0' }]);
    expect(parseHint('icons+text|icons|text')?.map((o) => o.value)).toEqual(['icons+text', 'icons', 'text']);
    expect(parseHint('1|0')?.map((o) => o.value)).toEqual(['1', '0']);
    expect(parseHint('Id|Name|Cause|DiskSpace|MonitorName|StartDateTime|Length|Frames|AlarmFrames|TotScore|AvgScore|MaxScore'))
      .toHaveLength(12);
  });

  it('is null for a hint without a pipe, as legacy draws those by type', () => {
    for (const hint of [
      'integer', 'decimal', 'string', 'hexadecimal', 'alphanumeric', 'password', 'free text', 'filename',
      'directory', '/absolute/path/to/somewhere', 'relative/path/to/somewhere', 'host.your.domain',
      'http://host.your.domain/', 'your.name@your.domain', 'America/Toronto', 'A-P', '', null, undefined,
    ]) {
      expect(parseHint(hint), String(hint)).toBeNull();
    }
  });
});

describe('hintChoices', () => {
  it('draws three or fewer choices as radios and more as a select (options.php:339-370)', () => {
    for (const hint of ['1.1|1.0', 'icons+text|icons|text', 'hashed|plain|none', 'mpeg|jpeg', 'events|timeline',
      'tar|zip', 'sidebar|inline', 'normal|collapsed|left', 'ftp|sftp', 'builtin|remote', 'auto|yes|no', 'asc|desc',
      'None|Yes|No', 'None|Hostname|NoCredentials', '1|0']) {
      expect(hintChoices(hint)?.kind, hint).toBe('radio');
    }
    for (const hint of [LOG_LEVELS, '25|50|100|150|200|400|1000|2500|5000|10000', '25|33|50|75|100|150|200|300|400',
      'time|duration|idle|alarm', '1|2|3|4|5|6|7|8|9']) {
      expect(hintChoices(hint)?.kind, hint).toBe('select');
    }
    expect(hintChoices('integer')).toBeNull();
  });
});

describe('formatConfigValue', () => {
  it('shows the name a Name=value hint gives the stored value', () => {
    expect(formatConfigValue(row({ type: 'integer', hint: LOG_LEVELS, value: '-1' }))).toBe('Warning');
  });
  it('shows a stored value the hint does not know as it is', () => {
    expect(formatConfigValue(row({ type: 'integer', hint: LOG_LEVELS, value: '7' }))).toBe('7');
    expect(formatConfigValue(row({ type: 'string', hint: '1.1|1.0', value: '1.1' }))).toBe('1.1');
  });
});
