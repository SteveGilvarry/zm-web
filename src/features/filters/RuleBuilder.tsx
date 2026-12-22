import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { Minus, Plus, X } from 'lucide-react';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  FILTER_ATTRS, FILTER_OPS,
  type FilterAttr, type FilterConjunction, type FilterOp, type FilterQuery, type FilterTerm,
} from '@/api/filters';
import { listGroups } from '@/api/groups';
import { listServers } from '@/api/servers';
import { listStates } from '@/api/states';
import { listTags } from '@/api/tags';
import { listZonesForMonitor } from '@/api/zones';
import type { Monitor, ZmStorage } from '@/types';
import {
  attrMeta, OPS_BY_KIND, PREVIEWABLE_ATTRS, SERVER_ONLY_ATTRS,
  splitTagIds, SERVER_CURRENT, SERVER_NONE, TAG_ANY, TAG_NONE,
  type FilterAttrKind,
} from './attrs';
import { exclusivePick } from '@/features/events/tagFilter';
import { bracketCount } from './tree';
import { blankTerm, isBlankTerm, newTerm, normaliseTerms } from './terms';
import { useFilterAttrLabels, useFilterOpLabels, useWeekdayLabels } from './labels';

interface RuleBuilderProps {
  query: FilterQuery;
  monitors: Monitor[];
  storage: ZmStorage[];
  onChange: (q: FilterQuery) => void;
  /**
   * `classic` is legacy's form (Filter::widget, filter.js): a + and - on each
   * row, one flat attribute list, every operator for nearly every attribute,
   * multi-select monitor / storage / server / zone values, and a blank
   * `Id equal to` row when there are no conditions.
   */
  variant?: 'modern' | 'classic';
  /** Draws the row's selects in the skin's own widget; native `<select>` without it. */
  renderSelect?: (props: SelectSlotProps) => ReactNode;
  /**
   * Draws the multi-value cells (Tags, Group) in the skin's own widget.
   * Without it they are native `<select multiple>` boxes.
   */
  renderMultiSelect?: (props: MultiSelectSlotProps) => ReactNode;
}

/** What {@link RuleBuilderProps.renderSelect} is handed. */
export interface SelectSlotProps {
  label: string;
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (next: string) => void;
  /** Bracket and and/or menus, which are only a few characters wide. */
  narrow?: boolean;
}

/** What {@link RuleBuilderProps.renderMultiSelect} is handed. */
export interface MultiSelectSlotProps {
  label: string;
  /** Shown when nothing is picked; legacy's `data-placeholder`. */
  placeholder?: string;
  options: Array<{ value: string; label: string }>;
  value: string[];
  onChange: (next: string[]) => void;
}

/**
 * Legacy's bracket menus (Filter.php:1015-1021): only shown once there are
 * more than two terms, offering 0…n−2 brackets. A count already saved above
 * that stays on offer, so loading a filter never rewrites it.
 */
function bracketChoices(termCount: number, current: number): number[] {
  const max = Math.max(termCount - 2, current, 0);
  return Array.from({ length: max + 1 }, (_, n) => n);
}

/** Kinds legacy edits in a plain text box, so a value typed for one carries over to another. */
const TEXT_KINDS = new Set<FilterAttrKind>(['string', 'number', 'datetime', 'date', 'time']);

/** The value a term starts with when its attribute changes to this kind: what its picker shows first. */
function firstValue(kind: FilterAttrKind, classic: boolean): string {
  if (kind === 'exists') return 'false';
  // Classic's server box is a multi-select, which starts empty.
  if (kind === 'server' && !classic) return SERVER_CURRENT;
  return kind === 'flag' ? '0' : '';
}

/** Legacy's operator menu (filter.js `termOpTypes`): all 14, but for the flags and Tags. */
function classicOps(kind: FilterAttrKind): readonly FilterOp[] {
  return kind === 'exists' || kind === 'flag' || kind === 'tags' ? OPS_BY_KIND[kind] : FILTER_OPS;
}

/**
 * Rule-row builder on ZoneMinder terms:
 *   `[cnj] [(] [attr] [op] [val] [)] [remove]`
 * The attribute menu lists every legacy attribute; the ones the backend
 * preview cannot model sit under their own group so the operator knows
 * "List matches" will be best-effort for them (the daemon still honours them).
 */
export function RuleBuilder({ query, monitors, storage, onChange, variant = 'modern', renderSelect, renderMultiSelect }: RuleBuilderProps) {
  const { t } = useTranslation();
  const attrLabels = useFilterAttrLabels();
  const classic = variant === 'classic';
  const modernOpLabels = useFilterOpLabels();
  // Legacy's own wording has no "(regex)" hint.
  const opLabels = classic
    ? { ...modernOpLabels, '=~': t('matches'), '!~': t('does not match') }
    : modernOpLabels;

  // Legacy's form always has a row. With no conditions that is a blank
  // `Id equal to`, which never joins the query until somebody fills it in
  // (FilterTerm::valid drops it too), so nothing downstream sees it.
  const terms = classic && query.terms.length === 0 ? [blankTerm()] : query.terms;

  const setTerms = (next: FilterTerm[]) => onChange({
    ...query,
    terms: classic && next.length === 1 && isBlankTerm(next[0]) ? [] : normaliseTerms(next),
  });

  const updateTerm = (idx: number, patch: Partial<FilterTerm>) => {
    const next = [...terms];
    next[idx] = { ...next[idx], ...patch };
    setTerms(next);
  };
  const removeTerm = (idx: number) => setTerms(terms.filter((_, i) => i !== idx));
  /** Legacy's +: a copy of the row under it, its text box emptied (filter.js `addTerm`). */
  const cloneTerm = (idx: number) => {
    const source = terms[idx];
    const textBox = TEXT_KINDS.has(attrMeta(source.attr)?.kind ?? 'string');
    setTerms([
      ...terms.slice(0, idx + 1),
      { ...source, val: textBox ? '' : source.val },
      ...terms.slice(idx + 1),
    ]);
  };
  const changeAttr = (idx: number, attr: FilterAttr) => {
    const from = attrMeta(terms[idx].attr)?.kind ?? 'string';
    const kind = attrMeta(attr)?.kind ?? 'string';
    if (attr === 'Archived') {
      // Legacy's Archived term is always "equal to" one of its two states.
      updateTerm(idx, { attr, op: '=', val: '0' });
      return;
    }
    const allowed = classic ? classicOps(kind) : OPS_BY_KIND[kind];
    const { op, val } = terms[idx];
    updateTerm(idx, {
      attr,
      op: allowed.includes(op) ? op : allowed[0],
      val: classic && TEXT_KINDS.has(from) && TEXT_KINDS.has(kind) ? val : firstValue(kind, classic),
    });
  };
  const addTerm = () => setTerms([...query.terms, newTerm(monitors)]);

  const select = 'px-2 py-1 text-xs bg-surface border border-border-subtle rounded text-fg focus:outline-none focus:border-accent transition-colors';
  const showBrackets = terms.length > 2;

  return (
    <div className="space-y-2">
      {terms.length === 0 && (
        <p className="text-xs text-fg-dim">
          {t('No conditions yet — every event will match. Add a condition below to narrow it down.')}
        </p>
      )}

      {terms.map((term, i) => {
        const meta = attrMeta(term.attr);
        const kind: FilterAttrKind = meta?.kind ?? 'string';
        const opChoices = classic ? classicOps(kind) : OPS_BY_KIND[kind];
        const opMenu = opChoices.includes(term.op) ? opChoices : [term.op, ...opChoices];
        const knownAttr = (FILTER_ATTRS as readonly string[]).includes(term.attr);

        return (
          <div key={i} className="flex items-center gap-1.5 flex-wrap" data-testid="filter-term">
            {i === 0 ? (
              <span className="w-12 text-end text-xs text-fg-dim">
                {/* Legacy's first row has an empty conjunction cell (Filter.php:1080). */}
                {classic ? '' : t('where')}
              </span>
            ) : (
              <SelectCell
                label={t('Conjunction')}
                value={term.cnj === 'or' ? 'or' : 'and'}
                onChange={(v) => updateTerm(i, { cnj: v as FilterConjunction })}
                options={[{ value: 'and', label: t('and') }, { value: 'or', label: t('or') }]}
                className="w-14 px-1 py-1 text-xs bg-surface border border-border-subtle rounded text-fg-muted focus:outline-none focus:border-accent transition-colors"
                narrow
                renderSelect={renderSelect}
              />
            )}

            {showBrackets ? (
              <SelectCell
                label={t('Open brackets')}
                value={String(bracketCount(term.obr))}
                onChange={(v) => updateTerm(i, { obr: v })}
                options={bracketChoices(terms.length, bracketCount(term.obr)).map((n) => ({ value: String(n), label: '('.repeat(n) }))}
                className="w-10 px-1 py-1 text-xs font-mono bg-surface border border-border-subtle rounded text-fg-muted focus:outline-none focus:border-accent transition-colors"
                narrow
                renderSelect={renderSelect}
              />
            ) : <span className="w-10" aria-hidden />}

            {classic ? (
              <SelectCell
                label={t('Attribute')}
                value={term.attr}
                onChange={(v) => changeAttr(i, v as FilterAttr)}
                options={[
                  ...(knownAttr ? [] : [{ value: term.attr, label: term.attr }]),
                  ...FILTER_ATTRS.map((a) => ({ value: a, label: attrLabels[a] })),
                ]}
                className={select}
                renderSelect={renderSelect}
              />
            ) : (
              <select
                aria-label={t('Attribute')}
                value={knownAttr ? term.attr : ''}
                onChange={(e) => changeAttr(i, e.target.value as FilterAttr)}
                className={select}
              >
                {!knownAttr && <option value="">{term.attr}</option>}
                <optgroup label={t('Event attributes')}>
                  {PREVIEWABLE_ATTRS.map((a) => (
                    <option key={a} value={a}>{attrLabels[a]}</option>
                  ))}
                </optgroup>
                <optgroup label={t('Server-side evaluation only')}>
                  {SERVER_ONLY_ATTRS.map((a) => (
                    <option key={a} value={a}>{attrLabels[a]}</option>
                  ))}
                </optgroup>
              </select>
            )}

            {/* Archived reads "equal to" with no operator menu (Filter.php:1085). */}
            {term.attr === 'Archived' && term.op === '=' ? (
              <span className="px-2 py-1 text-xs text-fg-muted" data-testid="fixed-operator">{opLabels['=']}</span>
            ) : (
              <SelectCell
                label={t('Operator')}
                value={term.op}
                onChange={(v) => updateTerm(i, { op: v as FilterOp })}
                // Legacy's operator menu names them in words (Filter::opTypes).
                options={opMenu.map((op) => ({ value: op, label: opLabels[op] ?? op, title: op }))}
                className={select}
                renderSelect={renderSelect}
              />
            )}

            <ValueInput
              term={term}
              kind={kind}
              monitors={monitors}
              storage={storage}
              onChange={(val) => updateTerm(i, { val })}
              classic={classic}
              renderSelect={renderSelect}
              renderMultiSelect={renderMultiSelect}
            />

            {showBrackets ? (
              <SelectCell
                label={t('Close brackets')}
                value={String(bracketCount(term.cbr))}
                onChange={(v) => updateTerm(i, { cbr: v })}
                options={bracketChoices(terms.length, bracketCount(term.cbr)).map((n) => ({ value: String(n), label: ')'.repeat(n) }))}
                className="w-10 px-1 py-1 text-xs font-mono bg-surface border border-border-subtle rounded text-fg-muted focus:outline-none focus:border-accent transition-colors"
                narrow
                renderSelect={renderSelect}
              />
            ) : <span className="w-10" aria-hidden />}

            {classic && (
              <button
                type="button"
                onClick={() => cloneTerm(i)}
                aria-label={t('Add condition')}
                className="rounded border border-border bg-surface p-1 text-fg hover:bg-surface-2"
              >
                <Plus size={12} />
              </button>
            )}
            <button
              type="button"
              onClick={() => removeTerm(i)}
              aria-label={t('Remove condition')}
              disabled={classic && terms.length === 1}
              className={classic
                ? 'rounded border border-border bg-surface p-1 text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50'
                : 'p-1 rounded text-fg-dim hover:text-danger hover:bg-danger/10 transition-colors'}
            >
              {classic ? <Minus size={12} /> : <X size={12} />}
            </button>
          </div>
        );
      })}

      {!classic && (
        <button
          type="button"
          onClick={addTerm}
          className={clsx(
            'flex items-center gap-1 px-2 py-1 text-xs rounded border border-dashed',
            'border-border-subtle text-fg-dim',
            'hover:border-border hover:text-fg transition-colors',
          )}
        >
          <Plus size={11} />
          {t('Add condition')}
        </button>
      )}
    </div>
  );
}

/** A row's select: the skin's widget when it gave one, else a native `<select>`. */
function SelectCell({
  label, options, value, onChange, className, narrow, renderSelect,
}: Omit<SelectSlotProps, 'options'> & {
  options: Array<{ value: string; label: string; title?: string }>;
  className: string;
  renderSelect?: RuleBuilderProps['renderSelect'];
}) {
  if (renderSelect) return renderSelect({ label, options, value, onChange, narrow });
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      {options.map((o) => <option key={o.value} value={o.value} title={o.title}>{o.label}</option>)}
    </select>
  );
}

function ValueInput({
  term, kind, monitors, storage, onChange, classic, renderSelect, renderMultiSelect,
}: {
  term: FilterTerm;
  kind: FilterAttrKind;
  monitors: Monitor[];
  storage: ZmStorage[];
  onChange: (v: string) => void;
  classic: boolean;
  renderSelect?: RuleBuilderProps['renderSelect'];
  renderMultiSelect?: RuleBuilderProps['renderMultiSelect'];
}) {
  const { t } = useTranslation();
  const weekdays = useWeekdayLabels();
  const cls = 'flex-1 min-w-[8rem] px-2 py-1 text-xs bg-surface border border-border-subtle rounded text-fg placeholder:text-fg-faint focus:outline-none focus:border-accent transition-colors';
  const value = term.val == null ? '' : String(term.val);
  const label = t('Value');
  const pick = (options: Array<{ value: string; label: string }>, shown = value) => (
    <SelectCell label={label} options={options} value={shown} onChange={onChange} className={cls} renderSelect={renderSelect} />
  );

  // These two only ever take IS / IS NOT, so their own False / True menus have
  // to win over the generic NULL / 0 / 1 one below.
  if (kind === 'exists') {
    return pick([{ value: 'false', label: t('False') }, { value: 'true', label: t('True') }], value || 'false');
  }
  if (kind === 'flag') {
    return pick([{ value: '0', label: t('False') }, { value: '1', label: t('True') }], value === '1' ? '1' : '0');
  }
  const cell = { value, label, cls, onChange, renderSelect, renderMultiSelect };
  if (kind === 'tags') return <TagsValue {...cell} />;
  if (kind === 'group') return <GroupValue {...cell} />;
  if (kind === 'zone') return <ZoneValue {...cell} classic={classic} monitors={monitors} />;
  if (kind === 'state') return <StateValue {...cell} />;
  if (kind === 'server') return <ServerValue {...cell} classic={classic} />;

  // Legacy keeps the attribute's own widget whatever the operator, and its
  // free-text boxes take lists, NULL and `-7 days` alike.
  if (classic) {
    const picks = (options: Array<{ value: string; label: string }>) =>
      <MultiCell {...cell} options={options} value={splitTagIds(value)} onChange={(next) => onChange(next.join(','))} />;
    const byName = [...monitors].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    if (term.attr === 'Monitor') return picks(byName.map((m) => ({ value: String(m.id), label: m.name })));
    if (kind === 'monitorName') return picks(byName.map((m) => ({ value: m.name, label: m.name })));
    if (kind === 'storage') {
      return picks([{ value: '0', label: t('Zero') }, ...storage.map((s) => ({ value: String(s.id), label: s.name }))]);
    }
    if (kind === 'weekday') return pick(weekdays.map((d, i) => ({ value: String(i), label: d })));
    if (kind !== 'bool') {
      return (
        <input
          type={term.attr === 'DiskPercent' ? 'number' : 'text'}
          min={term.attr === 'DiskPercent' ? 0 : undefined}
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={kind === 'datetime' ? t('YYYY-MM-DD HH:MM:SS or -1 day') : undefined}
          className={cls}
        />
      );
    }
  }

  if (!(classic && term.attr === 'Archived') && (term.op === 'IS' || term.op === 'IS NOT')) {
    return (
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
        <option value="NULL">{t('NULL (unspecified)')}</option>
        <option value="0">{t('Zero')}</option>
        <option value="1">{t('Default / set')}</option>
      </select>
    );
  }
  if (term.op === '=[]' || term.op === '![]') {
    return (
      <input
        type="text"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('comma,separated,list')}
        className={cls}
      />
    );
  }
  if (kind === 'monitor' || kind === 'monitorName') {
    return (
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
        <option value="">{t('— select —')}</option>
        {monitors.map((m) => (
          <option key={m.id} value={kind === 'monitor' ? String(m.id) : m.name}>{m.name}</option>
        ))}
      </select>
    );
  }
  if (kind === 'storage') {
    return (
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
        <option value="">{t('NULL (unspecified)')}</option>
        <option value="0">{t('Zero')}</option>
        {storage.map((s) => (
          <option key={s.id} value={String(s.id)}>{s.name}</option>
        ))}
      </select>
    );
  }
  if (kind === 'bool') {
    // Legacy's `$archiveTypes` (ArchUnarchived / ArchArchived), nothing else.
    return pick(
      [{ value: '0', label: t('Unarchived Only') }, { value: '1', label: t('Archived Only') }],
      value === '1' ? '1' : '0',
    );
  }
  if (kind === 'weekday') {
    return (
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
        <option value="">{t('— select —')}</option>
        {weekdays.map((d, i) => (
          <option key={d} value={String(i)}>{d}</option>
        ))}
      </select>
    );
  }
  if (kind === 'datetime') {
    return (
      <input
        type="text"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('YYYY-MM-DD HH:MM:SS or -1 day')}
        className={clsx(cls, 'font-mono')}
      />
    );
  }
  if (kind === 'date') {
    return (
      <input type="date" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls} />
    );
  }
  if (kind === 'time') {
    return (
      <input type="time" step={1} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls} />
    );
  }
  if (kind === 'number') {
    return (
      <input
        type="number"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className={cls}
      />
    );
  }
  return (
    <input
      type="text"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={t('value')}
      className={cls}
    />
  );
}


/* -------------------------------------------------------------------------- */
/*  Lookup-backed value cells                                                  */
/*                                                                            */
/*  Each one mounts only while a term of that kind is on screen, so a filter   */
/*  with no tag/zone/server term never fetches those lists.                    */
/* -------------------------------------------------------------------------- */

interface ValueCellProps {
  value: string;
  label: string;
  cls: string;
  onChange: (v: string) => void;
}

type MultiCellProps = ValueCellProps & {
  renderSelect?: RuleBuilderProps['renderSelect'];
  renderMultiSelect?: RuleBuilderProps['renderMultiSelect'];
};

/** A multi-value cell: the skin's widget when it gave one, else `<select multiple>`. */
function MultiCell({ label, cls, placeholder, options, value, onChange, renderMultiSelect }: MultiSelectSlotProps & {
  cls: string;
  renderMultiSelect?: RuleBuilderProps['renderMultiSelect'];
}) {
  if (renderMultiSelect) return renderMultiSelect({ label, placeholder, options, value, onChange });
  return (
    <select
      multiple
      aria-label={label}
      title={placeholder}
      value={value}
      onChange={(e) => onChange(Array.from(e.target.selectedOptions, (o) => o.value))}
      className={clsx(cls, 'h-20')}
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

const LOOKUP_PAGE = { page_size: 500 } as const;

function TagsValue({ value, label, cls, onChange, renderMultiSelect }: MultiCellProps) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ['filters', 'lookup', 'tags'],
    queryFn: () => listTags(LOOKUP_PAGE),
    staleTime: 60_000,
  });
  const tags = [...(data?.items ?? [])].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  // Read with `decode_multi` tolerance (bare id, comma list, JSON array).
  const selected = splitTagIds(value);

  // Written as the comma list both executors split (FilterTerm.php:135,
  // Filter.pm:330); one tag is a bare id, which legacy's editor reads back
  // with `json_decode` (Filter.php:1092). No Tag / Any Tag only work as the
  // whole value (FilterTerm.php:468), so a sentinel is kept on its own.
  const pickTags = (next: string[]) => onChange(exclusivePick(selected, next, [TAG_NONE, TAG_ANY]).join(','));
  return (
    <MultiCell
      label={label}
      cls={cls}
      placeholder={t('All Tags')}
      options={[
        { value: TAG_NONE, label: t('No Tag') },
        { value: TAG_ANY, label: t('Any Tag') },
        ...tags.map((tag) => ({ value: String(tag.id), label: tag.name })),
      ]}
      value={selected}
      onChange={pickTags}
      renderMultiSelect={renderMultiSelect}
    />
  );
}

function GroupValue({ value, label, cls, onChange, renderMultiSelect }: MultiCellProps) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ['filters', 'lookup', 'groups'],
    queryFn: () => listGroups(LOOKUP_PAGE),
    staleTime: 60_000,
  });
  // Legacy's Group value is a multi-select read with `decode_multi`
  // (Filter.php:1307) and split on commas by both executors, so several
  // groups travel as a comma list; empty means "All Groups".
  return (
    <MultiCell
      label={label}
      cls={cls}
      placeholder={t('All Groups')}
      options={(data?.items ?? []).map((g) => ({ value: String(g.id), label: g.name }))}
      value={splitTagIds(value)}
      onChange={(next) => onChange(next.join(','))}
      renderMultiSelect={renderMultiSelect}
    />
  );
}

function StateValue({ value, label, cls, onChange, renderSelect }: MultiCellProps) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ['filters', 'lookup', 'states'],
    queryFn: () => listStates(LOOKUP_PAGE),
    staleTime: 60_000,
  });
  return (
    <SelectCell
      label={label}
      value={value}
      onChange={onChange}
      options={[
        { value: '', label: t('— select —') },
        ...(data?.items ?? []).map((s) => ({ value: String(s.id), label: s.name })),
      ]}
      className={cls}
      renderSelect={renderSelect}
    />
  );
}

function ServerValue({ value, label, cls, onChange, classic, renderMultiSelect }: MultiCellProps & { classic: boolean }) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ['filters', 'lookup', 'servers'],
    queryFn: () => listServers(LOOKUP_PAGE),
    staleTime: 60_000,
  });
  if (classic) {
    return (
      <MultiCell
        label={label}
        cls={cls}
        options={[
          { value: SERVER_CURRENT, label: t('Current Server') },
          { value: SERVER_NONE, label: t('No Server') },
          ...(data?.items ?? []).map((s) => ({ value: String(s.id), label: s.name })),
        ]}
        value={splitTagIds(value)}
        onChange={(next) => onChange(next.join(','))}
        renderMultiSelect={renderMultiSelect}
      />
    );
  }
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
      <option value={SERVER_CURRENT}>{t('Current Server')}</option>
      <option value={SERVER_NONE}>{t('No Server')}</option>
      {(data?.items ?? []).map((s) => (
        <option key={s.id} value={String(s.id)}>{s.name}</option>
      ))}
    </select>
  );
}

/**
 * Zones have no list-them-all endpoint, so the picker fans out over the
 * monitors — one `/monitors/{id}/zones` request each — and labels every
 * option `"<monitor>: <zone>"` the way `filter.php` does.
 */
function ZoneValue({ value, label, cls, monitors, onChange, classic, renderMultiSelect }: MultiCellProps & { monitors: Monitor[]; classic: boolean }) {
  const { t } = useTranslation();
  const byName = [...monitors].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const results = useQueries({
    queries: byName.map((m) => ({
      queryKey: ['filters', 'lookup', 'zones', m.id],
      queryFn: () => listZonesForMonitor(m.id, LOOKUP_PAGE),
      staleTime: 60_000,
    })),
  });

  const options = byName.flatMap((m, i) => [...(results[i]?.data?.items ?? [])]
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
    .map((z) => ({ value: String(z.id), label: `${m.name}: ${z.name}` })));
  if (classic) {
    return (
      <MultiCell label={label} cls={cls} options={options} value={splitTagIds(value)} onChange={(next) => onChange(next.join(','))} renderMultiSelect={renderMultiSelect} />
    );
  }

  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
      <option value="">{t('— select —')}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
