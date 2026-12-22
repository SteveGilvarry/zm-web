import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import type { Monitor } from '@/types';
import { usePerms } from '@/features/auth/usePerms';
import type { MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import { useAllZonesPage } from '@/features/zones/useAllZonesPage';
import { useMonitorZones } from '@/features/zones/useZonesListPage';
import { zoneViewDimensions } from '@/features/zones/useZonesPage';
import { ZonesSection } from '../components/ZonesSection';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/**
 * All zones — the modern skin: every monitor's picture and zone table in one
 * scrolling column, under one line of chrome (docs/DESIGN.md). A zone opens
 * in the editor on its own monitor's page.
 */
export default function AllZonesPage() {
  const { t } = useTranslation();
  const page = useAllZonesPage();
  useDocumentTitle(t('Zones'));

  return (
    <AppShell title={t('Zones')}>
      <main className="flex-1 min-h-0 min-w-0 flex flex-col">
        <div className="flex items-center gap-3 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface text-sm">
          <span className="text-fg-dim">{t('{{count}} monitor', { count: page.monitors.length })}</span>
          <Button size="sm" className="ms-auto" onClick={page.refetch}>
            <RefreshCw size={12} aria-hidden />
            {t('Refresh')}
          </Button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-3">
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
        </div>
      </main>
    </AppShell>
  );
}

function MonitorSection({ monitor, runtime, onOpen }: {
  monitor: Monitor;
  runtime: MonitorRuntime | undefined;
  onOpen: (zone: number | 'new') => void;
}) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const canEdit = can('monitors', 'Edit');
  const frame = zoneViewDimensions(monitor);
  const table = useMonitorZones(monitor.id, frame);
  return (
    <section aria-label={monitor.name} className="space-y-1.5">
      <div className="flex items-center gap-2 min-h-7">
        <h2 className="text-sm font-medium min-w-0 truncate">
          <Link
            to="/monitors/$monitorId/zones"
            params={{ monitorId: String(monitor.id) }}
            className="text-fg hover:text-accent"
          >
            {monitor.name}
          </Link>
        </h2>
        {canEdit && (
          <div className="ms-auto flex items-center gap-2">
            {table.marked.size > 0 && (
              <Button size="sm" variant="danger" onClick={table.deleteMarked} disabled={table.busy}>
                <Trash2 size={12} aria-hidden />
                {t('Delete marked ({{count}})', { count: table.marked.size })}
              </Button>
            )}
            <Button size="sm" onClick={() => onOpen('new')} disabled={!frame.width || !frame.height}>
              <Plus size={12} aria-hidden />
              {t('Add zone')}
            </Button>
          </div>
        )}
      </div>
      <QueryState isLoading={false} isError={table.zonesError} error={table.error} onRetry={table.refetch}>
        <ZonesSection
          monitor={monitor}
          frame={frame}
          table={table}
          runtime={runtime}
          canEdit={canEdit}
          onOpen={onOpen}
          oneOfMany
        />
      </QueryState>
    </section>
  );
}
