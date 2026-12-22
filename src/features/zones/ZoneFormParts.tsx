import { useState, type InputHTMLAttributes } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { insertMidpoint } from '@/api/zones';
import { pointStep, type ZoneAreaField, type ZoneEditorState } from './useZoneEditor';
import { areaToPercent, areaToPixels } from './zoneFormat';
import { clampFilterSize } from './zoneValidation';

/**
 * A number box whose shown text is derived from state, but which keeps what
 * the operator typed while it has focus — so typing "0.55" into a box that
 * rounds through pixels does not jump under the cursor.
 */
export function BufferedNumberInput({
  value, onValue, ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  /** Return a string to show that instead, e.g. a value over the maximum. */
  onValue: (raw: string) => string | void;
}) {
  const [buffer, setBuffer] = useState<string | null>(null);
  return (
    <input
      type="number"
      inputMode="decimal"
      {...rest}
      value={buffer ?? value}
      onFocus={(e) => { setBuffer(value); rest.onFocus?.(e); }}
      onBlur={(e) => { setBuffer(null); rest.onBlur?.(e); }}
      onChange={(e) => {
        setBuffer(onValue(e.target.value) ?? e.target.value);
      }}
    />
  );
}

/**
 * Legacy's mirrored pair for one area threshold (`zone.php:311`): the share
 * of the zone in percent, then the same figure in pixels. Either box drives
 * the other; the zone's own unit decides which figure is saved.
 */
export function AreaPair({ editor, field, label, inputClassName, suffixClassName, changed }: {
  editor: ZoneEditorState;
  field: ZoneAreaField;
  /** Accessible name of the pair, e.g. "Min/Max Alarmed Area (min)". */
  label: string;
  inputClassName?: string;
  suffixClassName?: string;
  changed?: boolean;
}) {
  const { t } = useTranslation();
  const { draft, enabled, zonePx } = editor;
  if (!draft || !enabled) return null;
  const disabled = !enabled[field];
  const stored = draft.nums[field];
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      <BufferedNumberInput
        aria-label={t('{{label}} (%)', { label })}
        value={areaToPercent(draft.unit, stored, zonePx)}
        onValue={(raw) => editor.setAreaPercent(field, raw)}
        min={0}
        max={100}
        step="any"
        disabled={disabled}
        className={clsx(inputClassName, changed && 'ring-1 ring-ok')}
      />
      <span className={suffixClassName}>%</span>
      <BufferedNumberInput
        inputMode="numeric"
        aria-label={t('{{label}} (px)', { label })}
        value={areaToPixels(draft.unit, stored, zonePx)}
        onValue={(raw) => {
          editor.setAreaPixels(field, raw);
          if (zonePx > 0 && Number(raw) > zonePx) return String(zonePx);
        }}
        min={0}
        max={zonePx > 0 ? zonePx : undefined}
        step={1}
        disabled={disabled}
        className={clsx(inputClassName, changed && 'ring-1 ring-ok')}
      />
      <span className={suffixClassName}>{t('px')}</span>
    </span>
  );
}

/** The filter box: legacy's `limitFilter` (odd, 3–15), applied on leaving it. */
export function FilterSizeInput({ editor, field, label, className, changed }: {
  editor: ZoneEditorState;
  field: 'filter_x' | 'filter_y';
  label: string;
  className?: string;
  changed?: boolean;
}) {
  const { draft, enabled } = editor;
  if (!draft || !enabled) return null;
  return (
    <input
      type="number"
      inputMode="numeric"
      min={3}
      max={15}
      step={2}
      aria-label={label}
      value={draft.nums[field]}
      disabled={!enabled[field]}
      onChange={(e) => editor.setNum(field, e.target.value)}
      onBlur={(e) => {
        const next = clampFilterSize(e.target.value);
        if (next !== e.target.value) editor.setNum(field, next);
      }}
      className={clsx(className, changed && 'ring-1 ring-ok')}
    />
  );
}

/**
 * Legacy's point table (`zone.php:373-405`, built by `drawZonePoints`): one
 * row per vertex with X and Y as numbers, `+` inserting the midpoint between
 * this vertex and the next (wrapping at the end) and `−` deleting it, shown
 * only while more than three remain. Legacy deals the rows across two tables
 * (`i % 2`) and works in percent of the frame; pass `columns={2}` and
 * `unit="percent"` for that. Showing a rounded percentage never moves a
 * point: only the box that was typed in is written back.
 */
export function PointTable({ editor, columns = 1, unit = 'px', inputClassName, className }: {
  editor: ZoneEditorState;
  columns?: 1 | 2;
  unit?: 'px' | 'percent';
  inputClassName?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const { draft, frame, selectedPoint, setPoints } = editor;
  if (!draft) return null;
  const { points } = draft;
  const size = { x: frame.width, y: frame.height };
  const max = unit === 'percent' ? { x: 100, y: 100 } : size;
  const shown = (v: number, axis: 'x' | 'y') =>
    (unit === 'percent' ? ((v / size[axis]) * 100).toFixed(2) : String(Math.round(v * 100) / 100));

  const setCoord = (i: number, axis: 'x' | 'y', raw: string): string | void => {
    const n = Number(raw);
    // An emptied box is on its way to a new number, not a 0.
    if (raw.trim() === '' || !Number.isFinite(n)) return;
    const v = Math.min(Math.max(n, 0), max[axis]);
    const next = points.slice();
    next[i] = { ...next[i], [axis]: unit === 'percent' ? (v / 100) * size[axis] : v };
    setPoints(next, pointStep(i, axis));
    if (v !== n) return String(v);
  };

  const indices = points.map((_, i) => i);
  const groups = columns === 2 ? [indices.filter((i) => i % 2 === 0), indices.filter((i) => i % 2 === 1)] : [indices];

  return (
    <div className={clsx('flex gap-4 items-start', className)}>
      {groups.map((group, g) => (
        <table key={g} className="flex-1 text-xs tabular-nums" aria-label={t('Points')}>
          <thead>
            <tr className="text-fg-dim">
              <th scope="col" className="text-start font-normal w-8">{t('Point')}</th>
              <th scope="col" className="text-start font-normal">{t('X')}</th>
              <th scope="col" className="text-start font-normal">{t('Y')}</th>
              <th scope="col" className="text-end font-normal w-12">{t('Action')}</th>
            </tr>
          </thead>
          <tbody>
            {group.map((i) => (
              <tr key={i} data-selected={selectedPoint === i || undefined} className={clsx(selectedPoint === i && 'bg-accent/10')}>
                <td className="text-fg-dim">{i + 1}</td>
                {(['x', 'y'] as const).map((axis) => (
                  <td key={axis} className="pe-1">
                    <BufferedNumberInput
                      step="any"
                      min={0}
                      max={max[axis]}
                      value={shown(points[i][axis], axis)}
                      aria-label={axis === 'x' ? t('Point {{n}} X', { n: i + 1 }) : t('Point {{n}} Y', { n: i + 1 })}
                      onValue={(raw) => setCoord(i, axis, raw)}
                      className={clsx('w-full', inputClassName)}
                    />
                  </td>
                ))}
                <td className="text-end whitespace-nowrap">
                  <button
                    type="button"
                    aria-label={t('Add a point after point {{n}}', { n: i + 1 })}
                    onClick={() => setPoints(insertMidpoint(points, i))}
                    className="px-1.5 rounded hover:bg-black/10"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    aria-label={t('Remove point {{n}}', { n: i + 1 })}
                    disabled={points.length <= 3}
                    onClick={() => setPoints(points.filter((_, j) => j !== i))}
                    className="px-1.5 rounded hover:bg-black/10 disabled:opacity-40"
                  >
                    −
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}
