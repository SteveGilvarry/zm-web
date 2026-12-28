import { useState } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { AlertCircle, AlertTriangle, Plus } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Textarea } from '@/components/common/Textarea';
import type { FormLook } from '../schema/formLook';
import { AddStageDialog } from './AddStageDialog';
import { StagePanel } from './StagePanel';
import { cannotRead } from './stages';
import type { PipelineEditorState } from './usePipelineEditor';

/**
 * A monitor's pipeline: its stages as a tree from the camera down, beside the
 * open stage's settings. Shared by both skins, which bring their own chrome.
 */
export function PipelineEditor({ page, look }: { page: PipelineEditorState; look: FormLook }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [json, setJson] = useState<string | null>(null);
  const [badJson, setBadJson] = useState(false);
  const { monitor, selected } = page;

  if (!page.onZmNext) return <p className="text-sm text-fg-muted">{t('This monitor runs on zmc, which has no pipeline. Switch it to zm-next on the General tab of its settings.')}</p>;
  if (!page.available) return <p className="text-sm text-fg-muted">{t("Pipelines can't be edited on this server. It needs a newer zm-api and zm-next.")}</p>;

  return (
    <>
      <p className="text-sm text-fg-muted mb-3 max-w-3xl">
        {page.stored
          ? t("This monitor runs its own pipeline. Its detection settings and Analysing don't apply.")
          : t('This is the pipeline zm-next makes from the monitor\'s settings. Saving a change here replaces it.')}
      </p>
      {page.problems.length > 0 && (
        <div role="alert" className="text-sm text-danger mb-3">
          {page.problems.map((p, i) => <p key={i}>{p}</p>)}
        </div>
      )}

      {json != null ? (
        <div className="max-w-4xl">
          <Textarea
            label={t('Pipeline (JSON)')}
            rows={24}
            dir="ltr"
            spellCheck={false}
            readOnly={!page.canEdit}
            value={json}
            error={badJson ? t('This is not a pipeline. It needs a "plugins" list, each with a "kind".') : undefined}
            onChange={(e) => { setJson(e.target.value); setBadJson(false); }}
            className="[&_textarea]:font-mono"
          />
          <div className="flex gap-2 mt-3">
            {page.canEdit && (
              <Button size="sm" variant="primary" onClick={() => { if (page.setJson(json)) setJson(null); else setBadJson(true); }}>
                {t('Use this')}
              </Button>
            )}
            <Button size="sm" onClick={() => { setJson(null); setBadJson(false); }}>{t('Cancel')}</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col md:flex-row gap-6 items-stretch md:items-start">
          <div className="md:w-72 shrink-0">
            <h2 className={look.section}>{t('Stages')}</h2>
            <ul aria-label={t('Stages')} className="text-sm">
              <FixedStage name={t('Camera')} note={monitor?.name} />
              {page.placed.map((p) => {
                const { stage } = p;
                const label = t(page.infos.get(stage.kind)?.label ?? stage.kind);
                const { missing, format } = page.warnings(p);
                const bad = page.errors[stage.key] != null || cannotRead(p, page.infos);
                const open = selected?.stage.key === stage.key;
                return (
                  <li key={stage.key} style={{ paddingInlineStart: `${p.depth + 1}rem` }}>
                    <button
                      type="button"
                      aria-current={open ? 'true' : undefined}
                      onClick={() => page.select(stage.key)}
                      className={clsx(
                        'w-full flex items-center gap-2 text-start px-2 py-1.5 border-s-2 transition-colors',
                        open ? 'border-accent bg-accent/10 text-accent' : 'border-border-subtle text-fg hover:bg-surface-2',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{label}</span>
                        {stage.id && stage.id !== label && <span className="block truncate text-xs text-fg-dim">{stage.id}</span>}
                      </span>
                      {bad ? <AlertCircle size={14} className="text-danger shrink-0" aria-label={t('Has a problem')} />
                        : (missing || format) && <AlertTriangle size={14} className="text-warn shrink-0" aria-label={t('Has a warning')} />}
                    </button>
                  </li>
                );
              })}
              {monitor?.recording !== 'None' && <FixedStage name={t('Recording')} note={t("From the monitor's settings")} inner />}
            </ul>
            <p className="text-xs text-fg-dim mt-2">{t('The camera, the recording and the zones always come from the monitor.')}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {page.canEdit && (
                <Button size="sm" disabled={page.busy} onClick={() => setAdding(true)}>
                  <Plus size={12} aria-hidden />
                  {t('Add a stage')}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={page.busy} onClick={() => setJson(page.json())}>{t('Show as JSON')}</Button>
            </div>
          </div>
          <div className="flex-1 min-w-0 max-w-4xl">
            {selected
              ? <StagePanel key={selected.stage.key} page={page} placed={selected} look={look} />
              : <p className="text-sm text-fg-muted">{t('Nothing is detected. Add a stage to start.')}</p>}
          </div>
        </div>
      )}

      <AddStageDialog
        isOpen={adding}
        onClose={() => setAdding(false)}
        infos={page.infos}
        onAdd={(kind) => { setAdding(false); page.add(kind); }}
      />
      <ConfirmDialog
        isOpen={page.asking != null}
        onClose={page.cancel}
        onConfirm={page.confirm}
        isLoading={page.busy}
        variant="warning"
        title={page.asking === 'clear' ? t('Back to default') : t('Save this pipeline')}
        confirmText={page.asking === 'clear' ? t('Back to default') : t('Save')}
        message={page.asking === 'clear'
          ? t("This pipeline is forgotten, and the monitor follows its own detection settings again.")
          : t("From now on this monitor runs exactly this pipeline. Changes to its detection settings or Analysing do nothing until you go back to the default.")}
      />
    </>
  );
}

/** A part zm-api adds itself: shown for the whole picture, not to be changed. */
function FixedStage({ name, note, inner }: { name: string; note?: string; inner?: boolean }) {
  return (
    <li className={clsx('py-1.5', inner && 'ps-4')}>
      <span className={clsx('block text-fg-muted', inner && 'border-s-2 border-border-subtle px-2')}>
        {name}
        {note && <span className="block text-xs text-fg-dim">{note}</span>}
      </span>
    </li>
  );
}
