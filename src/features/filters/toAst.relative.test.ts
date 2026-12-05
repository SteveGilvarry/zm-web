/**
 * Relative datetimes in List Matches. Legacy passes a term's value through
 * PHP's strtotime, so saved filters hold `-7 days`, `yesterday` and the
 * like. The preview endpoint only takes RFC-3339, so `termsToAst` resolves
 * them at query time to the real instant, in UTC. Calendar words follow the
 * filter zone; the zone is pinned to Melbourne (UTC+10 in May) here.
 */
import { describe, expect, it } from 'vitest';
import { termsToAst } from './toAst';

// Noon on 24 May in Melbourne (AEST, UTC+10).
const ZONE = 'Australia/Melbourne';
const now = new Date('2026-05-24T02:00:00Z');

function valueFor(val: string, attr = 'StartDateTime'): unknown {
  const res = termsToAst({ terms: [{ attr, op: '>=', val }] }, now, ZONE);
  if (!res.ok) throw new Error(res.reasons.join('; '));
  const where = res.ast.where;
  return 'rules' in where ? (where.rules[0] as { value?: unknown }).value : undefined;
}

describe('termsToAst — relative datetimes', () => {
  it.each([
    ['-7 days', '2026-05-17T02:00:00Z'],
    ['-1 day', '2026-05-23T02:00:00Z'],
    ['-1 hour', '2026-05-24T01:00:00Z'],
    ['-30 minutes', '2026-05-24T01:30:00Z'],
    ['-45 seconds', '2026-05-24T01:59:15Z'],
    ['-2 weeks', '2026-05-10T02:00:00Z'],
    // 24 April is still AEST (DST ended 5 April), so the offset is the same.
    ['-1 month', '2026-04-24T02:00:00Z'],
    ['-1 year', '2025-05-24T02:00:00Z'],
    ['+1 week', '2026-05-31T02:00:00Z'],
    ['3 days ago', '2026-05-21T02:00:00Z'],
    ['now', '2026-05-24T02:00:00Z'],
    // Midnight in Melbourne is 14:00 UTC the day before.
    ['today', '2026-05-23T14:00:00Z'],
    ['midnight', '2026-05-23T14:00:00Z'],
    ['yesterday', '2026-05-22T14:00:00Z'],
    ['tomorrow', '2026-05-24T14:00:00Z'],
    ['Yesterday', '2026-05-22T14:00:00Z'],
  ])('%s resolves to %s', (val, expected) => {
    expect(valueFor(val)).toBe(expected);
  });

  it('resolves on every datetime attribute the preview models', () => {
    expect(valueFor('-1 hour', 'EndDateTime')).toBe('2026-05-24T01:00:00Z');
    expect(valueFor('-1 hour', 'DateTime')).toBe('2026-05-24T01:00:00Z');
  });

  it('lists the box fixture once Tags has been rewritten', () => {
    const res = termsToAst({
      terms: [
        { attr: 'Id', op: '=[]', val: '7,8' },
        { cnj: 'and', attr: 'StartDateTime', op: '>=', val: '-7 days' },
      ],
    }, now, ZONE);
    expect(res).toMatchObject({
      ok: true,
      ast: { where: { match: 'all', rules: [
        { field: 'id', op: 'in', value: [7, 8] },
        { field: 'start_time', op: 'gte', value: '2026-05-17T02:00:00Z' },
      ] } },
    });
  });

  it('sends an absolute value as the real instant of that wall clock in the zone', () => {
    expect(valueFor('2026-05-24 07:00')).toBe('2026-05-23T21:00:00Z');
    const la = termsToAst({ terms: [{ attr: 'StartDateTime', op: '>=', val: '2026-05-24 07:00' }] }, now, 'America/Los_Angeles');
    expect(la).toMatchObject({ ok: true, ast: { where: { rules: [{ value: '2026-05-24T14:00:00Z' }] } } });
  });
});
