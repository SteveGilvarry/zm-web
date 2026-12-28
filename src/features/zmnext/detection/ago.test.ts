import { expect, it } from 'vitest';
import { ago } from './ago';

it.each([
  [20_000, 'now'], [120_000, '2 minutes ago'], [59 * 60_000, '59 minutes ago'], [60 * 60_000, '1 hour ago'], [50 * 3_600_000, '2 days ago'],
])('%i ms is %s', (ms, text) => { expect(ago(ms, 'en')).toBe(text); });
