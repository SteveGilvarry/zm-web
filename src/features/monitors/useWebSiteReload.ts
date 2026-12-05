import { useEffect, useState } from 'react';

/**
 * A WebSite monitor's Refresh: legacy reloads the embedded page every
 * `monitor.refresh` seconds (watch.js and montage.js `reloadWebSite`).
 * Returns a counter that goes up on each tick; use it as the frame's `key`
 * so React loads a fresh one. Refresh 0, empty or invalid never reloads,
 * and `paused` holds the timer (legacy stops it while streams are stopped).
 */
export function useWebSiteReload(refreshS: number | null | undefined, paused = false): number {
  const [key, setKey] = useState(0);
  const seconds = Number(refreshS ?? 0);
  const active = !paused && Number.isFinite(seconds) && seconds > 0;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setKey((k) => k + 1), seconds * 1000);
    return () => window.clearInterval(timer);
  }, [active, seconds]);
  return key;
}
