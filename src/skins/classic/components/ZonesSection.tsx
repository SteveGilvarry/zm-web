import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, PlusCircle, Trash2 } from 'lucide-react';
import type { Monitor } from '@/types';
import { cannotEditReason } from '@/features/auth/cannotEdit';
import { formatFpsLegacy, type MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import { ZonesPicture } from '@/features/zones/ZonesPicture';
import { useZoneStreamState } from '@/features/zones/useZoneStreamState';
import type { MonitorZonesState } from '@/features/zones/useZonesListPage';
import { zoneTypeLabel } from '@/features/zones/zoneTypes';
import { zoneArea, zoneOutOfBounds } from '@/features/zones/zoneArea';
import { ClassicButton, ClassicTable, ClassicTd, ClassicTh, ClassicThead } from '.';

/**
 * Legacy's `.monitorStatus` line under the stream (`Monitor.php:1255-1270`):
 * the state, viewing fps and capture fps, then the name. Stills have no
 * viewing rate, so that reading is left out for them, as legacy hides it.
 */
export function ClassicZoneStreamStatus({ monitor, runtime, viewingFps, live = false }: {
  monitor: Monitor;
  runtime: MonitorRuntime | undefined;
  viewingFps: number | null;
  /** Poll the alarm state; see `useZoneStreamState`. */
  live?: boolean;
}) {
  const { t } = useTranslation();
  const state = useZoneStreamState(monitor.id, runtime, live);
  return (
    <p className="text-sm text-zinc-700 mt-1 flex flex-wrap gap-x-3" data-testid="zones-stream-status">
      {state && <span>{t('State')}:{state}</span>}
      {viewingFps != null && <span title={t('Viewing FPS')}>{formatFpsLegacy(viewingFps)}</span>}
      {runtime && <span title={t('Capturing FPS')}>{formatFpsLegacy(runtime.captureFpsRaw)}</span>}
      <span>{t('{{name}} (id={{id}})', { name: monitor.name, id: monitor.id })}</span>
    </p>
  );
}

/**
 * One monitor on legacy's `?view=zones`: its picture with the zones drawn on
 * it, and the Name / Type / Area / Mark table with Add New Zone and Delete
 * under it. The page shows one of these, or one per monitor.
 */
export function ClassicZonesSection({ monitor, frame, table, runtime, canEdit, onOpen, oneOfMany = false }: {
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
  const { zones, marked } = table;
  const hasFrame = frame.width > 0 && frame.height > 0;

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-start">
      <div className="flex-1 min-w-0 w-full">
        <ZonesPicture
          monitor={monitor}
          frame={frame}
          zones={zones}
          onZoneClick={onOpen}
          canEditMonitor={canEdit}
          oneOfMany={oneOfMany}
          onViewingFps={setViewingFps}
        />
        <ClassicZoneStreamStatus monitor={monitor} runtime={runtime} viewingFps={viewingFps} live={!oneOfMany} />
      </div>

      <div className="w-full lg:w-[36rem] shrink-0">
        <ClassicTable aria-label={oneOfMany ? t('Zones of {{name}}', { name: monitor.name }) : t('Zones')}>
          <ClassicThead>
            <tr>
              <ClassicTh>{t('Name')}</ClassicTh>
              <ClassicTh>{t('Type')}</ClassicTh>
              <ClassicTh>{t('Area (px/%)')}</ClassicTh>
              <ClassicTh className="text-center">{t('Mark')}</ClassicTh>
            </tr>
          </ClassicThead>
          <tbody>
            {zones.length === 0 && !table.zonesLoading && (
              <tr><ClassicTd colSpan={4} className="text-center text-zinc-500">{t('No zones defined')}</ClassicTd></tr>
            )}
            {zones.map((z) => {
              const area = zoneArea(z, frame);
              return (
                <tr key={z.id}>
                  <ClassicTd>
                    <button type="button" onClick={() => onOpen(z.id)} className="text-[#337ab7] hover:underline">
                      {z.name}
                    </button>
                    {hasFrame && zoneOutOfBounds(z, frame) && (
                      <span
                        className="ms-1.5 inline-flex align-middle text-amber-500"
                        title={t('Zone coordinates extend beyond image dimensions ({{w}}x{{h}}). Points have been clamped.', { w: frame.width, h: frame.height })}
                      >
                        <AlertTriangle size={14} aria-label={t('Zone extends outside the frame')} />
                      </span>
                    )}
                  </ClassicTd>
                  <ClassicTd>{zoneTypeLabel(z.type, t)}</ClassicTd>
                  {/* `intval()` and `%.2f`: no thousands separators. */}
                  <ClassicTd className="tabular-nums">{area.px} / {area.pct.toFixed(2)}</ClassicTd>
                  <ClassicTd className="text-center">
                    <input
                      type="checkbox"
                      checked={marked.has(z.id)}
                      onChange={() => table.toggleMark(z.id)}
                      disabled={!canEdit}
                      aria-label={t('Mark {{name}}', { name: z.name })}
                    />
                  </ClassicTd>
                </tr>
              );
            })}
          </tbody>
        </ClassicTable>
        {/* zones.php:136-139 (#8292): shown to everyone, disabled without
            Monitors edit. Legacy's bare <button>s take the blue button colour
            (skin.css `button { background-color: var(--colorBackgroundButtons) }`). */}
        <div className="flex justify-end gap-2 mt-2">
          <ClassicButton
            tone="primary"
            icon={<PlusCircle size={14} />}
            onClick={() => onOpen('new')}
            disabled={!hasFrame}
            disabledReason={canEdit ? undefined : cannotEditReason(t, t('Add New Zone'), t('Monitors'))}
          >
            {t('Add New Zone')}
          </ClassicButton>
          {/* Legacy deletes at once; the confirm is kept on purpose. */}
          <ClassicButton
            tone="primary"
            icon={<Trash2 size={14} />}
            onClick={table.deleteMarked}
            disabled={marked.size === 0 || table.busy}
            disabledReason={canEdit ? undefined : cannotEditReason(t, t('Delete'), t('Monitors'))}
          >
            {t('Delete')}
          </ClassicButton>
        </div>
      </div>
    </div>
  );
}
