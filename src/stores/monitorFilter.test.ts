import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMonitorFilterStore } from './monitorFilter';

const KEY = 'zm-monitor-filter';

describe('useMonitorFilterStore', () => {
  beforeEach(() => {
    useMonitorFilterStore.getState().reset();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('drops the old Status and Source picks from a version 0 tab and keeps the rest', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({
      version: 0,
      state: { groupIds: [3], capturing: ['Always'], status: ['active'], source: ['Ffmpeg'], monitorIds: [7] },
    }));

    await useMonitorFilterStore.persist.rehydrate();

    const s = useMonitorFilterStore.getState();
    expect(s.status).toEqual([]);
    expect(s.source).toBe('');
    expect(s.name).toBe('');
    expect(s.groupIds).toEqual([3]);
    expect(s.capturing).toEqual(['Always']);
    expect(s.monitorIds).toEqual([7]);
  });

  it('keeps a version 1 filter as it was saved', async () => {
    localStorage.setItem(KEY, JSON.stringify({
      version: 1,
      state: { name: '^Drive', status: ['Connected'], source: '192.0.2' },
    }));

    await useMonitorFilterStore.persist.rehydrate();

    const s = useMonitorFilterStore.getState();
    expect(s.name).toBe('^Drive');
    expect(s.status).toEqual(['Connected']);
    expect(s.source).toBe('192.0.2');
  });

  it('saves the name and source text, and reset clears every term', () => {
    const s = useMonitorFilterStore.getState();
    s.setName('front');
    s.setSource('10.0');
    expect(JSON.parse(localStorage.getItem(KEY)!).state).toMatchObject({ name: 'front', source: '10.0' });

    useMonitorFilterStore.getState().reset();
    expect(useMonitorFilterStore.getState()).toMatchObject({ name: '', source: '', status: [], groupIds: [] });
  });

  it('takes over a filter the tab still holds in sessionStorage, then keeps it for later sessions', async () => {
    sessionStorage.setItem(KEY, JSON.stringify({ version: 1, state: { name: '^Drive' } }));
    await useMonitorFilterStore.persist.rehydrate();
    expect(useMonitorFilterStore.getState().name).toBe('^Drive');

    useMonitorFilterStore.getState().setSource('10.0');
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY)!).state).toMatchObject({ name: '^Drive', source: '10.0' });
  });

  it('still filters when the browser refuses storage', () => {
    const refuse = () => { throw new DOMException('denied', 'SecurityError'); };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    expect(() => useMonitorFilterStore.getState().setName('front')).not.toThrow();
    expect(useMonitorFilterStore.getState().name).toBe('front');
  });
});
