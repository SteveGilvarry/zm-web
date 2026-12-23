import { useState } from 'react';

function read<K extends string>(storageKey: string, keys: readonly K[]): K[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const hidden = keys.filter((k) => parsed.includes(k));
    return hidden.length < keys.length ? hidden : [];
  } catch {
    return [];
  }
}

/**
 * Which of a table's columns are hidden, remembered per browser. This is
 * bootstrap-table's `data-show-columns` with `data-cookie`: the last column
 * left cannot be hidden.
 */
export function useHiddenColumns<K extends string>(storageKey: string, keys: readonly K[]) {
  const [hidden, setHidden] = useState<K[]>(() => read(storageKey, keys));
  const visible = keys.filter((k) => !hidden.includes(k));

  const toggle = (key: K) => {
    if (visible.length === 1 && visible[0] === key) return;
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    setHidden(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Storage can be off; the choice then lasts until the page closes.
    }
  };

  return { visible, isVisible: (key: K) => visible.includes(key), toggle };
}
