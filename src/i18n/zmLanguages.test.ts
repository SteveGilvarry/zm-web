import { describe, expect, it } from 'vitest';
import { zmLanguageOptions } from './zmLanguages';

describe('zmLanguageOptions', () => {
  it('names each ZoneMinder language file in its own language, with its region', () => {
    const list = zmLanguageOptions();
    expect(list).toHaveLength(26);
    expect(list[0]).toEqual({ value: 'ba_ba', label: 'Bosanski (Bosna i Hercegovina)' });
    const label = (value: string) => list.find((o) => o.value === value)?.label;
    expect(label('en_gb')).toBe('English (United Kingdom)');
    expect(label('dk_dk')).toBe('Dansk (Danmark)');
    expect(label('es_la')).toBe('Español (Latinoamérica)');
  });

  it('tells the two files that share a locale apart by code', () => {
    const list = zmLanguageOptions();
    const tw = list.find((o) => o.value === 'zh_tw')!.label;
    expect(list.find((o) => o.value === 'big5_big5')!.label).toBe(`${tw} (big5_big5)`);
  });

  it('hands out a copy, so adding a stored value does not leak', () => {
    zmLanguageOptions().push({ value: 'xx', label: 'xx' });
    expect(zmLanguageOptions()).toHaveLength(26);
  });
});
