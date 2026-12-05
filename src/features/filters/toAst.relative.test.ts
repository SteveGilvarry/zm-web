/**
 * Relative datetimes in List Matches. Legacy passes a term's value through
 * PHP's strtotime, so saved filters hold `-7 days`, `yesterday` and the
 * like. The preview endpoint only takes RFC-3339, so `termsToAst` resolves
 * them at query time: the viewer's wall clock, stamped `Z` like every other
 * zoneless value (see `toRfc3339`).
 */
import { describe, expect, it } from 'vitest';
import { termsToAst } from './toAst';

// Local noon, so the expectations hold in any TZ (`npm run test:tz`).
const now = new Date(2026, 4, 24, 12, 0, 0);

function valueFor(val: string, attr = 'StartDateTime'): unknown {
  const res = termsToAst({ terms: [{ attr, op: '>=', val }] }, now);
  if (!res.ok) throw new Error(res.reasons.join('; '));
  const where = res.ast.where;
  return 'rules' in where ? (where.rules[0] as { value?: unknown }).value : undefined;
}

describe('termsToAst — relative datetimes', () => {
  it.each([
    ['-7 days', '2026-05-17T12:00:00Z'],
    ['-1 day', '2026-05-23T12:00:00Z'],
    ['-1 hour', '2026-05-24T11:00:00Z'],
    ['-30 minutes', '2026-05-24T11:30:00Z'],
    ['-45 seconds', '2026-05-24T11:59:15Z'],
    ['-2 weeks', '2026-05-10T12:00:00Z'],
    ['-1 month', '2026-04-24T12:00:00Z'],
    ['-1 year', '2025-05-24T12:00:00Z'],
    ['+1 week', '2026-05-31T12:00:00Z'],
    ['3 days ago', '2026-05-21T12:00:00Z'],
    ['now', '2026-05-24T12:00:00Z'],
    ['today', '2026-05-24T00:00:00Z'],
    ['midnight', '2026-05-24T00:00:00Z'],
    ['yesterday', '2026-05-23T00:00:00Z'],
    ['tomorrow', '2026-05-25T00:00:00Z'],
    ['Yesterday', '2026-05-23T00:00:00Z'],
  ])('%s resolves to %s', (val, expected) => {
    expect(valueFor(val)).toBe(expected);
  });

  it('resolves on every datetime attribute the preview models', () => {
    expect(valueFor('-1 hour', 'EndDateTime')).toBe('2026-05-24T11:00:00Z');
    expect(valueFor('-1 hour', 'DateTime')).toBe('2026-05-24T11:00:00Z');
  });

  it('lists the box fixture once Tags has been rewritten', () => {
    const res = termsToAst({
      terms: [
        { attr: 'Id', op: '=[]', val: '7,8' },
        { cnj: 'and', attr: 'StartDateTime', op: '>=', val: '-7 days' },
      ],
    }, now);
    expect(res).toMatchObject({
      ok: true,
      ast: { where: { match: 'all', rules: [
        { field: 'id', op: 'in', value: [7, 8] },
        { field: 'start_time', op: 'gte', value: '2026-05-17T12:00:00Z' },
      ] } },
    });
  });
});
