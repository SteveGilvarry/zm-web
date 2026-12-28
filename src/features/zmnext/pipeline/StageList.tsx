import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { cannotRead, type Placed } from './stages';
import type { PipelineEditorState } from './usePipelineEditor';

/** The stages from the camera down, each list inside the stage that feeds it. */
export function StageList({ page }: { page: PipelineEditorState }) {
  const { t } = useTranslation();
  const { monitor } = page;
  return (
    <ul aria-label={t('Stages')} className="text-sm">
      <li>
        <FixedStage name={t('Camera')} note={monitor?.name} />
        <ul className="ps-4">
          <Below page={page} parent={null} />
          {monitor?.recording !== 'None' && (
            <li><FixedStage name={t('Recording')} note={t("From the monitor's settings")} inner /></li>
          )}
        </ul>
      </li>
    </ul>
  );
}

function Below({ page, parent }: { page: PipelineEditorState; parent: Placed | null }) {
  return page.placed.filter((p) => (p.parent?.key ?? null) === (parent?.stage.key ?? null)).map((p) => (
    <li key={p.stage.key}>
      <StageButton page={page} placed={p} />
      {p.stage.children.length > 0 && <ul className="ps-4"><Below page={page} parent={p} /></ul>}
    </li>
  ));
}

function StageButton({ page, placed }: { page: PipelineEditorState; placed: Placed }) {
  const { t } = useTranslation();
  const { stage } = placed;
  const label = t(page.infos.get(stage.kind)?.label ?? stage.kind);
  const bad = page.errors[stage.key] != null || cannotRead(placed, page.infos);
  const open = page.selected?.stage.key === stage.key;
  return (
    <button
      type="button"
      aria-current={open ? 'true' : undefined}
      onClick={() => page.select(stage.key)}
      className={clsx(
        'w-full flex items-center gap-2 text-start px-2 py-1.5 border-s-2 transition-colors',
        // On a phone the list stands alone, so none of it is the open one.
        open ? 'border-accent md:bg-accent/10 text-accent' : 'border-border-subtle text-fg hover:bg-surface-2',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {stage.id && stage.id !== label && <span className="block truncate text-xs text-fg-dim">{stage.id}</span>}
      </span>
      {bad ? <AlertCircle size={14} className="text-danger shrink-0" aria-label={t('Has a problem')} />
        : page.notes[stage.key]?.length > 0 && <AlertTriangle size={14} className="text-warn shrink-0" aria-label={t('Has a warning')} />}
    </button>
  );
}

/** A part zm-api adds itself: shown for the whole picture, not to be changed. */
function FixedStage({ name, note, inner }: { name: string; note?: string; inner?: boolean }) {
  return (
    <span className={clsx('block text-fg-muted', inner ? 'border-s-2 border-border-subtle px-2 py-1.5' : 'pb-1.5')}>
      {name}
      {note && <span className="block text-xs text-fg-dim">{note}</span>}
    </span>
  );
}
