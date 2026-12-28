import { useTranslation } from 'react-i18next';
import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import type { PagePropsMap } from '@/skins/types';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { PipelineEditor } from '@/features/zmnext/pipeline/PipelineEditor';
import { usePipelineActions } from '@/features/zmnext/pipeline/usePipelineActions';
import { usePipelineEditor } from '@/features/zmnext/pipeline/usePipelineEditor';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import { ClassicButton } from '../components/Button';
import { classicLook } from '../components/formLook';
import { ClassicHeader, ClassicPage } from '../components/Page';

/** A zm-next monitor's pipeline. Legacy has no such page, so it borrows the monitor editor's rows and buttons. */
export default function ClassicMonitorPipelinePage({ monitorId }: PagePropsMap['monitors.pipeline']) {
  const { t } = useTranslation();
  const page = usePipelineEditor(monitorId);
  const actions = usePipelineActions(page);
  const canGoBack = useCanGoBack();
  useDocumentTitle(t('Pipeline'));

  return (
    <AppShell title={t('Pipeline')}>
      <ClassicPage>
        <ClassicHeader
          title={t('Monitor {{name}} - Pipeline', { name: page.monitor?.name ?? monitorId })}
          backDisabled={!canGoBack}
          onRefresh={page.refresh}
          end={actions.map((a) => (
            <ClassicButton key={a.key} tone={a.primary ? 'primary' : 'default'} onClick={a.run} disabled={a.disabled}>
              {a.label}
            </ClassicButton>
          ))}
        />
        <QueryState isLoading={page.loading} isError={page.error != null} error={page.error} onRetry={page.refresh}>
          <PipelineEditor page={page} look={classicLook} />
        </QueryState>
      </ClassicPage>
    </AppShell>
  );
}
