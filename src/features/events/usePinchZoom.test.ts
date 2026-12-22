import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { zoomAt, clampPan, usePinchZoom, PINCH_MAX, PINCH_MIN, PINCH_STEP } from './usePinchZoom';

const at = (scale: number, x = 0, y = 0) => ({ scale, x, y });

describe('zoomAt', () => {
  it('keeps the point under the gesture where it was', () => {
    // Zooming 2× centred 100px right of centre: that point must not move.
    const next = zoomAt(at(1), 2, 100, 0);
    const before = 100; // distance of the point from the origin, unscaled
    const after = before * next.scale + next.x;
    expect(after).toBeCloseTo(100, 6);
  });

  it('snaps back to the identity transform at 1×', () => {
    expect(zoomAt(at(2, 40, -20), 1, 10, 10)).toEqual({ scale: 1, x: 0, y: 0 });
    // …and cannot be pushed below it.
    expect(zoomAt(at(2, 40, -20), 0.2, 10, 10)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('clamps to the zoom range', () => {
    expect(zoomAt(at(4), 99, 0, 0).scale).toBe(PINCH_MAX);
    expect(zoomAt(at(1), PINCH_MIN, 0, 0).scale).toBe(PINCH_MIN);
  });

  it('composes: two pinches to 2× match one to 4×', () => {
    const once = zoomAt(at(1), 4, 30, 12);
    const twice = zoomAt(zoomAt(at(1), 2, 30, 12), 4, 30, 12);
    expect(twice.scale).toBe(once.scale);
    expect(twice.x).toBeCloseTo(once.x, 6);
    expect(twice.y).toBeCloseTo(once.y, 6);
  });
});

describe('clampPan', () => {
  it('does not move anything at 1×', () => {
    expect(clampPan(at(1, 500, 500), 800, 450)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('stops the content being dragged off the frame', () => {
    const panned = clampPan(at(2, 5000, -5000), 800, 450);
    expect(panned.x).toBeLessThanOrEqual(800);
    expect(panned.y).toBeGreaterThanOrEqual(-450);
    expect(panned.scale).toBe(2);
  });

  it('leaves a pan inside the slack alone', () => {
    expect(clampPan(at(2, 20, -10), 800, 450)).toEqual({ scale: 2, x: 20, y: -10 });
  });
});

describe('usePinchZoom — buttons and click-to-zoom', () => {
  /** A mounted div wired to the hook, with a real box for the maths. */
  function mount(clickToZoom: boolean) {
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(el);
    const hook = renderHook(() => usePinchZoom<HTMLDivElement>(true, clickToZoom));
    act(() => hook.result.current.ref(el));
    return { el, hook };
  }

  it('steps in and out about the centre and stops at 1×', () => {
    const { hook } = mount(false);

    act(() => hook.result.current.zoomIn());
    expect(hook.result.current.scale).toBeCloseTo(PINCH_STEP, 6);
    expect(hook.result.current.zoomed).toBe(true);

    act(() => hook.result.current.zoomOut());
    expect(hook.result.current.scale).toBe(PINCH_MIN);
    expect(hook.result.current.zoomed).toBe(false);

    act(() => hook.result.current.zoomOut());
    expect(hook.result.current.scale).toBe(PINCH_MIN);
  });

  it('zooms towards a click only when click-to-zoom is on', () => {
    const off = mount(false);
    act(() => { off.el.dispatchEvent(new MouseEvent('click', { clientX: 150, clientY: 50, bubbles: true })); });
    expect(off.hook.result.current.scale).toBe(PINCH_MIN);

    const on = mount(true);
    act(() => { on.el.dispatchEvent(new MouseEvent('click', { clientX: 150, clientY: 50, bubbles: true })); });
    expect(on.hook.result.current.scale).toBeCloseTo(PINCH_STEP, 6);
    // Clicked right of centre, so the picture shifts left to bring it in.
    const shift = /translate\((-?[\d.]+)px/.exec(String(on.hook.result.current.style.transform));
    expect(Number(shift![1])).toBeLessThan(0);
  });
});

describe('usePinchZoom — wheel and double-click', () => {
  function mount(options: Parameters<typeof usePinchZoom>[2] = {}) {
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(el);
    const hook = renderHook(() => usePinchZoom<HTMLDivElement>(true, false, options));
    act(() => hook.result.current.ref(el));
    return { el, hook };
  }
  const wheel = (init: WheelEventInit) =>
    new WheelEvent('wheel', { clientX: 100, clientY: 50, bubbles: true, cancelable: true, ...init });

  it('zooms one step per notch on shift + wheel, as legacy panzoom binds it', () => {
    const { el, hook } = mount();
    const up = wheel({ shiftKey: true, deltaY: -100 });
    act(() => { el.dispatchEvent(up); });
    expect(up.defaultPrevented).toBe(true);
    expect(hook.result.current.scale).toBeCloseTo(PINCH_STEP, 6);
    // A browser that turns a shifted wheel horizontal still zooms.
    act(() => { el.dispatchEvent(wheel({ shiftKey: true, deltaX: 100 })); });
    expect(hook.result.current.scale).toBe(PINCH_MIN);
  });

  it('leaves a plain wheel to scroll the page', () => {
    const { el, hook } = mount();
    const plain = wheel({ deltaY: -100 });
    act(() => { el.dispatchEvent(plain); });
    expect(plain.defaultPrevented).toBe(false);
    expect(hook.result.current.scale).toBe(PINCH_MIN);
  });

  it('resets on double-click by default', () => {
    const { el, hook } = mount();
    act(() => hook.result.current.zoomIn());
    act(() => { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(hook.result.current.scale).toBe(PINCH_MIN);
  });

  it('hands the double-click to the caller when asked, and keeps the zoom', () => {
    let calls = 0;
    const { el, hook } = mount({ onDoubleClick: () => { calls += 1; } });
    act(() => hook.result.current.zoomIn());
    act(() => { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(calls).toBe(1);
    expect(hook.result.current.scale).toBeCloseTo(PINCH_STEP, 6);
  });
});

describe('usePinchZoom — remembered level', () => {
  it('opens at the remembered level, reports changes to one decimal and restores it unpanned for the next picture', () => {
    const seen: number[] = [];
    const memory = (key: number, scale: number) => ({ key, scale, onChange: (z: number) => { seen.push(z); } });
    const hook = renderHook(({ m }) => usePinchZoom<HTMLDivElement>(true, false, { memory: m }), {
      initialProps: { m: memory(1, 1.7) as ReturnType<typeof memory> | undefined },
    });
    expect(hook.result.current.scale).toBe(1.7);

    act(() => hook.result.current.zoomIn());
    expect(seen.at(-1)).toBe(2.2);

    // Another event, on a monitor that was left at 1x.
    hook.rerender({ m: memory(2, 1) });
    expect(hook.result.current.scale).toBe(1);
    // …and one on a zoomed monitor: only the level comes back, not the pan.
    hook.rerender({ m: memory(3, 2.2) });
    expect(hook.result.current.style.transform).toBe('translate(0px, 0px) scale(2.2)');
  });

  it('waits for the event: the level is restored once its monitor is known', () => {
    const seen: number[] = [];
    const hook = renderHook(({ m }: { m: Parameters<typeof usePinchZoom>[2] }) => usePinchZoom<HTMLDivElement>(true, false, m), {
      initialProps: { m: {} as Parameters<typeof usePinchZoom>[2] },
    });
    expect(seen).toEqual([]);
    hook.rerender({ m: { memory: { key: 9, scale: 1.8, onChange: (z) => { seen.push(z); } } } });
    expect(hook.result.current.scale).toBe(1.8);
    // Never written over with the 1x it stood at before.
    expect(seen).toEqual([1.8]);
  });
});
