import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/common/Button';
import type { DetectionModel } from '@/api/zmnext';
import {
  classNames, errorAt, fieldKind, isGroup, isRecord, modelName, offeredSettings, parseList, parsePoints, settingLabel, withSetting,
  type SettingErrors, type SettingSchema, type Settings,
} from './pluginSchema';
import type { FormLook } from './formLook';

interface FormContext {
  look: FormLook;
  /** Empty when zm-api lists none: the settings that choose from them become text boxes. */
  models: DetectionModel[];
  errors: SettingErrors;
  disabled: boolean;
  /** Every setting in one list, with no Advanced part. */
  flat?: boolean;
  /** The settings stand on their own, so mark the ones that must be filled in. */
  complete?: boolean;
  /** Write a model as `{ $model: name }`, as a pipeline holds it, and not as its bare name. */
  modelRefs?: boolean;
}

interface SettingsFormProps extends FormContext {
  schema: SettingSchema;
  /** Only what is set. A setting left out follows `inherited`, then the schema's default. */
  value: Settings;
  inherited: Settings;
  onChange: (next: Settings) => void;
  /** Offer only these settings, in this order. */
  only?: ReadonlySet<string>;
}

/**
 * A form built from a plugin's schema. An unset setting shows its default
 * without storing it, so clearing a box goes back to the default.
 */
export function SettingsForm({ schema, value, inherited, onChange, only, ...ctx }: SettingsFormProps) {
  return <SettingsGroup schema={schema} value={value} inherited={inherited} onChange={onChange} only={only} ctx={ctx} root={{ value, inherited }} path="" />;
}

interface GroupProps {
  schema: SettingSchema;
  value: Settings;
  inherited: Settings;
  onChange: (next: Settings) => void;
  only?: ReadonlySet<string>;
  ctx: FormContext;
  /** The whole form's settings, for a class list that depends on the model. */
  root: { value: Settings; inherited: Settings };
  path: string;
}

function SettingsGroup({ schema, value, inherited, onChange, only, ctx, root, path }: GroupProps) {
  const { t } = useTranslation();
  const offered = offeredSettings(schema, value, only);
  const isAdvanced = (s: SettingSchema) => !ctx.flat && s['x-advanced'] === true;
  const plain = offered.filter(([, s]) => !isAdvanced(s) && !isGroup(s));
  const groups = offered.filter(([, s]) => !isAdvanced(s) && isGroup(s));
  const advanced = offered.filter(([, s]) => isAdvanced(s));
  const at = (key: string) => (path ? `${path}.${key}` : key);
  const needsAttention = advanced.some(([key]) => errorAt(ctx.errors, at(key)));
  const [opened, setOpened] = useState(() => advanced.some(([key]) => key in value));

  const rows = (list: [string, SettingSchema][]) => list.map(([key, s]) => {
    const change = (next: unknown) => onChange(withSetting(value, key, next));
    const kind = fieldKind(s);
    if (kind === 'items') {
      return (
        <ItemList
          key={key}
          schema={s}
          label={t(settingLabel(key, s))}
          value={Array.isArray(value[key]) ? value[key] : []}
          onChange={change}
          ctx={ctx}
          root={root}
          path={at(key)}
        />
      );
    }
    if (kind === 'group') {
      return (
        <fieldset key={key} className={ctx.look.group}>
          <legend className={ctx.look.heading}>{t(settingLabel(key, s))}</legend>
          {s.description && <p className={`${ctx.look.hint} mb-3`}>{t(s.description)}</p>}
          <SettingsGroup
            schema={s}
            value={isRecord(value[key]) ? value[key] : {}}
            inherited={isRecord(inherited[key]) ? inherited[key] : {}}
            onChange={change}
            ctx={ctx}
            root={root}
            path={at(key)}
          />
        </fieldset>
      );
    }
    return (
      <SettingRow
        key={key}
        name={key}
        schema={s}
        value={value[key]}
        inherited={inherited[key] ?? s.default}
        onChange={change}
        required={!!ctx.complete && (schema.required ?? []).includes(key) && inherited[key] === undefined && s.default === undefined}
        ctx={ctx}
        root={root}
        error={errorAt(ctx.errors, at(key))}
      />
    );
  });

  return (
    <>
      <div className={ctx.look.grid}>{rows(plain)}</div>
      {advanced.length > 0 && (
        <details className="mt-4" open={opened || needsAttention} onToggle={(e) => setOpened(e.currentTarget.open)}>
          <summary className="text-sm text-accent cursor-pointer w-fit">{t('Advanced')}</summary>
          <div className={`${ctx.look.grid} mt-3`}>{rows(advanced)}</div>
        </details>
      )}
      {/* Below Advanced: a group can have an Advanced of its own. */}
      {groups.length > 0 && <div className={`${ctx.look.grid} mt-6`}>{rows(groups)}</div>}
    </>
  );
}

/** A list of things with settings of their own, such as rules. */
function ItemList({ schema, label, value, onChange, ctx, root, path }: {
  schema: SettingSchema;
  label: string;
  value: unknown[];
  onChange: (next: unknown) => void;
  ctx: FormContext;
  root: GroupProps['root'];
  path: string;
}) {
  const { t } = useTranslation();
  const own = ctx.errors[path];
  return (
    <fieldset className={ctx.look.group}>
      <legend className={ctx.look.heading}>{label}</legend>
      {schema.description && <p className={`${ctx.look.hint} mb-3`}>{t(schema.description)}</p>}
      {own && <p role="alert" className={ctx.look.error}>{own}</p>}
      {value.map((item, i) => {
        const settings = isRecord(item) ? item : {};
        const name = typeof settings.name === 'string' && settings.name ? settings.name : String(i + 1);
        return (
          <div key={i} role="group" aria-label={`${label}: ${name}`} className="border-s-2 border-border-subtle ps-3 mb-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-sm text-fg truncate">{name}</span>
              <Button
                size="sm"
                variant="ghost"
                disabled={ctx.disabled}
                onClick={() => onChange(value.length === 1 ? undefined : value.filter((_, j) => j !== i))}
                aria-label={t('Remove {{name}}', { name })}
              >
                <X size={12} aria-hidden />
                {t('Remove')}
              </Button>
            </div>
            <SettingsGroup
              schema={schema.items!}
              value={settings}
              inherited={{}}
              onChange={(next) => onChange(value.map((v, j) => (j === i ? next : v)))}
              ctx={ctx}
              root={root}
              path={`${path}[${i}]`}
            />
          </div>
        );
      })}
      <Button size="sm" disabled={ctx.disabled} onClick={() => onChange([...value, {}])} aria-label={t('Add to {{name}}', { name: label })}>
        <Plus size={12} aria-hidden />
        {t('Add')}
      </Button>
    </fieldset>
  );
}

interface RowProps {
  name: string;
  schema: SettingSchema;
  value: unknown;
  /** What applies while this is unset. */
  inherited: unknown;
  onChange: (next: unknown) => void;
  required: boolean;
  ctx: FormContext;
  root: GroupProps['root'];
  error?: string;
}

function SettingRow({ name, schema: s, value, inherited, onChange, required, ctx, root, error }: RowProps) {
  const { t } = useTranslation();
  const id = useId();
  const { look, models, disabled, modelRefs } = ctx;
  const isSet = value !== undefined;
  const kind = fieldKind(s);
  const label = t(settingLabel(name, s));

  const classes = kind === 'classes' ? classNames((key) => root.value[key] ?? root.inherited[key], models) : undefined;

  // zm-api numbers a camera's streams: 0 is the source path, 1 the secondary path. Some stages take several, as a list.
  const streams = name === 'stream_filter' && s.maxItems === 1 ? [t('Primary stream'), t('Secondary stream')] : undefined;

  const show = (v: unknown): string => {
    if (v === undefined || v === null || v === '') return '';
    if (v === s['x-auto']) return t('Automatic');
    if (typeof v === 'boolean') return v ? t('On') : t('Off');
    if (kind === 'model') return modelName(v) ?? '';
    if (Array.isArray(v)) return v.map((c) => (classes ?? streams)?.[Number(c)] ?? String(c)).join(', ');
    return String(v);
  };
  const defaultText = show(inherited);
  const defaultOption = required ? t('Choose…') : defaultText ? t('Default ({{value}})', { value: defaultText }) : t('Default');

  const shared = {
    id,
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || s.description ? `${id}-hint` : undefined,
    className: look.control(!!error),
  };

  let control: ReactNode;
  let wide = false;
  const list = (parse: (text: string) => unknown, format: (v: unknown) => string, placeholder = defaultOption) => (
    <ParsedInput
      {...shared}
      dir="ltr"
      placeholder={placeholder}
      value={value}
      format={format}
      parse={(text) => (text.trim() === '' ? undefined : parse(text))}
      onChange={onChange}
    />
  );
  if (classes) {
    wide = true;
    control = (
      <ListPicker
        {...{ id, disabled }}
        options={classes.map((name, i) => ({ value: i, label: name }))}
        value={value ?? inherited}
        empty={t('Everything the model knows')}
        onChange={onChange}
        className={look.control(!!error)}
      />
    );
  } else if (kind === 'choices') {
    wide = true;
    control = (
      <ListPicker
        {...{ id, disabled }}
        options={s.items!.enum!.map((o) => ({ value: o, label: String(o) }))}
        value={value ?? inherited}
        empty={t('None')}
        onChange={onChange}
        className={look.control(!!error)}
      />
    );
  } else if (kind === 'secret') {
    control = <SecretInput {...shared} value={value} onChange={onChange} />;
  } else if (kind === 'json') {
    wide = true;
    control = list(
      (text) => { try { return JSON.parse(text) as unknown; } catch { return text; } },
      (v) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v)),
      'JSON',
    );
  } else if (kind === 'points') {
    wide = true;
    control = list(parsePoints, (v) => (Array.isArray(v) ? v.map((p) => (Array.isArray(p) ? p.join(',') : String(p))).join(' ') : ''), 'x,y x,y x,y');
  } else if (kind === 'model' && models.length > 0) {
    const chosen = modelName(value);
    control = (
      <select {...shared} value={chosen ?? ''} onChange={(e) => onChange(!e.target.value ? undefined : modelRefs ? { $model: e.target.value } : e.target.value)}>
        <option value="">{defaultOption}</option>
        {chosen && !models.some((m) => m.name === chosen) && <option value={chosen}>{chosen}</option>}
        {models.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
      </select>
    );
  } else if (streams) {
    const chosen = Array.isArray(value) && value.length > 0 ? String(value[0]) : '';
    control = (
      <select {...shared} value={chosen} onChange={(e) => onChange(e.target.value === '' ? undefined : [Number(e.target.value)])}>
        <option value="">{defaultOption}</option>
        {chosen && !streams[Number(chosen)] && <option value={chosen}>{chosen}</option>}
        {streams.map((label, i) => <option key={i} value={i}>{label}</option>)}
      </select>
    );
  } else if (kind === 'switch') {
    control = (
      <select {...shared} value={isSet ? String(value) : ''} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value === 'true')}>
        <option value="">{defaultOption}</option>
        <option value="true">{t('On')}</option>
        <option value="false">{t('Off')}</option>
      </select>
    );
  } else if (kind === 'choice') {
    control = (
      <select {...shared} value={isSet ? String(value) : ''} onChange={(e) => onChange(s.enum!.find((o) => String(o) === e.target.value))}>
        <option value="">{defaultOption}</option>
        {s.enum!.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
      </select>
    );
  } else if (kind === 'list' || kind === 'classes') {
    control = list((text) => parseList(text, s.items), (v) => (Array.isArray(v) ? v.join(', ') : ''));
  } else if (kind === 'number') {
    control = (
      <input
        {...shared}
        type="number"
        dir="ltr"
        step={s.type === 'integer' ? 1 : 'any'}
        min={s.minimum}
        max={s.maximum}
        placeholder={defaultOption}
        value={typeof value === 'number' ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
      />
    );
  } else {
    control = (
      <input {...shared} type="text" placeholder={required ? undefined : defaultOption} value={typeof value === 'string' ? value : show(value)} onChange={(e) => onChange(e.target.value || undefined)} />
    );
  }

  return (
    <div className={wide ? look.wide : look.row} role={classes || kind === 'choices' ? 'group' : undefined} aria-labelledby={classes || kind === 'choices' ? `${id}-label` : undefined}>
      <div className={look.label}>
        <label id={`${id}-label`} htmlFor={id}>{s['x-unit'] ? `${label} (${s['x-unit']})` : label}</label>
        {required && <span aria-hidden className="text-danger -ms-1">*</span>}
      </div>
      <div className="min-w-0 flex-1">
        {control}
        {error && <p role="alert" className={look.error} id={`${id}-hint`}>{error}</p>}
        {!error && s.description && <p className={look.hint} id={`${id}-hint`}>{t(s.description)}</p>}
        {isSet && (
          <p className={look.hint}>
            {defaultText && <>{t('Default: {{value}}', { value: defaultText })} · </>}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(undefined)}
              className="text-accent underline disabled:opacity-50"
              aria-label={t('Use the default for {{setting}}', { setting: label })}
            >
              {kind === 'secret' || (!defaultText && ctx.complete) ? t('Clear') : t('Use default')}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

/** A text box whose text only has to make sense once it is finished. */
function ParsedInput({ value, format, parse, onChange, ...rest }: {
  value: unknown;
  format: (v: unknown) => string;
  parse: (text: string) => unknown;
  onChange: (v: unknown) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  // The text stays as typed until the value changes from outside, as Reset does.
  const [typed, setTyped] = useState({ text: format(value), of: JSON.stringify(value) });
  const text = typed.of === JSON.stringify(value) ? typed.text : format(value);
  return (
    <input
      {...rest}
      type="text"
      value={text}
      onChange={(e) => {
        const next = parse(e.target.value);
        setTyped({ text: e.target.value, of: JSON.stringify(next) });
        onChange(next);
      }}
    />
  );
}

/** A stored secret is never shown. Typing replaces it, and clearing the box again keeps it. */
function SecretInput({ value, onChange, ...rest }: { value: unknown; onChange: (v: unknown) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const { t } = useTranslation();
  const [stored] = useState(() => (isRecord(value) ? value : undefined));
  return (
    <input
      {...rest}
      type="password"
      autoComplete="new-password"
      dir="ltr"
      placeholder={isRecord(value) ? t('Saved. Type to replace it.') : undefined}
      value={typeof value === 'string' ? value : ''}
      onChange={(e) => onChange(e.target.value || stored)}
    />
  );
}

/** Some of a known list, in the order chosen. */
function ListPicker({ id, options, value, empty, onChange, disabled, className }: {
  id: string;
  options: { value: unknown; label: string }[];
  value: unknown;
  /** What choosing nothing means. */
  empty: string;
  onChange: (chosen: unknown[]) => void;
  disabled: boolean;
  className: string;
}) {
  const { t } = useTranslation();
  const chosen: unknown[] = Array.isArray(value) ? value : [];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chosen.length === 0 && <span className="text-sm text-fg-muted">{empty}</span>}
      {chosen.map((c) => {
        const name = options.find((o) => o.value === c)?.label ?? String(c);
        return (
          <span key={String(c)} className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 ps-2 pe-1 py-0.5 text-sm text-fg">
            {name}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(chosen.filter((x) => x !== c))}
              aria-label={t('Remove {{name}}', { name })}
              className="p-0.5 text-fg-muted hover:text-fg disabled:opacity-50"
            >
              <X size={12} aria-hidden />
            </button>
          </span>
        );
      })}
      <div className="w-48">
        <select id={id} disabled={disabled} value="" onChange={(e) => onChange([...chosen, options[Number(e.target.value)].value])} className={className}>
          <option value="">{chosen.length === 0 && options.length > 0 ? t('Choose…') : t('Add…')}</option>
          {options.map((o, i) => (chosen.includes(o.value) ? null : <option key={i} value={i}>{o.label}</option>))}
        </select>
      </div>
    </div>
  );
}
