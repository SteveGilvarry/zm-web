import { useEffect, useRef } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { isTypingTarget } from '@/features/events/useEventHotkeys';
import type { Monitor } from '@/types';

/**
 * The monitor `step` places away from `currentId` in `monitors`, wrapping at
 * both ends; null when the list has fewer than two monitors or does not hold
 * `currentId`.
 */
export function neighbourMonitorId(monitors: Monitor[], currentId: number, step: number): number | null {
  const at = monitors.findIndex((m) => m.id === currentId);
  if (at < 0 || monitors.length < 2) return null;
  return monitors[(at + step + monitors.length) % monitors.length].id;
}

/**
 * Legacy watch.js:1202-1217 (#8195): Left and Right switch to the previous
 * and next monitor in the list the page cycles through. Keys aimed at an
 * input, select or textarea are left alone, as are modified keys and keys
 * pressed while a modal dialog is open.
 */
export function useWatchArrowKeys(monitorId: number, monitors: Monitor[], enabled = true): void {
  const navigate = useNavigate();
  // Read the latest list and id without re-subscribing on every render.
  const latest = useRef({ monitorId, monitors });
  useEffect(() => {
    latest.current = { monitorId, monitors };
  });

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const { monitorId: id, monitors: list } = latest.current;
      const next = neighbourMonitorId(list, id, e.key === 'ArrowRight' ? 1 : -1);
      if (next == null) return;
      e.preventDefault();
      // Keep `cycle=true`, as the cycle rotation does when it moves.
      void navigate({
        to: '/monitors/$monitorId',
        params: { monitorId: String(next) },
        search: (prev: Record<string, unknown>) => (prev.cycle ? { cycle: true } : {}),
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, navigate]);
}
