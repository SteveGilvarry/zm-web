import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

interface ColumnMenuProps<K extends string> {
  /** Accessible name of the trigger and the panel. */
  label: string;
  columns: readonly { key: K; label: string }[];
  visible: readonly K[];
  onToggle: (key: K) => void;
  /** Trigger content: icon, text or both. */
  children: ReactNode;
  triggerClassName?: string;
  menuClassName?: string;
  itemClassName?: string;
}

const defaultMenu = 'bg-surface border border-border rounded shadow-[var(--elevation-2)] py-1 text-sm text-fg min-w-40';
const defaultItem = 'flex items-center gap-2 px-3 py-1 cursor-pointer hover:bg-surface-2';

/**
 * The bootstrap-table "Columns" dropdown: a button that opens one checkbox
 * per column. Pair it with `useHiddenColumns`. Each skin passes its own
 * classes, as with `ExportMenu`.
 */
export function ColumnMenu<K extends string>({
  label, columns, visible, onToggle, children, triggerClassName, menuClassName, itemClassName,
}: ColumnMenuProps<K>) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    // On the document: Safari leaves focus on the page when a button or a
    // checkbox is clicked, so a handler on this element would not hear it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={triggerClassName}
      >
        {children}
      </button>
      {open && (
        <div
          id={panelId}
          role="group"
          aria-label={label}
          className={`absolute top-full end-0 mt-1 z-30 ${menuClassName ?? defaultMenu}`}
        >
          {columns.map((c) => (
            <label key={c.key} className={itemClassName ?? defaultItem}>
              <input
                type="checkbox"
                checked={visible.includes(c.key)}
                disabled={visible.length === 1 && visible[0] === c.key}
                onChange={() => onToggle(c.key)}
              />
              {c.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
