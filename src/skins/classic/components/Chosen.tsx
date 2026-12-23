import {
  useEffect, useId, useMemo, useRef, useState,
  type FocusEvent, type KeyboardEvent,
} from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ChevronDown, X } from 'lucide-react';

export interface ChosenOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface ChosenCommonProps {
  id?: string;
  /** Accessible name of the picker; also names the clear button. */
  label: string;
  options: ChosenOption[];
  /** Shown in the empty box; legacy's `data-placeholder`, usually "All". */
  placeholder?: string;
  /** Width and the like; the box itself is `inline-block`. */
  className?: string;
}

interface ChosenMultipleProps extends ChosenCommonProps {
  mode?: 'multiple';
  value: string[];
  onChange: (next: string[]) => void;
  /** Legacy's `.btn-term-remove-all` (×) in the top-right corner. */
  clearButton?: boolean;
}

interface ChosenSingleProps extends ChosenCommonProps {
  mode: 'single';
  value: string | null;
  onChange: (next: string | null) => void;
  /**
   * Chosen's `allow_single_deselect`: an × that clears the choice. Legacy
   * sets the option everywhere, but Chosen only draws the × when the
   * select's first option has empty text, so most callers leave it off.
   */
  allowDeselect?: boolean;
  disabled?: boolean;
  /** Title on the closed box, as legacy puts one on some selects. */
  title?: string;
  /**
   * Chosen's `disable_search_threshold`: with this many options or fewer
   * the drop has no search field. ZM sets 10 (`skin.js` `applyChosen`).
   */
  searchThreshold?: number;
}

export type ClassicChosenProps = ChosenMultipleProps | ChosenSingleProps;

/**
 * Legacy's Chosen select. `mode="single"` is Chosen on a plain `<select>`;
 * the default is the multi-select.
 */
export function ClassicChosen(props: ClassicChosenProps) {
  return props.mode === 'single' ? <ChosenSingle {...props} /> : <ChosenMultiple {...props} />;
}

/**
 * Legacy's Chosen multi-select (`chosen.jquery.js`, `class="chosen"
 * multiple`): one bordered box holding a grey chip per picked option and a
 * search field, a drop-down of the remaining options under it, and ZM's
 * clear-all button over the top-right corner. The sizes and colours are
 * `chosen.css` with `skin.css`'s overrides (4 px radius, rgb(200,200,200)
 * border). Behaviour follows Chosen's multi mode: `search_contains`, the
 * drop closes after a pick, Backspace on an empty search removes the last
 * chip, Escape closes.
 */
function ChosenMultiple({
  id, label, options, value, onChange, placeholder, className, clearButton = true,
}: ChosenMultipleProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => new Set(value), [value]);
  const chips = useMemo(
    () => value.map((v) => ({ value: v, label: (options.find((o) => o.value === v)?.label ?? v).trim() })),
    [value, options],
  );
  // Chosen hides nothing: a picked option stays listed, greyed, and a click
  // on it does nothing (`result-selected` loses `active-result`); only the
  // chip's × or Backspace removes it. The search is a case-insensitive
  // substring match (`search_contains: true`).
  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    return options.filter((o) => !q || o.label.toLowerCase().includes(q));
  }, [options, search]);
  const pickable = results.filter((o) => !o.disabled && !selected.has(o.value));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Any (re)open or a new search starts the highlight at the first match.
  const show = () => { setOpen(true); setHighlight(0); };

  const pick = (v: string) => {
    onChange([...value, v]);
    setSearch('');
    setOpen(false);
  };
  const remove = (v: string) => onChange(value.filter((x) => x !== v));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) show();
        else setHighlight((h) => Math.min(h + 1, Math.max(pickable.length - 1, 0)));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlight((h) => Math.max(h - 1, 0));
        break;
      case 'Enter':
        if (open && pickable[highlight]) {
          e.preventDefault();
          pick(pickable[highlight].value);
        }
        break;
      case 'Escape':
        if (open) {
          e.preventDefault();
          setOpen(false);
          setSearch('');
        }
        break;
      case 'Backspace':
        if (search === '' && value.length > 0) {
          e.preventDefault();
          remove(value[value.length - 1]);
        }
        break;
      default:
        break;
    }
  };

  const highlighted = pickable[highlight];
  const optionId = (o: ChosenOption) => `${autoId}-opt-${options.indexOf(o)}`;
  // Focus leaving the picker (Tab, or a click elsewhere that moves focus)
  // closes it; the document mousedown below covers clicks on nothing.
  const onBlur = (e: FocusEvent<HTMLSpanElement>) => {
    if (rootRef.current?.contains(e.relatedTarget as Node | null)) return;
    setOpen(false);
    setSearch('');
  };

  return (
    <span
      ref={rootRef}
      onBlur={onBlur}
      // A z-index makes the root a stacking context, so the clear button's
      // z-[1011] stays inside the picker instead of showing through a modal.
      // Open, the picker lifts above its neighbours so the drop covers them.
      className={clsx('relative inline-block text-start align-top', open ? 'z-[1010]' : 'z-0', className)}
    >
      {/* The box: `.chosen-container-multi .chosen-choices`. */}
      <span
        onMouseDown={(e) => {
          // Keep focus in the search field, as Chosen does, unless a chip's
          // × or the clear-all button was the target.
          if ((e.target as HTMLElement).closest('button')) return;
          e.preventDefault();
          inputRef.current?.focus();
          show();
        }}
        className={clsx(
          'flex min-h-[29px] w-full cursor-text flex-wrap items-center rounded-[4px] border border-[#c8c8c8] bg-white px-[5px]',
          'bg-[linear-gradient(#eee_1%,#fff_15%)]',
          open && 'shadow-[0_0_5px_rgba(0,0,0,0.3)]',
          clearButton && 'pe-6',
        )}
      >
        {chips.map((c) => (
          <span
            key={c.value}
            className="relative my-[3px] me-[5px] inline-flex max-w-full items-center rounded-[3px] border border-[#aaa] bg-[#eee] bg-[linear-gradient(#f4f4f4_20%,#f0f0f0_50%,#e8e8e8_52%,#eee_100%)] ps-[5px] pe-5 py-[3px] text-[13px] leading-[13px] text-[#333]"
          >
            <span className="truncate">{c.label}</span>
            <button
              type="button"
              onClick={() => remove(c.value)}
              aria-label={t('Remove {{label}}', { label: c.label })}
              className="absolute end-[3px] top-[3px] inline-flex h-3 w-3 items-center justify-center text-[#666] hover:text-[#111]"
            >
              <X size={10} strokeWidth={3} aria-hidden />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open && highlighted ? optionId(highlighted) : undefined}
          autoComplete="off"
          value={search}
          placeholder={chips.length === 0 ? placeholder : undefined}
          onChange={(e) => { setSearch(e.target.value); show(); }}
          onFocus={show}
          onKeyDown={onKeyDown}
          // `chosen-search` is an unlayered rule in index.css: the active box carries
          // the focus look, as Chosen's does, not the field inside it.
          className="chosen-search my-px h-[25px] min-w-[25px] flex-1 border-0 bg-transparent p-0 text-sm text-zinc-900 placeholder:text-[#999]"
          style={{ width: chips.length === 0 ? undefined : `${Math.max(search.length, 1)}ch` }}
        />
      </span>
      {clearButton && (
        <span className="absolute end-0 top-[2px] z-[1011]">
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={value.length === 0}
            aria-label={t('Clear {{label}}', { label: label.toLocaleLowerCase() })}
            title={t('Clear {{label}}', { label: label.toLocaleLowerCase() })}
            className="inline-flex h-6 min-w-6 items-center justify-center rounded-[3px] border border-[#ccc] bg-white/90 text-[#666] hover:border-[#999] hover:bg-[#f0f0f0] hover:text-[#333] disabled:text-[#ccc] disabled:hover:border-[#ccc] disabled:hover:bg-white/90"
          >
            <X size={16} aria-hidden />
          </button>
        </span>
      )}
      {/* The drop: `.chosen-drop` + `.chosen-results`. */}
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          aria-multiselectable="true"
          className="absolute start-0 top-full z-[1010] m-0 max-h-60 w-full list-none overflow-y-auto rounded-b-[4px] border border-t-0 border-[#aaa] bg-white py-1 ps-0 pe-0 text-sm text-[#444] shadow-[0_4px_5px_rgba(0,0,0,0.15)]"
        >
          {results.length === 0 && (
            <li className="bg-[#f4f4f4] px-1.5 py-[5px] leading-[15px] text-[#777]">
              {t('No results match "{{search}}"', { search })}
            </li>
          )}
          {results.map((o) => {
            const isSelected = selected.has(o.value);
            const isHighlighted = highlighted?.value === o.value;
            return (
              <li
                key={o.value}
                id={optionId(o)}
                role="option"
                aria-selected={isSelected}
                aria-disabled={o.disabled || undefined}
                data-value={o.value}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => {
                  const i = pickable.findIndex((p) => p.value === o.value);
                  if (i >= 0) setHighlight(i);
                }}
                onClick={() => {
                  if (o.disabled || isSelected) return;
                  pick(o.value);
                }}
                className={clsx(
                  'whitespace-pre px-1.5 py-[5px] leading-[15px]',
                  isHighlighted && 'bg-[#3875d7] bg-[linear-gradient(#3875d7_20%,#2a62bc_90%)] text-white',
                  isSelected && !isHighlighted && 'text-[#ccc]',
                  o.disabled ? 'cursor-default text-[#ccc]' : 'cursor-pointer',
                )}
              >
                {o.label}
              </li>
            );
          })}
        </ul>
      )}
    </span>
  );
}

/**
 * Chosen's single mode (`.chosen-container-single`): a box showing the
 * chosen option's text with the arrow at the end, and a drop holding a
 * search field (only above `searchThreshold` options) over the results.
 * The drop opens with the chosen option highlighted; a pick, Escape or a
 * click outside closes it and puts focus back on the box. The box is a
 * `<button>` so a `<label htmlFor>` names it, as legacy's labels do.
 */
function ChosenSingle({
  id, label, options, value, onChange, placeholder, className,
  allowDeselect = false, disabled = false, title, searchThreshold = 10,
}: ChosenSingleProps) {
  const { t } = useTranslation();
  const autoId = useId();
  const listId = `${autoId}-list`;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Type-ahead when there is no search field: what was typed in the last
  // second, as a native select keeps it.
  const typed = useRef({ text: '', at: 0 });

  const searchable = options.length > searchThreshold;
  const chosen = value == null ? undefined : options.find((o) => o.value === value);
  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    return options.filter((o) => !q || o.label.toLowerCase().includes(q));
  }, [options, search]);
  const pickable = results.filter((o) => !o.disabled);
  const highlighted = pickable[highlight];

  const close = (refocus: boolean) => {
    setOpen(false);
    setSearch('');
    if (refocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open && searchable) searchRef.current?.focus();
  }, [open, searchable]);

  const show = () => {
    if (disabled) return;
    const at = options.filter((o) => !o.disabled).findIndex((o) => o.value === value);
    setHighlight(Math.max(at, 0));
    setOpen(true);
    // Safari does not focus a button it is clicked on, and the keys go to
    // whatever has focus. A search field takes it from here once it is drawn.
    triggerRef.current?.focus();
  };

  const pick = (v: string) => {
    if (v !== value) onChange(v);
    close(true);
  };

  // Without a search field, typing on the box jumps to the first option
  // whose label starts with the typed text, else the first that contains it.
  const typeAhead = (e: KeyboardEvent<HTMLElement>): boolean => {
    if (searchable || e.currentTarget !== triggerRef.current) return false;
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return false;
    const now = e.timeStamp;
    const text = (now - typed.current.at > 1000 ? '' : typed.current.text) + e.key;
    // A lone space opens or picks, as on a native select.
    if (text === ' ') return false;
    e.preventDefault();
    typed.current = { text, at: now };
    const q = text.toLowerCase();
    const choices = options.filter((o) => !o.disabled);
    let at = choices.findIndex((o) => o.label.trim().toLowerCase().startsWith(q));
    if (at < 0) at = choices.findIndex((o) => o.label.toLowerCase().includes(q));
    if (!open) setOpen(true);
    if (at >= 0) setHighlight(at);
    return true;
  };

  // Shared by the box (no search field) and the search field.
  const onListKey = (e: KeyboardEvent<HTMLElement>) => {
    if (typeAhead(e)) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) show();
        else setHighlight((h) => Math.min(h + 1, Math.max(pickable.length - 1, 0)));
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) show();
        else setHighlight((h) => Math.max(h - 1, 0));
        return;
      case 'Enter':
      case ' ':
        // A space is text in the search field.
        if (e.key === ' ' && e.currentTarget !== triggerRef.current) return;
        e.preventDefault();
        if (!open) show();
        else if (highlighted) pick(highlighted.value);
        return;
      case 'Escape':
        if (open) {
          e.preventDefault();
          close(true);
        }
        return;
      case 'Tab':
        if (open) close(false);
        return;
      default:
        return;
    }
  };

  const optionId = (o: ChosenOption) => `${autoId}-opt-${options.indexOf(o)}`;
  const activeId = open && highlighted ? optionId(highlighted) : undefined;
  const showDeselect = allowDeselect && value != null && value !== '' && !disabled;

  return (
    <span
      ref={rootRef}
      className={clsx('relative inline-block min-w-[8em] text-start align-middle text-[13px]', className)}
    >
      {/* `.chosen-single`: the closed box. */}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={searchable ? undefined : activeId}
        disabled={disabled}
        title={title}
        onClick={() => (open ? close(true) : show())}
        onKeyDown={onListKey}
        className={clsx(
          'relative block h-[25px] w-full overflow-hidden whitespace-nowrap rounded-[4px] border border-[#c8c8c8] ps-2 text-start leading-[24px] text-[#444]',
          'bg-white bg-[linear-gradient(#fff_20%,#f6f6f6_50%,#eee_52%,#f4f4f4_100%)] shadow-[0_1px_1px_rgba(0,0,0,0.1)]',
          open && 'rounded-b-none shadow-[0_0_5px_rgba(0,0,0,0.3)]',
          disabled ? 'cursor-default opacity-50' : 'cursor-pointer',
        )}
      >
        <span className={clsx('block truncate', showDeselect ? 'me-[38px]' : 'me-[26px]', !chosen && 'text-[#999]')}>
          {chosen ? chosen.label.trim() : (placeholder ?? t('Select an Option'))}
        </span>
        {/* `div b`: the arrow. */}
        <span aria-hidden className="absolute end-0 top-0 flex h-full w-[18px] items-center justify-center">
          <ChevronDown size={12} strokeWidth={2.5} className={clsx('text-[#444]', open && 'rotate-180')} />
        </span>
      </button>
      {showDeselect && (
        <button
          type="button"
          onClick={() => { onChange(null); triggerRef.current?.focus(); }}
          aria-label={t('Clear {{label}}', { label: label.toLocaleLowerCase() })}
          className="absolute end-[18px] top-[6px] inline-flex h-3 w-3 items-center justify-center text-[#666] hover:text-[#111]"
        >
          <X size={10} strokeWidth={3} aria-hidden />
        </button>
      )}
      {/* `.chosen-drop`. */}
      {open && (
        <span className="absolute start-0 top-full z-[1010] -mt-px block w-full rounded-b-[4px] border border-t-0 border-[#aaa] bg-white shadow-[0_4px_5px_rgba(0,0,0,0.15)]">
          {searchable && (
            <span className="block px-1 py-[3px]">
              <input
                ref={searchRef}
                type="text"
                aria-label={t('Search {{label}}', { label: label.toLocaleLowerCase() })}
                aria-controls={listId}
                aria-activedescendant={activeId}
                aria-autocomplete="list"
                autoComplete="off"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setHighlight(0); }}
                onKeyDown={onListKey}
                onBlur={(e) => {
                  if (!rootRef.current?.contains(e.relatedTarget as Node | null)) close(false);
                }}
                className="my-px block w-full border border-[#aaa] px-[5px] py-1 text-[13px] text-zinc-900"
              />
            </span>
          )}
          <ul
            id={listId}
            role="listbox"
            aria-label={label}
            className="m-0 me-1 mb-1 max-h-60 list-none overflow-y-auto ps-1 text-[#444]"
          >
            {results.length === 0 && (
              <li className="bg-[#f4f4f4] px-1.5 py-[5px] leading-[15px] text-[#777]">
                {t('No results match "{{search}}"', { search })}
              </li>
            )}
            {results.map((o) => {
              const isSelected = o.value === value;
              const isHighlighted = highlighted?.value === o.value;
              return (
                <li
                  key={o.value}
                  id={optionId(o)}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={o.disabled || undefined}
                  data-value={o.value}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => {
                    const i = pickable.findIndex((p) => p.value === o.value);
                    if (i >= 0) setHighlight(i);
                  }}
                  onClick={() => { if (!o.disabled) pick(o.value); }}
                  className={clsx(
                    'min-h-[25px] whitespace-pre px-1.5 py-[5px] leading-[15px]',
                    isHighlighted && 'bg-[#3875d7] bg-[linear-gradient(#3875d7_20%,#2a62bc_90%)] text-white',
                    o.disabled ? 'cursor-default text-[#ccc]' : 'cursor-pointer',
                  )}
                >
                  {o.label}
                </li>
              );
            })}
          </ul>
        </span>
      )}
    </span>
  );
}
