import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { errorsFromDetails, type SettingSchema } from '../schema/pluginSchema';
import { SettingsForm } from '../schema/SettingsForm';
import type { FormLook } from '../schema/formLook';
import { countStages, type Placed } from './stages';
import type { PipelineEditorState } from './usePipelineEditor';

/** For a kind this zm-next says nothing about: its settings as they are. */
const UNKNOWN: SettingSchema = { properties: { cfg: { title: 'Settings (JSON)' } } };

/** The open stage: its name, what feeds it, and its settings. Keyed on the stage. */
export function StagePanel({ page, placed, look }: { page: PipelineEditorState; placed: Placed; look: FormLook }) {
  const { t } = useTranslation();
  const { stage } = placed;
  const info = page.infos.get(stage.kind);
  const label = t(info?.label ?? stage.kind);
  const errors = page.errors[stage.key] ?? errorsFromDetails(null);
  const { missing, format } = page.warnings(placed);
  const below = countStages(stage) - 1;
  const parents = page.parents(stage);
  const parentKey = placed.parent?.key ?? null;
  const nameOf = (p: Placed | null) => (p ? `${t(page.infos.get(p.stage.kind)?.label ?? p.stage.kind)}${p.stage.id ? ` (${p.stage.id})` : ''}` : t('Camera'));
  const disabled = !page.canEdit || page.busy;

  return (
    <section aria-label={label}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-fg">{label}</h2>
          {info?.summary && <p className="text-xs text-fg-dim mt-1">{t(info.summary)}</p>}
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
      {missing && (
        <p className="text-sm text-warn mb-3">
          {missing.length > 0
            ? t('Nothing here gives it anything to work on. Add one of: {{stages}}.', { stages: missing.map((m) => t(m)).join(', ') })
            : t('Nothing here gives it anything to work on.')}
        </p>
      )}
      {format && (
        <p className="text-sm text-warn mb-3">
          {t("It can't read {{format}} pictures.", { format: format.has })}{' '}
          {format.better && placed.decoder ? (
            <button
              type="button"
              disabled={disabled}
              className="text-accent hover:underline disabled:opacity-50"
              onClick={() => page.setSettings(placed.decoder!.key, { ...placed.decoder!.cfg, output_format: format.better })}
            >
              {t('Decode to {{format}}', { format: format.better })}
            </button>
          ) : t('Give it a Decode video stage of its own.')}
        </p>
      )}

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
