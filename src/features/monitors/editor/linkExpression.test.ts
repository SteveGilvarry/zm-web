import { describe, expect, it } from 'vitest';
import { addLink, bracketOptions, linkParts, setLinkPart, tokenizeLinks } from './linkExpression';

const kinds = (expr: string) => linkParts(expr).map((p) => p.kind);

describe('linked monitors expression', () => {
  it('splits links, operators and bracket runs', () => {
    expect(tokenizeLinks('((1&2:3)|4)').map((p) => p.value)).toEqual(['((', '1', '&', '2:3', ')', '|', '4', ')']);
    expect(tokenizeLinks('')).toEqual([]);
  });

  it('draws no brackets for two links, and slots round every link for three', () => {
    expect(kinds('1|2')).toEqual(['link', 'op', 'link']);
    expect(kinds('1|2&3')).toEqual(['open', 'link', 'bracket', 'op', 'bracket', 'link', 'bracket', 'op', 'bracket', 'link', 'close']);
  });

  it('redraws an expression to the same expression', () => {
    for (const expr of ['1', '1&2', '(1|2)&3', '((1&2:3)|4)&5']) {
      const parts = linkParts(expr);
      expect(setLinkPart(parts, 0, parts[0].value)).toBe(expr);
    }
  });

  it('changes one part, and writes a comma as the "or" it means', () => {
    expect(setLinkPart(linkParts('1|2'), 1, '&')).toBe('1&2');
    expect(setLinkPart(linkParts('1,2'), 2, '5')).toBe('1|5');
    expect(setLinkPart(linkParts('1|2&3'), 0, '(')).toBe('(1|2&3');
  });

  it('offers one bracket fewer than the links, and never drops a stored run', () => {
    const parts = linkParts('1|2&3');
    expect(bracketOptions(parts[0], parts)).toEqual(['', '(', '((']);
    expect(bracketOptions(parts[parts.length - 1], parts)).toEqual(['', ')', '))']);
    expect(bracketOptions(parts[2], parts)).toEqual(['', '(', '((', ')', '))']);
    const deep = linkParts('((((1|2))))');
    expect(bracketOptions(deep[0], deep)).toContain('((((');
  });

  it('adds a link with "or"', () => {
    expect(addLink('', '4')).toBe('4');
    expect(addLink('1&2', '4')).toBe('1&2|4');
  });
});
