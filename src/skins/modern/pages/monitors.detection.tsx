import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import type { PagePropsMap } from '@/skins/types';
import { DetectionPage } from '@/features/zmnext/detection/DetectionPage';
import { useDetectionPage } from '@/features/zmnext/detection/useDetectionPage';
import { MODERN_LOOK } from '@/features/zmnext/schema/formLook';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/** What a zm-next monitor detects: its picture beside what it looks for, where, and when it records. */
export default function MonitorDetectionPage({ monitorId }: PagePropsMap['monitors.detection']) {
  const { t } = useTranslation();
  const page = useDetectionPage(monitorId);
  useDocumentTitle(t('Detection'));

  return (
    <AppShell title={t('Detection')}>
      <main className="flex-1 min-h-0 min-w-0 flex flex-col">
        <div className="flex items-center gap-3 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface text-sm">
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
            <span className="text-fg" aria-current="page">{t('Detection')}</span>
          </nav>
          {page.canSave && (
            <div className="ms-auto flex items-center gap-2">
              <Button size="sm" onClick={page.reset} disabled={!page.changed || page.busy}>{t('Reset')}</Button>
              <Button size="sm" variant="primary" onClick={page.save} disabled={!page.changed || page.busy}>{t('Save')}</Button>
            </div>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-4">
          <QueryState isLoading={page.loading} isError={page.error != null} error={page.error} onRetry={page.refresh}>
            <DetectionPage page={page} look={MODERN_LOOK} />
          </QueryState>
        </div>
      </main>
    </AppShell>
  );
}
