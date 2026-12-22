import { useTranslation } from 'react-i18next';
import { CRON_FREQUENCIES, cronFromPickers, cronToParts, frequencyLabel, partsTime } from '@/features/cron/schedule';
import type { ActionRow } from './actionsDraft';

/**
 * The When-is-"At a time" half of an action row, for both skins: legacy's
 * "Every <frequency> at <time>". A stored spec the pickers cannot draw (set
 * by hand in the database, or hourly) is shown read-only and kept as it is.
 * `name` labels each control with its row; `inputClass` is the skin's recipe.
 */
export function ActionSchedule({ row, name, inputClass, onChange }: {
  row: ActionRow;
  name: (what: string) => string;
  inputClass: string;
  onChange: (patch: Partial<ActionRow>) => void;
}) {
  const { t } = useTranslation();
  if (row.trigger_on !== 'Schedule') return null;
  const parts = cronToParts(row.schedule);
  if (!parts) {
    return (
      <input type="text" readOnly size={14} value={row.schedule} aria-label={name(t('Schedule'))} className={inputClass}
        title={t('This schedule was set outside the editor and is shown as it stands. Clear the row and add it again to use the pickers.')} />
    );
  }
  // A half-typed time describes no schedule, so the row keeps its last whole one.
  const set = (frequency: string, time: string) => {
    const schedule = cronFromPickers(frequency, time);
    if (schedule) onChange({ schedule });
  };
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      {t('Every')}
      <select className={inputClass} value={parts.frequency} aria-label={name(t('Schedule day'))}
        onChange={(e) => set(e.target.value, partsTime(parts))}>
        {CRON_FREQUENCIES.map((f) => <option key={f} value={f}>{frequencyLabel(t, f)}</option>)}
      </select>
      {t('at')}
      <input type="time" className={inputClass} value={partsTime(parts)} aria-label={name(t('Schedule time'))}
        onChange={(e) => set(parts.frequency, e.target.value)} />
    </span>
  );
}
