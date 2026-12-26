import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import type { DetectionModel } from '@/api/zmnext';
import {
  errorAt, isGroup, isRecord, modelName, offeredSettings, parseList, settingLabel, withSetting,
  type SettingErrors, type SettingSchema, type Settings,
} from './pluginSchema';
import type { FormLook } from './formLook';

interface FormContext {
  look: FormLook;
  /** Empty when zm-api lists none: the settings that choose from them become text boxes. */
  models: DetectionModel[];
  errors: SettingErrors;
  disabled: boolean;
}

interface SettingsFormProps extends FormContext {
  schema: SettingSchema;
  /** Only what is set. A setting left out follows `inherited`, then the schema's default. */
  value: Settings;
  inherited: Settings;
  onChange: (next: Settings) => void;
  /** Offer only these settings. */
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
  const plain = offered.filter(([, s]) => !s['x-advanced'] && !isGroup(s));
  const groups = offered.filter(([, s]) => !s['x-advanced'] && isGroup(s));
  const advanced = offered.filter(([, s]) => s['x-advanced']);
  const at = (key: string) => (path ? `${path}.${key}` : key);
  const needsAttention = advanced.some(([key]) => errorAt(ctx.errors, at(key)));
  const [opened, setOpened] = useState(() => advanced.some(([key]) => key in value));

  const rows = (list: [string, SettingSchema][]) => list.map(([key, s]) => {
    const change = (next: unknown) => onChange(withSetting(value, key, next));
    if (s.type === 'object' && s.properties) {
      return (
        <fieldset key={key} className={ctx.look.group}>
          <legend className={ctx.look.heading}>{t(settingLabel(key, s))}</legend>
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

interface RowProps {
  name: string;
  schema: SettingSchema;
  value: unknown;
  /** What applies while this is unset. */
  inherited: unknown;
  onChange: (next: unknown) => void;
  ctx: FormContext;
  root: GroupProps['root'];
  error?: string;
}

function SettingRow({ name, schema: s, value, inherited, onChange, ctx, root, error }: RowProps) {
  const { t } = useTranslation();
  const id = useId();
  const { look, models, disabled } = ctx;
  const isSet = value !== undefined;
  const label = t(settingLabel(name, s));

  // The class names of the model that will run: the settings' own list, else the chosen model's.
  const effective = (key: string) => root.value[key] ?? root.inherited[key];
  const ownNames = effective('class_names');
  const classes = s['x-choices'] !== 'classes' ? undefined
    : Array.isArray(ownNames) && ownNames.length > 0 ? ownNames.map(String)
      : models.find((m) => m.name === modelName(effective('model_path')))?.class_names ?? undefined;

  // zm-api numbers a camera's streams: 0 is the source path, 1 the secondary path.
  const streams = name === 'stream_filter' ? [t('Primary stream'), t('Secondary stream')] : undefined;

  const show = (v: unknown): string => {
    if (v === undefined || v === null || v === '') return '';
    if (v === s['x-auto']) return t('Automatic');
    if (typeof v === 'boolean') return v ? t('On') : t('Off');
    if (s['x-choices'] === 'models') return modelName(v) ?? '';
    if (Array.isArray(v)) return v.map((c) => (classes ?? streams)?.[Number(c)] ?? String(c)).join(', ');
    return String(v);
  };
  const defaultText = show(inherited);
  const defaultOption = defaultText ? t('Default ({{value}})', { value: defaultText }) : t('Default');

  const shared = {
    id,
    disabled,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || s.description ? `${id}-hint` : undefined,
    className: look.control(!!error),
  };

  let control: ReactNode;
  let wide = false;
  if (classes) {
    wide = true;
    control = <ClassPicker id={id} names={classes} value={value ?? inherited} onChange={onChange} disabled={disabled} className={look.control(!!error)} />;
  } else if (s['x-choices'] === 'models' && models.length > 0) {
    const chosen = modelName(value);
    control = (
      <select {...shared} value={chosen ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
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
  } else if (s.type === 'boolean') {
    control = (
      <select {...shared} value={isSet ? String(value) : ''} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value === 'true')}>
        <option value="">{defaultOption}</option>
        <option value="true">{t('On')}</option>
        <option value="false">{t('Off')}</option>
      </select>
    );
  } else if (s.enum) {
    control = (
      <select {...shared} value={isSet ? String(value) : ''} onChange={(e) => onChange(s.enum!.find((o) => String(o) === e.target.value))}>
        <option value="">{defaultOption}</option>
        {s.enum.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
      </select>
    );
  } else if (s.type === 'array') {
    control = (
      <ParsedInput
        {...shared}
        dir="ltr"
        placeholder={defaultOption}
        value={value}
        format={(v) => (Array.isArray(v) ? v.join(', ') : '')}
        parse={(text) => (text.trim() === '' ? undefined : parseList(text, s.items))}
        onChange={onChange}
      />
    );
  } else if (s.type === 'integer' || s.type === 'number') {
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
      <input {...shared} type="text" placeholder={defaultOption} value={show(value)} onChange={(e) => onChange(e.target.value || undefined)} />
    );
  }

  return (
    <div className={wide ? look.wide : look.row} role={classes ? 'group' : undefined} aria-labelledby={classes ? `${id}-label` : undefined}>
      <div className={look.label}>
        <label id={`${id}-label`} htmlFor={id}>{s['x-unit'] ? `${label} (${s['x-unit']})` : label}</label>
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
              className="text-accent hover:underline disabled:opacity-50"
              aria-label={t('Use the default for {{setting}}', { setting: label })}
            >
              {t('Use default')}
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

/** Which of a model's classes to report. An empty list is all of them. */
function ClassPicker({ id, names, value, onChange, disabled, className }: {
  id: string;
  names: string[];
  value: unknown;
  onChange: (ids: number[]) => void;
  disabled: boolean;
  className: string;
}) {
  const { t } = useTranslation();
  const chosen = Array.isArray(value) ? value.map(Number) : [];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chosen.length === 0 && <span className="text-sm text-fg-muted">{t('Everything the model knows')}</span>}
      {chosen.map((c) => {
        const name = names[c] ?? String(c);
        return (
          <span key={c} className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 ps-2 pe-1 py-0.5 text-sm text-fg">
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
        <select id={id} disabled={disabled} value="" onChange={(e) => onChange([...chosen, Number(e.target.value)])} className={className}>
          <option value="">{chosen.length === 0 ? t('Only look for…') : t('Add…')}</option>
          {names.map((name, i) => (chosen.includes(i) ? null : <option key={i} value={i}>{name}</option>))}
        </select>
      </div>
    </div>
  );
}
