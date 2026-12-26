import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import type { Monitor } from '@/types';
import { Checkbox } from '@/components/common/Checkbox';
import { reportedFps } from '@/features/zmnext/engine';
import { formatFps, type MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import { ZonesPicture } from '@/features/zones/ZonesPicture';
import { useZoneStreamState } from '@/features/zones/useZoneStreamState';
import type { MonitorZonesState } from '@/features/zones/useZonesListPage';
import { ZONE_TYPE_COLORS, zoneTypeLabel } from '@/features/zones/zoneTypes';
import { zoneArea, zoneOutOfBounds } from '@/features/zones/zoneArea';

/**
 * One monitor's zones: the camera with every zone drawn on it, its status
 * line, and the zone table beside it. The verbs belong to the page, which
 * shows one of these or one per monitor.
 */
export function ZonesSection({ monitor, frame, table, runtime, canEdit, onOpen, oneOfMany = false }: {
  monitor: Monitor;
  frame: { width: number; height: number };
  table: MonitorZonesState;
  runtime: MonitorRuntime | undefined;
  canEdit: boolean;
  onOpen: (zone: number | 'new') => void;
  oneOfMany?: boolean;
}) {
  const { t } = useTranslation();
  const [viewingFps, setViewingFps] = useState<number | null>(null);
  const state = useZoneStreamState(monitor.id, runtime, !oneOfMany);
  const captureFps = runtime ? reportedFps(monitor, runtime.captureFps) : null;
  const { zones, marked } = table;
  const hasFrame = frame.width > 0 && frame.height > 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_24rem] gap-3 items-start">
      <div className="min-w-0">
        <ZonesPicture
          monitor={monitor}
          frame={frame}
          zones={zones}
          onZoneClick={onOpen}
          canEditMonitor={canEdit}
          oneOfMany={oneOfMany}
          onViewingFps={setViewingFps}
        />
        <p className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-fg-dim" data-testid="zones-stream-status">
          {!oneOfMany && <span className="text-fg">{monitor.name}</span>}
          <span className="font-mono tabular-nums">{t('id {{id}}', { id: monitor.id })}</span>
          {state && <span>{state}</span>}
          {viewingFps != null && (
            <span className="font-mono tabular-nums" title={t('Viewing FPS')}>
              {t('View: {{fps}}', { fps: formatFps(viewingFps) })}
            </span>
          )}
          {captureFps != null && (
            <span className="font-mono tabular-nums" title={t('Capturing FPS')}>
              {formatFps(captureFps)}
            </span>
          )}
        </p>
      </div>

      <div className="rounded border border-border-subtle bg-surface overflow-hidden">
        {zones.length === 0 ? (
          <p className="p-4 text-center text-sm text-fg-dim">
            {table.zonesLoading
              ? t('Loading…')
              : canEdit ? t('No zones yet. Add one to start detecting motion.') : t('No zones yet.')}
          </p>
        ) : (
          <table className="w-full text-sm" aria-label={oneOfMany ? t('Zones of {{name}}', { name: monitor.name }) : t('Zones')}>
            <thead className="text-xs text-fg-dim border-b border-border-subtle">
              <tr>
                <th scope="col" className="text-start font-normal px-3 py-1.5">{t('Name')}</th>
                <th scope="col" className="text-start font-normal px-2 py-1.5">{t('Type')}</th>
                <th scope="col" className="text-end font-normal px-2 py-1.5">{t('Area')}</th>
                {canEdit && (
                  <th scope="col" className="px-3 py-1.5 w-8">
                    <span className="sr-only">{t('Mark')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {zones.map((z) => {
                const area = zoneArea(z, frame);
                const c = ZONE_TYPE_COLORS[z.type] ?? ZONE_TYPE_COLORS.Active;
                return (
                  <tr key={z.id} className="border-b border-border-subtle last:border-0 hover:bg-surface-2">
                    <td className="px-3 py-1.5">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: c.stroke }} aria-hidden />
                        <button type="button" onClick={() => onOpen(z.id)} className="text-fg hover:text-accent text-start">
                          {z.name}
                        </button>
                        {hasFrame && zoneOutOfBounds(z, frame) && (
                          <span
                            className="text-warn"
                            title={t('Zone coordinates extend beyond image dimensions ({{w}}x{{h}}). Points have been clamped.', { w: frame.width, h: frame.height })}
                          >
                            <AlertTriangle size={13} aria-label={t('Zone extends outside the frame')} />
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-fg-dim">{zoneTypeLabel(z.type, t)}</td>
                    <td className="px-2 py-1.5 text-end font-mono tabular-nums text-xs">
                      {area.px.toLocaleString()}
                      <span className="text-fg-dim">{' · '}{t('{{pct}}%', { pct: area.pct.toFixed(1) })}</span>
                    </td>
                    {canEdit && (
                      <td className="px-3 py-1.5">
                        <Checkbox
                          checked={marked.has(z.id)}
                          onChange={() => table.toggleMark(z.id)}
                          aria-label={t('Mark {{name}}', { name: z.name })}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
