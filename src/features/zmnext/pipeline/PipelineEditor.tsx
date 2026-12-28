import { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Plus } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Textarea } from '@/components/common/Textarea';
import type { FormLook } from '../schema/formLook';
import { AddStageDialog } from './AddStageDialog';
import { BackToDefaultDialog } from './BackToDefaultDialog';
import { StageList } from './StageList';
import { StagePanel } from './StagePanel';
import type { PipelineEditorState } from './usePipelineEditor';

/**
 * A monitor's pipeline: its stages from the camera down, beside the open
 * stage's settings. A phone shows one of the two at a time. Shared by both
 * skins, which bring their own chrome.
 */
export function PipelineEditor({ page, look }: { page: PipelineEditorState; look: FormLook }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const { selected, json } = page;
  const { at, n } = page.view;

  // Whoever opened a stage reads it next, and whoever left one is back at the list.
  useEffect(() => {
    if (n === 0) return;
    if (at === 'stage') heading.current?.focus();
    else (list.current?.querySelector<HTMLElement>('[aria-current]') ?? list.current?.querySelector('button'))?.focus();
  }, [at, n]);
  const asText = json != null;
  useEffect(() => { if (asText) text.current?.focus(); }, [asText]);

  if (!page.onZmNext) return <p className="text-sm text-fg-muted">{t('This monitor runs on zmc, which has no stages. Switch it to zm-next on the General tab of its settings.')}</p>;
  if (!page.available) return <p className="text-sm text-fg-muted">{t("The stages can't be shown on this server. It needs a newer zm-api and zm-next.")}</p>;

  return (
    <>
      <p className="text-sm text-fg-muted mb-3 max-w-3xl">
        {page.stored
          ? t("This monitor runs its own stages. Its detection settings don't apply, and Analysing doesn't decide what it detects.")
          : t("These stages come from the monitor's settings. Once you save a change here, it runs exactly these instead, and its detection settings no longer apply.")}{' '}
        <Link to="/monitors/$monitorId/detection" params={{ monitorId: String(page.monitor!.id) }} className="text-accent underline">{t('Detection')}</Link>
      </p>
      {page.problems.length > 0 && (
        <div role="alert" className="text-sm text-danger mb-3">
          {page.problems.map((p, i) => <p key={i}>{p}</p>)}
        </div>
      )}

      {json ? (
        <div className="max-w-4xl">
          <Textarea
            ref={text}
            label={t('Stages (JSON)')}
            rows={24}
            dir="ltr"
            spellCheck={false}
            readOnly={!page.canEdit}
            value={json.text}
            error={json.bad ? t('These are not stages. It needs a "plugins" list, each with a "kind".') : undefined}
            onChange={(e) => page.typeJson(e.target.value)}
            className="[&_textarea]:font-mono"
          />
          <div className="flex gap-2 mt-3">
            {page.canEdit && <Button size="sm" variant="primary" onClick={page.useJson}>{t('Use this')}</Button>}
            <Button size="sm" onClick={page.closeJson}>{page.canEdit ? t('Cancel') : t('Close')}</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col md:flex-row gap-6 items-stretch md:items-start">
          <div ref={list} className={clsx('md:w-72 shrink-0', at === 'stage' && 'max-md:hidden')}>
            <h2 className={look.section}>{t('Stages')}</h2>
            <StageList page={page} />
            <p className="text-sm text-fg-muted mt-2">{t('The camera, the recording and the zones always come from the monitor.')}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {page.canEdit && (
                <Button size="sm" disabled={page.busy} onClick={() => setAdding(true)}>
                  <Plus size={12} aria-hidden />
                  {t('Add a stage')}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={page.busy} onClick={page.openJson}>{t('Show as JSON')}</Button>
            </div>
          </div>
          <div className={clsx('flex-1 min-w-0 max-w-4xl', at === 'list' && 'max-md:hidden')}>
            <Button size="sm" variant="ghost" className="md:hidden mb-3" onClick={page.showList}>
              <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
              {t('All stages')}
            </Button>
            {selected
              ? <StagePanel key={selected.stage.key} page={page} placed={selected} look={look} heading={heading} />
              : <p className="text-sm text-fg-muted">{t('Nothing is detected. Add a stage to start.')}</p>}
          </div>
        </div>
      )}

      <AddStageDialog
        isOpen={adding}
        onClose={() => setAdding(false)}
        infos={page.infos}
        obstacles={page.obstacles}
        onAdd={(kind) => { setAdding(false); page.add(kind); }}
      />
      <ConfirmDialog
        isOpen={page.asking}
        onClose={page.cancel}
        onConfirm={page.confirm}
        isLoading={page.busy}
        variant="warning"
        title={t('Save these stages')}
        confirmText={t('Save')}
        message={t("From now on this monitor runs exactly these stages. Until you go back to the default, its detection settings do nothing, and Analysing doesn't decide what it detects.")}
      />
      <BackToDefaultDialog state={page.backToDefault} />
    </>
  );
}
