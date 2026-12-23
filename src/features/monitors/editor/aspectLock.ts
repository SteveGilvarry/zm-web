import { useState } from 'react';
import type { FieldValue } from './fields';

/** The width / height ratio an edit of either side keeps; null while the lock is off. */
export interface AspectLock {
  ratio: number | null;
  setRatio: (ratio: number | null) => void;
}

export function useAspectLock(): AspectLock {
  const [ratio, setRatio] = useState<number | null>(null);
  return { ratio, setRatio };
}

/** The ratio of the pair as it stands, or null when either side is unset. */
export function aspectOf(width: FieldValue, height: FieldValue): number | null {
  const w = Number(width);
  const h = Number(height);
  return w > 0 && h > 0 ? w / h : null;
}
