import { useTranslation } from 'react-i18next';
import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import type { Monitor } from '@/types';
import { usePerms } from '@/features/auth/usePerms';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import type { MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import { useAllZonesPage } from '@/features/zones/useAllZonesPage';
import { useMonitorZones } from '@/features/zones/useZonesListPage';
import { zoneViewDimensions } from '@/features/zones/useZonesPage';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import { ClassicHeader, ClassicPage } from '@/skins/classic/components';
import { ClassicZonesSection } from '@/skins/classic/components/ZonesSection';

/**
 * All zones — classic skin. Legacy `?view=zones` with no `mid`: every monitor
 * the user may view, each with its own picture, zone table and buttons.
 */
export default function ClassicAllZonesPage() {
  const { t } = useTranslation();
  const page = useAllZonesPage();
  const canGoBack = useCanGoBack();
  useDocumentTitle(t('Zones'));

  return (
    <AppShell title={t('Zones')}>
      <ClassicPage>
        <ClassicHeader backDisabled={!canGoBack} onRefresh={page.refetch} />
        <h2 className="text-base font-bold text-zinc-900 mb-2">{t('Zones')}</h2>
        <QueryState
          isLoading={page.isLoading}
          isError={page.isError}
          error={page.error}
          onRetry={page.refetch}
          empty={page.monitors.length === 0}
          emptyMessage={t('No monitors')}
        >
          <div className="space-y-6">
            {page.monitors.map((m) => (
              <MonitorSection
                key={m.id}
                monitor={m}
                runtime={page.runtimeOf(m.id)}
                onOpen={(zone) => page.openZone(m.id, zone)}
              />
            ))}
          </div>
        </QueryState>
      </ClassicPage>
    </AppShell>
  );
}

function MonitorSection({ monitor, runtime, onOpen }: {
  monitor: Monitor;
  runtime: MonitorRuntime | undefined;
  onOpen: (zone: number | 'new') => void;
}) {
  const { can } = usePerms();
  const frame = zoneViewDimensions(monitor);
  const table = useMonitorZones(monitor.id, frame);
  return (
    <section aria-label={monitor.name}>
      <QueryState isLoading={false} isError={table.zonesError} error={table.error} onRetry={table.refetch}>
        <ClassicZonesSection
          monitor={monitor}
          frame={frame}
          table={table}
          runtime={runtime}
          canEdit={can('monitors', 'Edit')}
          onOpen={onOpen}
          oneOfMany
        />
      </QueryState>
    </section>
  );
}
