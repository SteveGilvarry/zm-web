// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { pack } from './e2e-shard.mjs';

describe('e2e shard packing', () => {
  const weights = { a: 100, b: 60, c: 50, d: 40, e: 10 };
  const weightOf = (f) => weights[f];

  it('puts every file in exactly one shard', () => {
    const shards = pack(Object.keys(weights), weightOf, 3);
    expect(shards.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('balances by seconds, not by file count', () => {
    // One 100 s file against five files that add up to 100 s.
    const w = { big: 100, s1: 20, s2: 20, s3: 20, s4: 20, s5: 20 };
    const shards = pack(Object.keys(w), (f) => w[f], 2);
    expect(shards).toEqual([['big'], ['s1', 's2', 's3', 's4', 's5']]);
  });

  it('gives the same split whatever order the files arrive in', () => {
    expect(pack(['e', 'd', 'c', 'b', 'a'], weightOf, 3)).toEqual(pack(['a', 'b', 'c', 'd', 'e'], weightOf, 3));
  });
});
