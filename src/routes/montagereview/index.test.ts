import { describe, expect, it } from 'vitest';
import { Route } from './index';

type Validate = (search: Record<string, unknown>) => Record<string, unknown>;
const validate = (Route.options as { validateSearch: Validate }).validateSearch;

describe('/montagereview validateSearch', () => {
  it('keeps speed, scale, fit and live when the router has parsed them as numbers', () => {
    // TanStack Router JSON-parses `?speed=2&fit=0&scale=0.5&live=0` into numbers.
    expect(validate({ speed: 2, fit: 0, scale: 0.5, live: 0, z4: 1.3, min_time: '2026-08-21 01:30:00' })).toMatchObject({
      speed: '2', fit: '0', scale: '0.5', live: '0', z4: '1.3', min_time: '2026-08-21 01:30:00',
    });
  });

  it('still takes strings and drops what it cannot read', () => {
    const out = validate({ speed: '5', scale: '', live: { x: 1 }, monitor_id: 'x' });
    expect(out.speed).toBe('5');
    expect(out.scale).toBeUndefined();
    expect(out.live).toBeUndefined();
    expect(out.monitor_id).toBeUndefined();
  });

  it('keeps a positive integer group (legacy `GroupId=`) and drops anything else', () => {
    expect(validate({ group: 3 }).group).toBe(3);
    expect(validate({ group: '4' }).group).toBe(4);
    // Several: legacy `GroupId[]=2&GroupId[]=5`.
    expect(validate({ group: '2,x,5,2' }).group).toBe('2,5');
    expect(validate({ group: 'x' }).group).toBeUndefined();
    expect(validate({ group: 0 }).group).toBeUndefined();
  });
});
