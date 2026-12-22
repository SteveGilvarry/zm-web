/**
 * Lookup widgets for the monitor editor's relationship fields: values that
 * are foreign keys into other tables (manufacturer, model, storage area,
 * server, PTZ control, PTZ return preset, linked monitors, group membership). Each one
 * owns its own query; the editor only sees a `FieldValue` in and out so
 * the diff / PATCH logic stays generic.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Loader2, Plus } from 'lucide-react';
import { getStorageList } from '@/api/storage';
import { listServers } from '@/api/servers';
import { listControls } from '@/api/controls';
import { listControlPresets } from '@/api/controlPresets';
import { getMonitors } from '@/api/monitors';
import { listGroups } from '@/api/groups';
import { getUsers } from '@/api/users';
import { useToast } from '@/components/common/toastStore';
import { buttonClasses } from '@/components/common/styles';
import type { FieldValue } from './fields';
import { useManufacturerLookup, useModelLookup } from './relationLookups';
import { isPlainIdList, parseIdList, serializeIdList } from './editorState';

interface LookupProps {
  /** The field's label: the select's accessible name. */
  label?: string;
  value: FieldValue;
  onChange: (v: FieldValue) => void;
  className: string;
}

const NEW_SENTINEL = '__new__';

/** Legacy orders its selects by `lower(Name)`. */
const byName = (a: { name: string }, b: { name: string }) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());

/* ------------------------------------------------------------------------ */
/*  Generic creatable select                                                */
/* ------------------------------------------------------------------------ */

interface CreatableSelectProps extends LookupProps {
  options: Array<{ id: number; label: string }>;
  isLoading: boolean;
  isError: boolean;
  /** Label for the `null` choice. */
  noneLabel: string;
  /** Shown when the list fails to load; the select stays usable. */
  errorLabel: string;
  /** Resolves to the new row's id. Omit to hide the "enter new" row. */
  onCreate?: (name: string) => Promise<number>;
  createPlaceholder?: string;
}

/**
 * The legacy "select or enter new" control: a select whose last option
 * swaps in a text box + Add button; the created row becomes the value.
 */
export function CreatableSelect({
  label, value, onChange, className, options, isLoading, isError, noneLabel, errorLabel, onCreate, createPlaceholder,
}: CreatableSelectProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const [entering, setEntering] = useState(false);
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: (n: string) => onCreate!(n),
    onSuccess: (id) => {
      onChange(id);
      setEntering(false);
      setName('');
    },
    onError: toast.apiError,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (name.trim()) create.mutate(name.trim());
  };

  return (
    <div>
      <select
        aria-label={label}
        value={entering ? NEW_SENTINEL : value == null ? '' : String(value)}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === NEW_SENTINEL) { setEntering(true); return; }
          setEntering(false);
          onChange(raw === '' ? null : Number(raw));
        }}
        disabled={isLoading}
        className={clsx(className, 'cursor-pointer')}
      >
        <option value="">{noneLabel}</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        {onCreate && <option value={NEW_SENTINEL}>{t('Enter new…')}</option>}
      </select>
      {entering && (
        <form onSubmit={submit} className="flex items-center gap-2 mt-2">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={createPlaceholder}
            aria-label={t('New entry name')}
            className={clsx(className, 'flex-1')}
          />
          <button
            type="submit"
            disabled={!name.trim() || create.isPending}
            className={buttonClasses('primary', 'sm')}
          >
            {create.isPending ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
            {t('Add')}
          </button>
          <button
            type="button"
            onClick={() => { setEntering(false); setName(''); }}
            className={buttonClasses('ghost', 'sm')}
          >
            {t('Cancel')}
          </button>
        </form>
      )}
      {isError && <p className="text-xs text-danger mt-1">{errorLabel}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  Concrete lookups                                                        */
/* ------------------------------------------------------------------------ */

export function ManufacturerSelect(props: LookupProps) {
  const { t } = useTranslation();
  const lookup = useManufacturerLookup();
  return (
    <CreatableSelect
      {...props}
      options={lookup.options}
      isLoading={lookup.isLoading}
      isError={lookup.isError}
      noneLabel={t('None')}
      errorLabel={t('Could not load manufacturers.')}
      createPlaceholder={t('Manufacturer name')}
      onCreate={lookup.create}
    />
  );
}

/** Models are scoped to the draft's manufacturer, as in the legacy form. */
export function ModelSelect({ manufacturerId, ...props }: LookupProps & { manufacturerId: number | null }) {
  const { t } = useTranslation();
  const lookup = useModelLookup(manufacturerId);
  return (
    <CreatableSelect
      {...props}
      options={lookup.options}
      isLoading={lookup.isLoading}
      isError={lookup.isError}
      noneLabel={t('None')}
      errorLabel={t('Could not load models.')}
      createPlaceholder={t('Model name')}
      onCreate={lookup.create}
    />
  );
}

/** Enabled storage areas, plus the one in use (`monitor.php:1273`). */
export function StorageSelect({ label, value, onChange, className, zeroOption, namesOnly }: LookupProps & {
  /** Label of an option that writes 0 (legacy "Unspecified"). */
  zeroOption?: string;
  namesOnly?: boolean;
}) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['storage', { page_size: 200 }],
    queryFn: () => getStorageList({ page: 1, page_size: 200 }),
    staleTime: 5 * 60_000,
  });
  const items = (q.data?.items ?? []).filter((s) => s.enabled !== 0 || s.id === Number(value)).sort(byName);
  return (
    <div>
      <select
        aria-label={label}
        value={value == null ? '' : String(value)}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        disabled={q.isLoading}
        className={clsx(className, 'cursor-pointer')}
      >
        {zeroOption && <option value="0">{zeroOption}</option>}
        {items.length === 0 && !zeroOption && <option value="">{t('Default')}</option>}
        {items.map((s) => (
          <option key={s.id} value={s.id}>{s.name}{s.path && !namesOnly ? ` — ${s.path}` : ''}</option>
        ))}
      </select>
      {q.isError && <p className="text-xs text-danger mt-1">{t('Could not load storage areas.')}</p>}
    </div>
  );
}

export function ServerSelect({ label, value, onChange, className }: LookupProps) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['servers', { page_size: 200 }],
    queryFn: () => listServers({ page: 1, page_size: 200 }),
    staleTime: 5 * 60_000,
  });
  return (
    <div>
      <select
        aria-label={label}
        value={value == null ? '' : String(value)}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        disabled={q.isLoading}
        className={clsx(className, 'cursor-pointer')}
      >
        <option value="">{t('Any (single-server)')}</option>
        {(q.data?.items ?? []).map((s) => (
          <option key={s.id} value={s.id}>{s.name}{s.hostname ? ` (${s.hostname})` : ''}</option>
        ))}
      </select>
      {q.isError && <p className="text-xs text-danger mt-1">{t('Could not load servers.')}</p>}
    </div>
  );
}

function useControlList() {
  return useQuery({
    queryKey: ['controls', { page_size: 200 }],
    queryFn: () => listControls({ page: 1, page_size: 200 }),
    staleTime: 5 * 60_000,
  });
}

/**
 * Control-type dropdown from /api/v3/controls. The label is the friendly
 * name; the value is the numeric control_id so PATCH bodies carry the right
 * FK type. A failed load says so under the field and leaves Save alone.
 */
export function ControlSelect({ label, value, onChange, className, namesOnly }: LookupProps & { namesOnly?: boolean }) {
  const { t } = useTranslation();
  const { data, isLoading, isError } = useControlList();
  return (
    <div>
      <select
        aria-label={label}
        value={value == null ? '0' : String(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={isLoading}
        className={clsx(className, 'cursor-pointer')}
      >
        <option value="0">{t('None')}</option>
        {[...(data?.items ?? [])].sort(byName).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}{c.protocol && !namesOnly ? ` (${c.protocol})` : ''}
          </option>
        ))}
      </select>
      {isError && (
        <p className="text-xs text-danger mt-1">
          {t('Could not load control list — save will still work if you don’t change this field.')}
        </p>
      )}
    </div>
  );
}

/**
 * Return location: -1 none, 0 Home, or a preset slot. As legacy
 * (`monitor.php:1722`): Home when the chosen control has a home preset, then
 * Preset 1 to its preset count, and a stored slot the control lacks is kept.
 * Slots saved with a label show it, unless `namesOnly` asks for legacy's bare
 * "Preset n".
 */
export function ReturnLocationSelect({ label, monitorId, controlId, value, onChange, className, namesOnly }: LookupProps & {
  monitorId: number;
  controlId: FieldValue | undefined;
  namesOnly?: boolean;
}) {
  const { t } = useTranslation();
  const controls = useControlList();
  const saved = useQuery({
    queryKey: ['control_presets', monitorId],
    queryFn: () => listControlPresets({ monitor_id: monitorId, page: 1, page_size: 200 }),
    staleTime: 60_000,
    enabled: !namesOnly && monitorId > 0,
  });
  const control = controls.data?.items.find((c) => c.id === Number(controlId));
  const labels = new Map((saved.data?.items ?? []).map((p) => [p.preset, p.label]));
  const current = value == null ? -1 : Number(value);
  const slots = new Set([
    ...(control?.has_home_preset ? [0] : []),
    ...Array.from({ length: control?.num_presets ?? 0 }, (_, i) => i + 1),
    ...labels.keys(),
    ...(current >= 0 ? [current] : []),
  ]);
  const slotLabel = (n: number) => {
    if (n === 0) return namesOnly ? t('Home') : t('Home preset');
    const label = labels.get(n);
    return label ? t('Preset {{n}}: {{label}}', { n, label }) : t('Preset {{n}}', { n });
  };
  return (
    <div>
      <select
        aria-label={label}
        value={String(current)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={clsx(className, 'cursor-pointer')}
      >
        <option value="-1">{namesOnly ? t('None') : t('None (no return)')}</option>
        {[...slots].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{slotLabel(n)}</option>)}
      </select>
      {(saved.isError || controls.isError) && <p className="text-xs text-danger mt-1">{t('Could not load PTZ presets.')}</p>}
    </div>
  );
}

/**
 * Legacy's `LinkedMonitors` is a text input holding the expression
 * (`monitor.php:1160`), with `MonitorLinkExpression.js` drawing it as
 * selects underneath. Here the text input is the source of truth and the
 * checkbox list is the helper for the common case, a plain id list; an
 * expression with `&`, `|`, parentheses or zones is left exactly as typed,
 * since a save that replaced it with a bare list would lose it.
 */
export function LinkedMonitorsSelect({ selfId, value, onChange }: LookupProps & { selfId: number }) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['monitors', { page_size: 500 }],
    queryFn: () => getMonitors({ page: 1, page_size: 500 }),
    staleTime: 60_000,
  });
  const plain = isPlainIdList(value);
  const selected = new Set(parseIdList(value));
  const others = (q.data?.items ?? []).filter((m) => m.id !== selfId);
  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange(serializeIdList([...next]));
  };
  const expression = (
    <input
      type="text"
      aria-label={t('Linked monitors expression')}
      value={value == null ? '' : String(value)}
      onChange={(e) => onChange(e.target.value.trim() === '' ? null : e.target.value)}
      className="w-full rounded border border-border bg-surface px-2 py-1 font-mono text-sm text-fg"
    />
  );
  if (q.isLoading) return <div className="space-y-1">{expression}<p className="text-xs text-fg-dim">{t('Loading…')}</p></div>;
  if (others.length === 0) return <div className="space-y-1">{expression}<p className="text-xs text-fg-dim">{t('No other monitors to link.')}</p></div>;
  if (!plain) {
    return (
      <div className="space-y-1">
        {expression}
        <p className="text-xs text-fg-dim">
          {t('An expression (& | parentheses :zone) is kept as typed; the checkboxes only edit a plain list of ids.')}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-1">
    {expression}
    <div className="flex flex-wrap gap-2">
      {others.map((m) => (
        <label
          key={m.id}
          className={clsx(
            'inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs cursor-pointer select-none transition-colors',
            selected.has(m.id)
              ? 'border-accent/30 bg-accent/12 text-accent'
              : 'border-border-subtle text-fg-muted hover:border-border hover:text-fg',
          )}
        >
          <input
            type="checkbox"
            className="accent-accent"
            checked={selected.has(m.id)}
            onChange={() => toggle(m.id)}
          />
          <span className="font-mono tabular-nums text-xs text-fg-dim">{m.id}</span>
          {m.name}
        </label>
      ))}
    </div>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  Group membership                                                        */
/* ------------------------------------------------------------------------ */

/** Checkbox list of every group; `value` is the draft membership. */
export function GroupsMembership({ value, onChange }: { value: number[]; onChange: (ids: number[]) => void }) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['groups', { page_size: 500 }],
    queryFn: () => listGroups({ page: 1, page_size: 500 }),
    staleTime: 60_000,
  });
  const groups = q.data?.items ?? [];
  const selected = new Set(value);
  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    onChange([...next].sort((a, b) => a - b));
  };
  if (q.isLoading) return <p className="text-xs text-fg-dim">{t('Loading…')}</p>;
  if (q.isError) return <p className="text-xs text-danger">{t('Could not load groups.')}</p>;
  if (groups.length === 0) return <p className="text-xs text-fg-dim">{t('No groups defined.')}</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {groups.map((g) => (
        <label
          key={g.id}
          className={clsx(
            'inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs cursor-pointer select-none transition-colors',
            selected.has(g.id)
              ? 'border-accent/30 bg-accent/12 text-accent'
              : 'border-border-subtle text-fg-muted hover:border-border hover:text-fg',
          )}
        >
          <input type="checkbox" className="accent-accent" checked={selected.has(g.id)} onChange={() => toggle(g.id)} />
          {g.name}
        </label>
      ))}
    </div>
  );
}

/**
 * Legacy "User for RTSP Server Auth": None or one of the users, stored as
 * the user id. Legacy lists only the users who can view the monitor; the
 * API does not say who can, so every user is offered.
 */
export function UserSelect({ label, value, onChange, className }: LookupProps) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['users', { page_size: 500 }],
    queryFn: () => getUsers({ page: 1, page_size: 500 }),
    staleTime: 5 * 60_000,
  });
  const users = q.data?.items ?? [];
  const current = value == null ? '' : String(value);
  return (
    <div>
      <select
        aria-label={label}
        value={current}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        disabled={q.isLoading}
        className={clsx(className, 'cursor-pointer')}
      >
        <option value="">{t('None')}</option>
        {users.map((u) => (
          <option key={u.id} value={u.id}>{u.username}</option>
        ))}
        {current !== '' && !users.some((u) => String(u.id) === current) && (
          <option value={current}>{current}</option>
        )}
      </select>
      {q.isError && <p className="text-xs text-danger mt-1">{t('Could not load users.')}</p>}
    </div>
  );
}
