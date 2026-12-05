import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { EXPORT_FORMATS, type ExportFormat } from '@/lib/tableExport';

interface ExportMenuProps {
  /** Accessible name of the trigger and the menu. */
  label: string;
  onExport: (format: ExportFormat) => void;
  disabled?: boolean;
  /** Trigger content: icon, text or both. */
  children: ReactNode;
  /** Which edge of the trigger the menu lines up with. */
  align?: 'start' | 'end';
  /** Skin styling: each skin passes its own button, menu and item classes. */
  triggerClassName?: string;
  menuClassName?: string;
  itemClassName?: string;
  title?: string;
}

const defaultMenu = 'bg-surface border border-border rounded shadow-[var(--elevation-2)] py-1 text-sm text-fg min-w-32';
const defaultItem = 'block w-full text-start px-3 py-1 hover:bg-surface-2 focus:bg-surface-2 focus:outline-none';

/**
 * The bootstrap-table "Export data" dropdown: a button that opens the six
 * formats legacy offers (JSON, XML, CSV, TXT, SQL, MS-Excel). Picking one calls
 * `onExport`; the page builds the file from the rows it shows.
 */
export function ExportMenu({
  label, onExport, disabled, children, align = 'end',
  triggerClassName, menuClassName, itemClassName, title,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    itemRefs.current[0]?.focus();
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => el !== null);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (i: number) => { e.preventDefault(); items[(i + items.length) % items.length]?.focus(); };
    switch (e.key) {
      case 'ArrowDown': return move(at + 1);
      case 'ArrowUp': return move(at - 1);
      case 'Home': return move(0);
      case 'End': return move(items.length - 1);
      case 'Escape': e.preventDefault(); return close();
      case 'Tab': return setOpen(false);
    }
  };

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={triggerClassName}
      >
        {children}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className={clsx(
            'absolute top-full mt-1 z-30',
            align === 'end' ? 'end-0' : 'start-0',
            menuClassName ?? defaultMenu,
          )}
        >
          {EXPORT_FORMATS.map(({ format, label: name }, i) => (
            <button
              key={format}
              ref={(el) => { itemRefs.current[i] = el; }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={itemClassName ?? defaultItem}
              onClick={() => { onExport(format); close(); }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
