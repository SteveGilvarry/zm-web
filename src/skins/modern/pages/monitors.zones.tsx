import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Lock, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { Panel } from '@/components/common/Panel';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import type { PagePropsMap } from '@/skins/types';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { usePerms } from '@/features/auth/usePerms';
import { ZoneEditor } from '@/features/zones/ZoneEditor';
import { UnmaskedZone } from '@/features/zmnext/pipeline/PrivacyNotice';
import { useIgnoredZoneSettings } from '@/features/zmnext/usePipeline';
import { useZonesListPage } from '@/features/zones/useZonesListPage';
import { zoneArea } from '@/features/zones/zoneArea';
import { zoneSettingRows } from '@/features/zones/zoneSettings';
import { ZonesSection } from '../components/ZonesSection';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/**
 * Zones — the modern skin.
 *
 * One line of chrome: the breadcrumb, the coverage reading and the verbs.
 * Under it, the camera with every zone drawn on it beside the zone table;
 * opening a zone (`?zid=`) swaps both for the polygon editor and the zone's
 * stored settings (docs/DESIGN.md).
 */
export default function MonitorZonesPage({ monitorId }: PagePropsMap['monitors.zones']) {
  const { t } = useTranslation();
  const page = useZonesListPage(monitorId);
  const { can } = usePerms();
  const canEdit = can('monitors', 'Edit');
  const { monitor, isLoading, view, hasDimensions, zones, marked } = page;
  useDocumentTitle(t('Zones'));
  const ignoredSettings = useIgnoredZoneSettings(monitor);

  // The zone whose settings the panel below the editor describes.
  const selectedZone = zones.find((z) => z.id === page.editing) ?? null;
  const editing = page.editing != null;

  return (
    <AppShell title={t('Zones')}>
      <main className="flex-1 min-h-0 min-w-0 flex flex-col">
        <div className="flex items-center gap-3 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface text-sm">
          <nav aria-label={t('Breadcrumb')} className="flex items-center gap-2 min-w-0">
            <Link
              to="/monitors/$monitorId"
              params={{ monitorId: String(monitorId) }}
              className="inline-flex items-center gap-1 text-fg-dim hover:text-fg transition-colors truncate"
            >
              <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
              {monitor?.name ?? t('Monitor {{id}}', { id: monitorId })}
            </Link>
            <span className="text-fg-faint" aria-hidden>/</span>
            {editing ? (
              <button type="button" onClick={page.closeEditor} className="text-fg-dim hover:text-fg">
                {t('Zones')}
              </button>
            ) : (
              <span className="text-fg" aria-current="page">{t('Zones')}</span>
            )}
            {editing && (
              <>
                <span className="text-fg-faint" aria-hidden>/</span>
                <span className="text-fg truncate" aria-current="page">
                  {page.editing === 'new' ? t('New zone') : selectedZone?.name ?? ''}
                </span>
              </>
            )}
          </nav>

          <span className="ms-auto text-xs font-mono tabular-nums text-fg-dim whitespace-nowrap" data-testid="zones-coverage">
            {t('{{count}} zone', { count: zones.length })}
            {zones.length > 0 && view && (
              <>
                {' · '}
                {t('{{pct}}% covered', {
                  // Measured from each polygon: the stored Zones.Area is in
                  // whichever unit the zone's coords are.
                  pct: Math.min(100, zones.reduce((sum, z) => sum + zoneArea(z, view).pct, 0)).toFixed(0),
                })}
              </>
            )}
          </span>
          {!editing && canEdit && (
            <>
              {marked.size > 0 && (
                <Button size="sm" variant="danger" onClick={page.deleteMarked} disabled={page.busy}>
                  <Trash2 size={12} aria-hidden />
                  {t('Delete marked ({{count}})', { count: marked.size })}
                </Button>
              )}
              <Button size="sm" variant="primary" onClick={() => page.openEditor('new')} disabled={!hasDimensions}>
                <Plus size={12} aria-hidden />
                {t('Add zone')}
              </Button>
            </>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-3 space-y-3">
          <QueryState
            isLoading={isLoading}
            isError={page.zonesError}
            error={page.error}
            onRetry={page.refetch}
            empty={!!monitor && !hasDimensions}
            emptyMessage={t('Monitor dimensions unavailable — zones require a captured frame.')}
          >
            {monitor && view && !editing && (
              <ZonesSection
                monitor={monitor}
                frame={view}
                table={page}
                runtime={page.runtime}
                canEdit={canEdit}
                onOpen={page.openEditor}
              />
            )}

            {monitor && view && editing && (
              <>
                <RequirePerm feature="monitors" level="Edit" fallback="message">
                  <div dir="ltr">
                    <ZoneEditor
                      monitorId={monitor.id}
                      width={view.width}
                      height={view.height}
                      openZoneId={page.editing}
                      onSelectionChange={(id) => (id == null ? page.closeEditor() : page.openEditor(id))}
                      defaultPlayer={monitor.default_player}
                      orientation={monitor.orientation}
                      ignored={ignoredSettings}
                      typeNote={(type) => <UnmaskedZone monitor={monitor} type={type} />}
                    />
                  </div>
                </RequirePerm>

                {selectedZone && (
                  <Panel
                    title={t('Stored settings')}
                    icon={<Lock size={16} />}
                    action={<span className="text-xs text-fg-dim">{selectedZone.name}</span>}
                  >
                    <p className="text-xs text-fg-dim mb-3">
                      {t('The zone as the backend has it — the form beside the canvas is what changes it.')}
                    </p>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8" data-testid="zone-stored-settings">
                      {zoneSettingRows(selectedZone, t, ignoredSettings).map((row) => (
                        <div
                          key={row.key}
                          className="flex items-baseline justify-between gap-3 py-1.5 border-b border-border-subtle"
                        >
                          <dt className="text-xs text-fg-dim">{row.label}</dt>
                          <dd className="flex items-center gap-2 text-xs font-mono tabular-nums text-fg text-end">
                            {row.swatch && (
                              <span
                                data-testid="zone-alarm-swatch"
                                className="inline-block w-3 h-3 rounded-sm border border-border-subtle"
                                style={{ backgroundColor: row.swatch }}
                                aria-hidden
                              />
                            )}
                            {row.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </Panel>
                )}
              </>
            )}
          </QueryState>
        </div>
      </main>
    </AppShell>
  );
}
