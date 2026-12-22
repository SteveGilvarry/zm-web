import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ClassicButton } from './events/primitives';
import { classicInput, classicLink } from './events/styles';

interface Parts { y: number; mo: number; d: number; h: number; mi: number; s: number }

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (p: Pick<Parts, 'y' | 'mo' | 'd'>) => `${p.y}-${pad(p.mo)}-${pad(p.d)}`;

/** `2026-05-29 06:26:40`, the picker's `yy-mm-dd HH:mm:ss`. */
const toText = (p: Parts) => `${dayKey(p)} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;

/** The `datetime-local` form the URL already carries; seconds only when set. */
const toValue = (p: Parts) => `${dayKey(p)}T${pad(p.h)}:${pad(p.mi)}${p.s ? `:${pad(p.s)}` : ''}`;

/** Reads both forms, and a date alone as its midnight. Null when it is not a real date. */
function parse(text: string): Parts | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((v) => Number(v ?? 0));
  const real = new Date(y, mo - 1, d);
  if (real.getMonth() !== mo - 1 || real.getDate() !== d || h > 23 || mi > 59 || s > 59) return null;
  return { y, mo, d, h, mi, s };
}

const fromDate = (v: Date): Parts => ({
  y: v.getFullYear(), mo: v.getMonth() + 1, d: v.getDate(),
  h: v.getHours(), mi: v.getMinutes(), s: v.getSeconds(),
});

/**
 * The jQuery UI datetimepicker legacy puts on its date fields
 * (`logpanel.js:540`): a text field that takes typing, with a calendar and
 * hour, minute and second sliders below it. Days after today are off, and
 * the value applies when the picker closes.
 *
 * Focus opens it, as in legacy. Arrow down moves into the calendar, Escape,
 * Enter, Tab and Done close it. `value` and `onChange` use the
 * `YYYY-MM-DDTHH:mm` form of `<input type="datetime-local">`.
 */
export function ClassicDateTimePicker({ id, label, value, onChange }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const textFor = (v: string) => {
    const p = parse(v);
    return p ? toText(p) : v;
  };
  const [text, setText] = useState(() => textFor(value));
  const [syncedValue, setSyncedValue] = useState(value);
  if (syncedValue !== value) {
    setSyncedValue(value);
    setText(textFor(value));
  }
  const [open, setOpen] = useState(false);
  /** The day the calendar shows and its arrow keys move from. */
  const [cursor, setCursor] = useState(() => fromDate(new Date()));
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusDay = useRef(false);
  const keepClosed = useRef(false);

  const now = new Date();
  const today = fromDate(now);
  const current = parse(text);
  const invalid = text.trim() !== '' && !current;

  useEffect(() => {
    if (!open || !focusDay.current) return;
    focusDay.current = false;
    wrapRef.current?.querySelector<HTMLElement>('[data-cursor="true"]')?.focus();
  }, [open, cursor]);

  const show = () => {
    if (open) return;
    setCursor(current ?? today);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    if (invalid) return;
    const next = current ? toValue(current) : '';
    const before = parse(value);
    if (next !== (before ? toValue(before) : value)) onChange(next);
  };
  const closeToInput = () => {
    close();
    keepClosed.current = true;
    inputRef.current?.focus();
    keepClosed.current = false;
  };

  const set = (patch: Partial<Parts>) => {
    const next = { ...(current ?? { ...cursor, h: 0, mi: 0, s: 0 }), ...patch };
    setText(toText(next));
  };
  const moveTo = (date: Date) => {
    setCursor(fromDate(date > now ? now : date));
  };
  const shiftMonth = (by: number) => {
    const last = new Date(cursor.y, cursor.mo - 1 + by + 1, 0).getDate();
    moveTo(new Date(cursor.y, cursor.mo - 1 + by, Math.min(cursor.d, last)));
  };

  const onInputKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusDay.current = true;
      if (open) setCursor({ ...cursor });
      else show();
    } else if (e.key === 'Enter' || e.key === 'Tab') close();
    else if (e.key === 'Escape' && open) { e.stopPropagation(); close(); }
  };
  const onDayKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step === undefined && e.key !== 'PageUp' && e.key !== 'PageDown') return;
    e.preventDefault();
    focusDay.current = true;
    if (step === undefined) shiftMonth(e.key === 'PageUp' ? -1 : 1);
    else {
      const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
      const rtl = i18n.dir?.() === 'rtl';
      moveTo(new Date(cursor.y, cursor.mo - 1, cursor.d + (sideways && rtl ? -step : step)));
    }
  };
  const onBlur = (e: FocusEvent) => {
    if (open && !wrapRef.current?.contains(e.relatedTarget as Node | null)) close();
  };

  const locale = i18n.resolvedLanguage ?? i18n.language;
  // 4 January 2026 is a Sunday, where jQuery UI starts its week.
  const weekday = (i: number, style: 'short' | 'long') =>
    new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2026, 0, 4 + i));
  const lead = new Date(cursor.y, cursor.mo - 1, 1).getDay();
  const days = new Date(cursor.y, cursor.mo, 0).getDate();
  const cells = [...Array<number>(lead).fill(0), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(0);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
    .format(new Date(cursor.y, cursor.mo - 1, 1));
  const dayName = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
  const atCurrentMonth = cursor.y === today.y && cursor.mo === today.mo;
  const time = current ?? { h: 0, mi: 0, s: 0 };
  const sliders = [
    { key: 'h', label: t('Hour'), max: 23 },
    { key: 'mi', label: t('Minute'), max: 59 },
    { key: 's', label: t('Second'), max: 59 },
  ] as const;

  return (
    <div ref={wrapRef} className="relative" onBlur={onBlur}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-picker` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        dir="ltr"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const typed = parse(e.target.value);
          if (typed) moveTo(new Date(typed.y, typed.mo - 1, typed.d));
        }}
        onFocus={() => { if (!keepClosed.current) show(); }}
        onClick={show}
        onKeyDown={onInputKey}
        className={clsx(classicInput, 'w-40', invalid && 'border-[#dc3545]')}
      />
      {open && (
        <div
          id={`${id}-picker`}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeToInput(); } }}
          className="absolute start-0 top-full mt-1 z-20 w-64 p-2 bg-white border border-[#ced4da] shadow text-sm text-zinc-800"
        >
          <div className="flex items-center justify-between pb-1">
            <button type="button" className={classicLink} onClick={() => shiftMonth(-1)}>{t('Prev')}</button>
            <span aria-live="polite" className="font-bold">{monthName}</span>
            <button
              type="button"
              className={clsx(classicLink, 'disabled:text-zinc-500 disabled:no-underline')}
              disabled={atCurrentMonth}
              onClick={() => shiftMonth(1)}
            >
              {t('Next')}
            </button>
          </div>
          <table className="w-full text-center" aria-label={monthName}>
            <thead>
              <tr>
                {Array.from({ length: 7 }, (_, i) => (
                  <th key={i} scope="col" abbr={weekday(i, 'long')} className="font-bold">{weekday(i, 'short')}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, w) => (
                <tr key={w}>
                  {week.map((d, i) => {
                    if (!d) return <td key={i} />;
                    const day = { y: cursor.y, mo: cursor.mo, d };
                    const chosen = current !== null && dayKey(current) === dayKey(day);
                    const isToday = dayKey(today) === dayKey(day);
                    return (
                      <td key={i} className="p-px">
                        <button
                          type="button"
                          aria-label={dayName.format(new Date(day.y, day.mo - 1, d))}
                          aria-pressed={chosen}
                          aria-current={isToday ? 'date' : undefined}
                          data-cursor={d === cursor.d}
                          tabIndex={d === cursor.d ? 0 : -1}
                          disabled={dayKey(day) > dayKey(today)}
                          onKeyDown={onDayKey}
                          onClick={() => { setCursor({ ...cursor, d }); set(day); }}
                          className={clsx(
                            'w-full border border-[#ced4da] disabled:text-zinc-400 disabled:bg-zinc-50',
                            chosen ? 'bg-[#337ab7] text-white' : 'enabled:hover:bg-zinc-100',
                            isToday && !chosen && 'bg-[#fff3cd]',
                          )}
                        >
                          {d}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 pt-2">
            <dt>{t('Time')}</dt>
            <dd dir="ltr" className="tabular-nums">{`${pad(time.h)}:${pad(time.mi)}:${pad(time.s)}`}</dd>
            {sliders.map((f) => (
              <div key={f.key} className="contents">
                <dt><label htmlFor={`${id}-${f.key}`}>{f.label}</label></dt>
                <dd>
                  <input
                    id={`${id}-${f.key}`}
                    type="range"
                    min={0}
                    max={f.max}
                    value={time[f.key]}
                    onChange={(e) => set({ [f.key]: Number(e.target.value) })}
                    className="w-full"
                  />
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex justify-between pt-2">
            <ClassicButton
              onClick={() => {
                const at = fromDate(new Date());
                setCursor(at);
                setText(toText(at));
              }}
            >
              {t('Now')}
            </ClassicButton>
            <ClassicButton onClick={closeToInput}>{t('Done')}</ClassicButton>
          </div>
        </div>
      )}
    </div>
  );
}
