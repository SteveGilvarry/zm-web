import { useEffect, useRef, useState } from 'react';

/** Legacy `imageLoadTimesNeeded` (`montagereview.js.php`): rounds per evaluation. */
export const DISPLAY_RATE_ROUNDS = 15;

/**
 * Legacy `evaluateLoadTimes`: the wall's refresh rate per second, averaged
 * over 15 playhead moves. `measuring` is off while the wall stands still or a
 * cell has no picture; such rounds do not count, and the last rate stays.
 */
export function useDisplayRate(playhead: Date, measuring: boolean): number | null {
  const [rate, setRate] = useState<number | null>(null);
  const sample = useRef<{ start: number; rounds: number } | null>(null);
  useEffect(() => {
    if (!measuring) {
      sample.current = null;
      return;
    }
    const now = performance.now();
    if (!sample.current) {
      sample.current = { start: now, rounds: 0 };
      return;
    }
    sample.current.rounds += 1;
    const { start, rounds } = sample.current;
    if (rounds < DISPLAY_RATE_ROUNDS || now <= start) return;
    setRate((rounds * 1000) / (now - start));
    sample.current = { start: now, rounds: 0 };
  }, [playhead, measuring]);
  return rate;
}
