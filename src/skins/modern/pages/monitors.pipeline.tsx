import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import type { PagePropsMap } from '@/skins/types';
import { PipelineEditor } from '@/features/zmnext/pipeline/PipelineEditor';
import { usePipelineActions } from '@/features/zmnext/pipeline/usePipelineActions';
import { usePipelineEditor } from '@/features/zmnext/pipeline/usePipelineEditor';
import { MODERN_LOOK } from '@/features/zmnext/schema/formLook';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/** A zm-next monitor's pipeline: the stages beside the open one's settings. */
export default function MonitorPipelinePage({ monitorId }: PagePropsMap['monitors.pipeline']) {
  const { t } = useTranslation();
  const page = usePipelineEditor(monitorId);
  const actions = usePipelineActions(page);
  useDocumentTitle(t('Stages'));

  return (
    <AppShell title={t('Stages')}>
      <main className="flex-1 min-h-0 min-w-0 flex flex-col">
        <div className="flex items-center gap-3 px-3 min-h-11 py-1 shrink-0 flex-wrap border-b border-border-subtle bg-surface text-sm">
          <nav aria-label={t('Breadcrumb')} className="flex items-center gap-2 min-w-0">
            <Link
              to="/monitors/$monitorId"
              params={{ monitorId: String(monitorId) }}
              className="inline-flex items-center gap-1 text-fg-dim hover:text-fg transition-colors truncate"
            >
              <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
              {page.monitor?.name ?? t('Monitor {{id}}', { id: monitorId })}
            </Link>
            <span className="text-fg-faint" aria-hidden>/</span>
            <Link to="/monitors/$monitorId/detection" params={{ monitorId: String(monitorId) }} className="text-fg-dim hover:text-fg transition-colors">
              {t('Detection')}
            </Link>
            <span className="text-fg-faint" aria-hidden>/</span>
            <span className="text-fg" aria-current="page">{t('Stages')}</span>
          </nav>
          <div className="ms-auto flex items-center gap-2">
            {actions.map((a) => (
              <Button key={a.key} size="sm" variant={a.primary ? 'primary' : 'secondary'} onClick={a.run} disabled={a.disabled}>
                {a.label}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-4">
          <QueryState isLoading={page.loading} isError={page.error != null} error={page.error} onRetry={page.refresh}>
            <PipelineEditor page={page} look={MODERN_LOOK} />
          </QueryState>
        </div>
      </main>
    </AppShell>
  );
}
