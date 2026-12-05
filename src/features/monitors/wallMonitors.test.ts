import { describe, expect, it } from 'vitest';
import type { Monitor } from '@/types';
import { liveWallMonitors, reviewWallMonitors } from './wallMonitors';

const mon = (id: number, over: Partial<Monitor> = {}): Monitor =>
  ({ id, name: `m${id}`, type: 'Ffmpeg', capturing: 'Always', deleted: false, ...over } as Monitor);

const capturing = mon(1);
const notCapturing = mon(2, { capturing: 'None' });
const website = mon(3, { type: 'WebSite' });
const deleted = mon(71, { capturing: 'None', deleted: true });
const deletedCapturing = mon(72, { capturing: 'Always', deleted: 1 as unknown as boolean });
const all = [capturing, notCapturing, website];

const ids = (ms: Monitor[]) => ms.map((m) => m.id);

describe('liveWallMonitors (Montage, Cycle)', () => {
  it('skips Capturing None before the filter reports', () => {
    expect(ids(liveWallMonitors(all, null))).toEqual([1, 3]);
  });

  it('does not tile a soft-deleted Capturing None monitor picked by Status Deleted', () => {
    expect(ids(liveWallMonitors(all, [deleted]))).toEqual([]);
    expect(ids(liveWallMonitors(all, [capturing, deleted]))).toEqual([1]);
  });

  it('applies the same Capturing gate to a deleted monitor as legacy does', () => {
    expect(ids(liveWallMonitors(all, [deletedCapturing]))).toEqual([72]);
  });

  it('keeps list order, filter survivors only', () => {
    expect(ids(liveWallMonitors(all, [website, capturing]))).toEqual([1, 3]);
  });
});

describe('reviewWallMonitors (Montage Review)', () => {
  it('gives a non-capturing monitor a cell; skips WebSite monitors', () => {
    expect(ids(reviewWallMonitors(all, null))).toEqual([1, 2]);
  });

  it('gives a deleted monitor a cell when the filter picks it, whatever its Capturing', () => {
    expect(ids(reviewWallMonitors(all, [deleted]))).toEqual([71]);
    expect(ids(reviewWallMonitors(all, [notCapturing, deleted]))).toEqual([2, 71]);
  });

  it('never lists a deleted monitor the filter did not return', () => {
    expect(ids(reviewWallMonitors([...all, deleted], [capturing]))).toEqual([1]);
  });
});
