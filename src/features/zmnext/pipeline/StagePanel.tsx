import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { errorsFromDetails, fieldKind, offeredSettings, settingLabel, type SettingSchema } from '../schema/pluginSchema';
import { SettingsForm } from '../schema/SettingsForm';
import type { FormLook } from '../schema/formLook';
import { countStages, type Placed } from './stages';
import { StageNotes } from './StageNotes';
import type { PipelineEditorState } from './usePipelineEditor';

/** For a kind this zm-next says nothing about: its settings as they are. */
const UNKNOWN: SettingSchema = { properties: { cfg: { title: 'Settings (JSON)' } } };

/** The open stage: its name, what feeds it, and its settings. Keyed on the stage. */
export function StagePanel({ page, placed, look, heading }: { page: PipelineEditorState; placed: Placed; look: FormLook; heading: Ref<HTMLHeadingElement> }) {
  const { t } = useTranslation();
  const { stage } = placed;
  const info = page.infos.get(stage.kind);
  const label = t(info?.label ?? stage.kind);
  const errors = page.errors[stage.key] ?? errorsFromDetails(null);
  // The form shows a problem beside its setting. These have no place in it: zm-api's own settings, and a group as a whole.
  const shown = new Map(info?.schema ? offeredSettings(info.schema, stage.cfg) : []);
  const homeless = Object.entries(errors).filter(([path]) => {
    if (path === '' || !info?.schema) return path !== '' && path !== 'cfg';
    const key = path.split(/[.[]/)[0];
    const s = shown.get(key);
    return !s || (path === key && fieldKind(s) === 'group');
  });
  const below = countStages(stage) - 1;
  const parents = page.parents(stage);
  const parentKey = placed.parent?.key ?? null;
  const nameOf = (p: Placed | null) => (p ? `${t(page.infos.get(p.stage.kind)?.label ?? p.stage.kind)}${p.stage.id ? ` (${p.stage.id})` : ''}` : t('Camera'));
  const disabled = !page.canEdit || page.busy;

  return (
    <section aria-label={label}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} className="text-base font-semibold text-fg outline-none">{label}</h2>
          {info?.summary && <p className="text-sm text-fg-muted mt-1">{t(info.summary)}</p>}
        </div>
        {page.canEdit && (
          <Button
            size="sm"
            className="shrink-0"
            disabled={disabled}
            onClick={() => {
              if (below === 0 || confirm(t('Remove this stage and the {{count}} below it?', { count: below }))) page.remove(stage.key);
            }}
          >
            <Trash2 size={12} aria-hidden />
            {t('Remove')}
          </Button>
        )}
      </div>

      {errors[''] && <p role="alert" className="text-sm text-danger mb-3">{errors['']}</p>}
      {homeless.map(([path, message]) => {
        const s = info?.schema?.properties?.[path];
        return <p key={path} role="alert" className="text-sm text-danger mb-3">{s ? t(settingLabel(path, s)) : path}: {message}</p>;
      })}
      <StageNotes page={page} placed={placed} disabled={disabled} />

      <div className={`${look.grid} mb-4`}>
        <div className={look.row}>
          <label htmlFor="stage-name" className={look.label}>{t('Name')}</label>
          <div className="min-w-0 flex-1">
            <input
              id="stage-name"
              type="text"
              dir="ltr"
              value={stage.id}
              disabled={disabled}
              onChange={(e) => page.rename(stage.key, e.target.value)}
              className={look.control(false)}
            />
          </div>
        </div>
        <div className={look.row}>
          <label htmlFor="stage-parent" className={look.label}>{t('Comes after')}</label>
          <div className="min-w-0 flex-1">
            <select
              id="stage-parent"
              value={parentKey ?? ''}
              disabled={disabled}
              onChange={(e) => page.move(stage, e.target.value || null)}
              className={look.control(false)}
            >
              {!parents.some((p) => (p?.stage.key ?? null) === parentKey) && (
                <option value={parentKey ?? ''}>{placed.parent ? placed.parent.id || placed.parent.kind : t('Camera')}</option>
              )}
              {parents.map((p) => <option key={p?.stage.key ?? ''} value={p?.stage.key ?? ''}>{nameOf(p)}</option>)}
            </select>
          </div>
        </div>
      </div>

      {info?.schema ? (
        <SettingsForm
          schema={info.schema}
          value={stage.cfg}
          inherited={page.inherited(stage.kind)}
          models={page.models}
          modelRefs
          errors={errors}
          look={look}
          disabled={disabled}
          complete
          onChange={(cfg) => page.setSettings(stage.key, cfg)}
        />
      ) : (
        <SettingsForm
          schema={UNKNOWN}
          value={{ cfg: stage.cfg }}
          inherited={{}}
          models={[]}
          errors={errors}
          look={look}
          disabled={disabled}
          complete
          onChange={({ cfg }) => page.setSettings(stage.key, (cfg ?? {}) as Record<string, unknown>)}
        />
      )}
    </section>
  );
}
