import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays } from 'lucide-react';
import { classicInputClass } from './Select';

const TEXT = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Legacy's jQuery datetimepicker field: a text box holding
 * `yyyy-MM-dd HH:mm:ss`, with a calendar behind it. What was typed is taken
 * on Enter or when the box loses focus (legacy's `onClose`); text that is not
 * a date goes back to the last good value.
 */
export function ClassicDateTimeField({ label, value, onChange }: {
  label: string;
  /** Local wall clock, `YYYY-MM-DDTHH:mm:ss`. */
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const m = TEXT.exec(draft.trim());
    if (!m) return;
    const next = `${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:${m[4] ?? '00'}`;
    if (next !== value && !Number.isNaN(Date.parse(next))) onChange(next);
  };

  return (
    <span className="relative inline-flex items-center">
      <input
        type="text"
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        value={draft ?? value.replace('T', ' ')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        className={`${classicInputClass} w-44 pe-7`}
      />
      <button
        type="button"
        aria-label={t('Open the calendar for {{field}}', { field: label })}
        onClick={() => { try { picker.current?.showPicker(); } catch { picker.current?.focus(); } }}
        className="absolute end-1 p-0.5 text-zinc-700 hover:text-zinc-950"
      >
        <CalendarDays size={14} aria-hidden />
      </button>
      {/* Only the browser's calendar popup is wanted from this one. */}
      <input
        ref={picker}
        type="datetime-local"
        step={1}
        tabIndex={-1}
        aria-hidden
        value={value}
        onChange={(e) => { if (e.target.value) onChange(e.target.value.length === 16 ? `${e.target.value}:00` : e.target.value); }}
        className="absolute bottom-0 start-0 h-px w-px opacity-0 pointer-events-none"
      />
    </span>
  );
}
