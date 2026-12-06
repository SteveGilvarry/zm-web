import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickStripTerms, useEventsStripStore } from './eventsStrip';

const KEY = 'zm-events-strip';

describe('useEventsStripStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useEventsStripStore.getState().clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('saves only the strip terms legacy remembers, in localStorage', () => {
    useEventsStripStore.getState().save({
      monitor_id: [2, 4], group: 3, start: '2026-12-01T08:00', end: '2026-12-02T08:00',
      notes: 'Motion', tag: 'none', archived: false,
      // Not strip terms: never remembered.
      ...({ cause: 'Motion', q: 'front', storage: 1, page: 3 } as object),
    });
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
      version: 1,
      state: {
        terms: {
          monitor_id: [2, 4], group: 3, start: '2026-12-01T08:00', end: '2026-12-02T08:00',
          notes: 'Motion', tag: 'none', archived: false,
        },
      },
    });
  });

  it('clear forgets every term', () => {
    useEventsStripStore.getState().save({ monitor_id: 2 });
    useEventsStripStore.getState().clear();
    expect(useEventsStripStore.getState().terms).toEqual({});
    expect(JSON.parse(localStorage.getItem(KEY)!).state.terms).toEqual({});
  });

  it('restores a version 1 entry, dropping values a URL could not carry', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      version: 1,
      state: { terms: { monitor_id: 2, group: 'x', archived: 'true', cause: 'Motion' } },
    }));
    await useEventsStripStore.persist.rehydrate();
    expect(useEventsStripStore.getState().terms).toEqual({ monitor_id: 2, archived: true });
  });

  it('migrates an entry of another version by keeping what still fits', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      version: 0,
      state: { terms: { monitor_id: '2,5', notes: ['Motion', ''], q: 'front' } },
    }));
    await useEventsStripStore.persist.rehydrate();
    expect(useEventsStripStore.getState().terms).toEqual({ monitor_id: [2, 5], notes: 'Motion' });
  });

  it('migrates an entry with no terms to none', async () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 0, state: null }));
    await useEventsStripStore.persist.rehydrate();
    expect(useEventsStripStore.getState().terms).toEqual({});
  });

  it('reads a corrupt entry as nothing stored', async () => {
    localStorage.setItem(KEY, '{not json');
    await useEventsStripStore.persist.rehydrate();
    expect(useEventsStripStore.getState().terms).toEqual({});
  });

  it('keeps working when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    await useEventsStripStore.persist.rehydrate();
    expect(() => useEventsStripStore.getState().save({ monitor_id: 2 })).not.toThrow();
    expect(useEventsStripStore.getState().terms).toEqual({ monitor_id: 2 });
    expect(() => useEventsStripStore.persist.clearStorage()).not.toThrow();
  });
});

describe('pickStripTerms', () => {
  it('reads nothing from a value that is not an object', () => {
    expect(pickStripTerms(undefined)).toEqual({});
    expect(pickStripTerms('monitor_id=2')).toEqual({});
  });
});
