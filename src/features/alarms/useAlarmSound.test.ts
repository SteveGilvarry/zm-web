import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAuthStore } from '@/stores/auth';
import { useAlarmSound } from './useAlarmSound';

let playImpl: () => Promise<void> | undefined;
const played: string[] = [];
let play: ReturnType<typeof vi.spyOn>;
let pause: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  played.length = 0;
  playImpl = () => Promise.resolve();
  useAuthStore.setState({ accessToken: 'tok', refreshToken: 'r', user: null, isAuthenticated: true });
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    played.push(this.src);
    return playImpl() as Promise<void>;
  });
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.getState().clearAuth();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('useAlarmSound', () => {
  it('plays the named file from the sounds route with the token in the query', () => {
    const { result } = renderHook(() => useAlarmSound('snap.ogg'));
    result.current();
    expect(played).toHaveLength(1);
    expect(new URL(played[0]).pathname).toBe('/api/v3/system/sounds/snap.ogg');
    expect(new URL(played[0]).searchParams.get('token')).toBe('tok');
  });

  it('creates nothing when the sound is off', () => {
    const spy = vi.spyOn(window, 'Audio');
    const { result } = renderHook(() => useAlarmSound(''));
    result.current();
    expect(spy).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
  });

  it('plays once per call and stops a sound still running before the next', () => {
    const { result } = renderHook(() => useAlarmSound('snap.ogg'));
    result.current();
    expect(pause).not.toHaveBeenCalled();
    result.current();
    expect(play).toHaveBeenCalledTimes(2);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('cuts the sound when the page goes away', () => {
    const { result, unmount } = renderHook(() => useAlarmSound('snap.ogg'));
    result.current();
    unmount();
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('swallows an autoplay block, notes it once, and keeps trying on later alarms', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    playImpl = () => Promise.reject(new DOMException('no gesture', 'NotAllowedError'));
    const { result } = renderHook(() => useAlarmSound('snap.ogg'));
    result.current();
    await flush();
    result.current();
    await flush();
    expect(play).toHaveBeenCalledTimes(2);
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('gives up on a file that will not load (404) instead of asking again every alarm', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    playImpl = () => Promise.reject(new DOMException('no source', 'NotSupportedError'));
    const { result, rerender } = renderHook(({ name }) => useAlarmSound(name), { initialProps: { name: 'gone.ogg' } });
    result.current();
    await flush();
    result.current();
    await flush();
    expect(play).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    // A different file name gets its own chance.
    playImpl = () => Promise.resolve();
    rerender({ name: 'snap.ogg' });
    result.current();
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('copes with an engine whose play() returns nothing', () => {
    playImpl = () => undefined;
    const { result } = renderHook(() => useAlarmSound('snap.ogg'));
    expect(() => result.current()).not.toThrow();
  });
});
