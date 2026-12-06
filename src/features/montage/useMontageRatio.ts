import { useCallback, useMemo } from 'react';
import { displayDimensions } from '@/features/monitors/orientation';
import { useMontageStore } from '@/stores/montage';
import type { Monitor } from '@/types';
import { aspectRatioFor, averageRatio } from './ratio';

export interface MontageRatioControls {
  /** The Ratio chosen for every tile (legacy `zmMontageRatioForAll`). */
  ratio: string;
  /** Set it for every tile; clears the per-tile choices. */
  setRatio: (ratio: string) => void;
  /** That tile's Ratio: its own choice, else the one for all. */
  ratioFor: (monitorId: number) => string;
  setRatioFor: (monitorId: number, ratio: string) => void;
  /** Replace every per-tile choice, as loading a saved layout does. */
  setRatios: (ratios: Record<number, string>) => void;
  /** The CSS `aspect-ratio` for that tile, or undefined to leave it alone. */
  aspectFor: (monitor: Monitor) => string | undefined;
}

/**
 * Legacy montage Ratio selects for the wall. `auto` resolves to the preset
 * nearest the mean shape of `onScreen`, the monitors the wall shows. The
 * choices are the same persisted ones the classic montage reads.
 */
export function useMontageRatio(onScreen: Monitor[]): MontageRatioControls {
  const ratio = useMontageStore((s) => s.montageRatio);
  const byId = useMontageStore((s) => s.montageRatioById);
  const setRatio = useMontageStore((s) => s.setMontageRatio);
  const setRatioFor = useMontageStore((s) => s.setMontageRatioFor);
  const setRatios = useMontageStore((s) => s.setMontageRatios);

  const avgRatio = useMemo(
    () => averageRatio(onScreen.map((m) => displayDimensions(m))),
    [onScreen],
  );
  const ratioFor = useCallback((id: number) => byId[id] ?? ratio, [byId, ratio]);
  const aspectFor = useCallback(
    (m: Monitor) => aspectRatioFor(ratioFor(m.id), displayDimensions(m), avgRatio),
    [ratioFor, avgRatio],
  );

  return { ratio, setRatio, ratioFor, setRatioFor, setRatios, aspectFor };
}
