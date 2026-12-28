import { useTranslation } from 'react-i18next';
import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import type { PagePropsMap } from '@/skins/types';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { DetectionPage } from '@/features/zmnext/detection/DetectionPage';
import { useDetectionPage } from '@/features/zmnext/detection/useDetectionPage';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import { ClassicButton } from '../components/Button';
import { classicLook } from '../components/formLook';
import { ClassicHeader, ClassicPage } from '../components/Page';

/** What a zm-next monitor detects. Legacy has no such page, so it borrows the monitor editor's rows and buttons. */
export default function ClassicMonitorDetectionPage({ monitorId }: PagePropsMap['monitors.detection']) {
  const { t } = useTranslation();
  const page = useDetectionPage(monitorId);
  const canGoBack = useCanGoBack();
  useDocumentTitle(t('Detection'));

  return (
    <AppShell title={t('Detection')}>
      <ClassicPage>
        <ClassicHeader
          title={t('Monitor {{name}} - Detection', { name: page.monitor?.name ?? monitorId })}
          backDisabled={!canGoBack}
          onRefresh={page.refresh}
          end={page.canSave && (
            <>
              <ClassicButton onClick={page.reset} disabled={!page.changed || page.busy}>{t('Reset')}</ClassicButton>
              <ClassicButton tone="primary" onClick={page.save} disabled={!page.changed || page.busy}>{t('Save')}</ClassicButton>
            </>
          )}
        />
        <QueryState isLoading={page.loading} isError={page.error != null} error={page.error} onRetry={page.refresh}>
          <DetectionPage page={page} look={classicLook} />
        </QueryState>
      </ClassicPage>
    </AppShell>
  );
}
