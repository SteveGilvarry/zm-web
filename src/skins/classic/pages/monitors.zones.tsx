import { useRef, useState } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { Download, Image as ImageIcon, Reply, RotateCcw, Save, Scan, Trash2, Undo2, X } from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import type { PagePropsMap } from '@/skins/types';
import type { Monitor } from '@/types';
import { usePerms } from '@/features/auth/usePerms';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import type { MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import { useZonesListPage } from '@/features/zones/useZonesListPage';
import { CHECK_METHODS, alarmToHex, useZoneEditor, type ZoneAreaField, type ZoneNumField } from '@/features/zones/useZoneEditor';
import { useObjectSizeTool, type ObjectSizeToolState } from '@/features/zones/useObjectSizeTool';
import { useZonePlayer, type ZonePlayer } from '@/features/zones/useZonePlayer';
import { UnmaskedZone } from '@/features/zmnext/pipeline/PrivacyNotice';
import { useIgnoredZoneSettings, useIgnoresPrivacy } from '@/features/zmnext/usePipeline';
import { ZoneCanvas } from '@/features/zones/ZoneCanvas';
import { ZoneLiveView } from '@/features/zones/ZoneLiveView';
import { AreaPair, FilterSizeInput, PointTable } from '@/features/zones/ZoneFormParts';
import { ZONE_TYPE_ORDER, zoneTypeLabel, zoneTypeTooltip } from '@/features/zones/zoneTypes';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import type { ButtonHTMLAttributes } from 'react';
import {
  ClassicButton, ClassicHeader, ClassicPage, ClassicSelect, classicButtonClass, classicInputClass,
} from '@/skins/classic/components';
import { ClassicZonesSection, ClassicZoneStreamStatus } from '@/skins/classic/components/ZonesSection';

/**
 * zone.css's colour per zone type, bold, on the options and the closed select.
 * Legacy's red, orange and grey fall short of 4.5:1 on white, so those three
 * are a darker shade of the same hue.
 */
const TYPE_COLOUR: Record<string, string> = {
  Active: '#c9302c', Inclusive: '#b35300', Exclusive: '#9b59b6',
  Preclusive: '#337ab7', Inactive: '#5f6c6d', Privacy: '#222222',
};
const typeStyle = (type: string) => ({ color: TYPE_COLOUR[type], fontWeight: 'bold' });

/**
 * Legacy's square icon buttons (`btn btn-normal`, `fa-save` etc.): grey,
 * turning primary while the tool they arm is on. The label is the tooltip.
 */
function ToolButton({ active = false, tone, className, children, 'aria-label': label, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; tone?: 'danger'; 'aria-label': string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={classicButtonClass(tone ?? (active ? 'primary' : 'default'), 'md', clsx('w-9 h-8 px-0', className))}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * Zones — classic skin. Legacy `?view=zones&mid=`: the camera with every
 * zone's polygon, the Name / Type / Area / Mark table with Add New Zone and
 * Delete under it. A zone opened from the table or the picture is legacy's
 * separate `?view=zone&mid=&zid=` page (`?zid=` here).
 */
export default function ClassicMonitorZonesPage({ monitorId }: PagePropsMap['monitors.zones']) {
  const { t } = useTranslation();
  const page = useZonesListPage(monitorId);
  const canGoBack = useCanGoBack();
  const { can } = usePerms();
  const canEdit = can('monitors', 'Edit');
  const { monitor, view } = page;
  useDocumentTitle(page.editing != null ? t('Zone') : t('Zones'));

  if (page.editing != null && monitor && view && page.hasDimensions) {
    return (
      <AppShell title={t('Zone')}>
        <ClassicPage>
          <ClassicZoneView
            key={String(page.editing)}
            monitor={monitor}
            frame={view}
            zoneId={page.editing}
            runtime={page.runtime}
            canEdit={canEdit}
            canGoBack={canGoBack}
            onClose={page.closeEditor}
            onSelect={page.openEditor}
          />
        </ClassicPage>
      </AppShell>
    );
  }

  const frame = view ?? { width: 0, height: 0 };

  return (
    <AppShell title={t('Zones')}>
      <ClassicPage>
        <ClassicHeader backDisabled={!canGoBack} onRefresh={page.refetch} />
        <h2 className="text-base font-bold text-zinc-900 mb-2">{t('Zones')}</h2>
        <QueryState
          isLoading={page.isLoading}
          isError={page.zonesError}
          error={page.error}
          onRetry={page.refetch}
          empty={!monitor}
          emptyMessage={t('Monitor not found')}
        >
          {monitor && (
            <ClassicZonesSection
              monitor={monitor}
              frame={frame}
              table={page}
              runtime={page.runtime}
              canEdit={canEdit}
              onOpen={page.openEditor}
            />
          )}
        </QueryState>
      </ClassicPage>
    </AppShell>
  );
}

/**
 * Legacy `?view=zone&mid=&zid=` (`views/zone.php`): Back / Refresh, then
 * Save / Undo / Reset / Cancel; "Monitor X - Zone Y"; the stream with the polygon
 * and its tool buttons and Player select; the settings table, the rectangle
 * measurement table and the two-column point table.
 */
function ClassicZoneView({ monitor, frame, zoneId, runtime, canEdit, canGoBack, onClose, onSelect }: {
  monitor: Monitor;
  frame: { width: number; height: number };
  zoneId: number | 'new';
  runtime: MonitorRuntime | undefined;
  canEdit: boolean;
  canGoBack: boolean;
  onClose: () => void;
  onSelect: (id: number | 'new') => void;
}) {
  const { t } = useTranslation();
  const editor = useZoneEditor({
    monitorId: monitor.id,
    width: frame.width,
    height: frame.height,
    openZoneId: zoneId,
    onSelectionChange: (id) => (id == null ? onClose() : onSelect(id)),
    ignored: useIgnoredZoneSettings(monitor),
    // Legacy alerts (`zone.js:522`).
    notifyPrivacyRestart: (message) => window.alert(message),
    // `validateForm`'s `alert(errors.join("\n"))`.
    notifyErrors: (message) => window.alert(message),
  });
  const tool = useObjectSizeTool(editor);
  const player = useZonePlayer(monitor.default_player);
  const [viewingFps, setViewingFps] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const { draft, enabled } = editor;
  const input = clsx(classicInputClass, 'w-20 tabular-nums disabled:bg-zinc-100 disabled:text-zinc-400');
  const changed = (f: string) => tool.changed.has(f);
  // On zm-next's own pipeline only the lower pixel threshold means anything.
  const limited = editor.ignored.size > 0;
  const unmasked = useIgnoresPrivacy(monitor);
  const detects = draft != null && draft.type !== 'Inactive' && draft.type !== 'Privacy';

  const end = (
    <>
      <ToolButton
        aria-label={t('Save')}
        onClick={editor.save}
        disabled={!canEdit || !draft || editor.saving || draft.points.length < 3 || !draft.name.trim()}
      >
        <Save size={16} aria-hidden />
      </ToolButton>
      <ToolButton aria-label={t('Undo')} onClick={editor.undo} disabled={!editor.canUndo}>
        <Reply size={16} aria-hidden />
      </ToolButton>
      <ToolButton aria-label={t('Reset')} onClick={editor.reset} disabled={!editor.dirty}>
        <RotateCcw size={16} aria-hidden />
      </ToolButton>
      <ToolButton aria-label={t('Cancel')} onClick={editor.cancel}>
        <X size={16} aria-hidden />
      </ToolButton>
    </>
  );

  const numInput = (field: ZoneNumField, label: string, max?: number) => (
    <input
      type="number"
      min={0}
      max={max}
      value={draft?.nums[field] ?? ''}
      disabled={!enabled?.[field]}
      aria-label={label}
      onChange={(e) => editor.setNum(field, e.target.value)}
      className={clsx(input, changed(field) && 'ring-1 ring-green-600')}
    />
  );
  const areaRow = (label: string, min: ZoneAreaField, max: ZoneAreaField) => (
    <tr>
      <th scope="row" className="text-start font-semibold pe-2 py-1 align-top">{label}</th>
      <td className="py-1 pe-2">
        <AreaPair editor={editor} field={min} label={t('{{label}} (min)', { label })} inputClassName={input} changed={changed(min)} />
      </td>
      <td className="py-1">
        <AreaPair editor={editor} field={max} label={t('{{label}} (max)', { label })} inputClassName={input} changed={changed(max)} />
      </td>
    </tr>
  );

  return (
    <>
      <ClassicHeader
        backDisabled={!canGoBack}
        onRefresh={editor.refresh}
        end={end}
      />
      <h2 className="text-base font-bold text-zinc-900 mb-2">
        {t('Monitor {{monitor}} - Zone {{zone}}', { monitor: monitor.name, zone: draft?.name ?? '' })}
      </h2>
      {!draft ? (
        <p className="text-sm text-zinc-600">{editor.zonesLoading ? t('Loading…') : t('Zone not found')}</p>
      ) : (
        <div className="flex flex-col xl:flex-row gap-4 items-start">
          <div className="flex-1 min-w-0 w-full">
            <ZoneCanvas
              monitorWidth={frame.width}
              monitorHeight={frame.height}
              background={
                <ZoneLiveView
                  monitorId={monitor.id}
                  player={player.resolved}
                  stillUrl={tool.stillShown ? tool.stillUrl : null}
                  frame={frame}
                  orientation={monitor.orientation}
                  onViewingFps={setViewingFps}
                />
              }
              otherZones={editor.zones.filter((z) => z.id !== draft.id)}
              draft={draft}
              onDraftPointsChange={editor.setPoints}
              selectedPoint={editor.selectedPoint}
              onSelectPoint={editor.selectPoint}
              measure={tool}
            />
            <ClassicZoneStreamStatus monitor={monitor} runtime={runtime} viewingFps={viewingFps} live />
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {!limited && (<>
              <ToolButton
                aria-label={tool.stillShown ? t('Go back to the live view') : t('Measure against a still image instead of the live view')}
                aria-pressed={tool.stillShown}
                active={tool.stillShown}
                onClick={() => {
                  if (!tool.stillUrl) fileRef.current?.click();
                  else tool.setStillShown(!tool.stillShown);
                }}
              >
                <ImageIcon size={16} aria-hidden />
              </ToolButton>
              {tool.stillShown && (
                <ClassicButton size="sm" onClick={() => fileRef.current?.click()}>{t('Replace this image')}</ClassicButton>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                data-testid="zone-still-file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) tool.loadStill(file);
                }}
              />
              <ToolButton
                aria-label={t('Drag a box around the smallest object that should trigger an alarm, or type its size below')}
                aria-pressed={tool.armed}
                active={tool.armed}
                onClick={tool.toggleArmed}
              >
                <Scan size={16} aria-hidden />
              </ToolButton>
              {tool.canUndo && (
                <ToolButton aria-label={t('Undo the last object measurement')} onClick={tool.undo}>
                  <Undo2 size={16} aria-hidden />
                </ToolButton>
              )}
              </>)}
              <ClassicSelect
                className="ms-auto"
                label={t('Player')}
                value={player.player}
                onChange={(v) => player.setPlayer(v as ZonePlayer)}
                options={player.options}
              />
            </div>
            {tool.message && <p role="alert" className="text-sm text-amber-700 mt-1">{tool.message}</p>}
          </div>

          <div className="w-full xl:w-[38rem] shrink-0 text-sm text-zinc-900">
            <table className="w-full" aria-label={t('Zone settings')}>
              <tbody>
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Name')}</th>
                  <td colSpan={2} className="py-1">
                    <input
                      aria-label={t('Name')}
                      value={draft.name}
                      onChange={(e) => editor.setDraft({ ...draft, name: e.target.value })}
                      className={clsx(classicInputClass, 'w-full')}
                    />
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Type')}</th>
                  <td colSpan={2} className="py-1">
                    <select
                      aria-label={t('Type')}
                      value={draft.type}
                      onChange={(e) => editor.setDraft({ ...draft, type: e.target.value })}
                      title={zoneTypeTooltip(draft.type, t)}
                      style={typeStyle(draft.type)}
                      className={classicInputClass}
                    >
                      {ZONE_TYPE_ORDER.map((type) => (
                        <option key={type} value={type} title={zoneTypeTooltip(type, t)} style={typeStyle(type)}>
                          {zoneTypeLabel(type, t)}
                        </option>
                      ))}
                    </select>
                    {unmasked && draft.type === 'Privacy' && <UnmaskedZone monitorId={monitor.id} />}
                  </td>
                </tr>
                {!limited && (<>
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Preset')}</th>
                  <td colSpan={2} className="py-1">
                    <div className="flex items-center gap-1">
                      <select
                        aria-label={t('Preset')}
                        value={editor.preset?.id ?? ''}
                        disabled={!detects}
                        onChange={(e) => editor.choosePreset(e.target.value ? Number(e.target.value) : null)}
                        className={clsx(classicInputClass, 'me-auto')}
                      >
                        <option value="">{t('Choose Preset')}</option>
                        {editor.presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <ToolButton
                        aria-label={t('Apply selected preset values to the zone')}
                        onClick={editor.applyPreset}
                        disabled={!detects || !editor.preset}
                      >
                        <Download size={14} aria-hidden />
                      </ToolButton>
                      <ToolButton
                        aria-label={t('Save current zone detection settings as a preset')}
                        onClick={editor.savePreset}
                        disabled={!detects || editor.presetBusy}
                      >
                        <Save size={14} aria-hidden />
                      </ToolButton>
                      {editor.canDeletePreset && (
                        <ToolButton
                          tone="danger"
                          aria-label={t('Delete selected user preset')}
                          onClick={editor.removePreset}
                          disabled={editor.presetBusy}
                        >
                          <Trash2 size={14} aria-hidden />
                        </ToolButton>
                      )}
                    </div>
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Alarm Colour (Red/Green/Blue)')}</th>
                  <td colSpan={2} className="py-1">
                    <span className="inline-flex items-center gap-1">
                      <input
                        type="color"
                        aria-label={t('Alarm Colour')}
                        value={alarmToHex(draft.alarm)}
                        disabled={!enabled?.alarm_rgb}
                        onChange={(e) => editor.setAlarmHex(e.target.value)}
                        className="h-6 w-10"
                      />
                      {(['r', 'g', 'b'] as const).map((ch, i) => (
                        <span key={ch} className="inline-flex items-center gap-1">
                          {i > 0 && '/'}
                          <input
                            type="number"
                            min={0}
                            max={255}
                            aria-label={ch === 'r' ? t('Red') : ch === 'g' ? t('Green') : t('Blue')}
                            value={draft.alarm[ch]}
                            disabled={!enabled?.alarm_rgb}
                            onChange={(e) => editor.setAlarmChannel(ch, e.target.value)}
                            className={clsx(classicInputClass, 'w-16 disabled:bg-zinc-100 disabled:text-zinc-400')}
                          />
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Alarm Check Method')}</th>
                  <td colSpan={2} className="py-1">
                    <select
                      aria-label={t('Check Method')}
                      value={draft.checkMethod}
                      disabled={!enabled?.check_method}
                      onChange={(e) => editor.setDraft({ ...draft, checkMethod: e.target.value })}
                      className={clsx(classicInputClass, changed('check_method') && 'ring-1 ring-green-600')}
                    >
                      {/* Legacy prints the enum values as they are. */}
                      {CHECK_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </td>
                </tr>
                </>)}
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{limited ? t('Min Pixel Threshold (0-255)') : t('Min/Max Pixel Threshold (0-255)')}</th>
                  <td className="py-1 pe-2">{numInput('min_pixel_threshold', limited ? t('Min Pixel Threshold') : t('Min/Max Pixel Threshold (min)'), 255)}</td>
                  <td className="py-1">{!limited && numInput('max_pixel_threshold', t('Min/Max Pixel Threshold (max)'), 255)}</td>
                </tr>
                {!limited && (
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Filter Width/Height (pixels)')}</th>
                  <td className="py-1 pe-2">
                    <FilterSizeInput editor={editor} field="filter_x" label={t('Filter width')} className={input} changed={changed('filter_x')} />
                  </td>
                  <td className="py-1">
                    <FilterSizeInput editor={editor} field="filter_y" label={t('Filter height')} className={input} changed={changed('filter_y')} />
                  </td>
                </tr>
                )}
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Zone Area')}</th>
                  <td className="py-1 pe-2 tabular-nums" data-testid="zone-area-percent">{t('{{pct}}%', { pct: Math.round(editor.zonePct) })}</td>
                  <td className="py-1 tabular-nums" data-testid="zone-area-pixels">{t('{{px}} px', { px: editor.zonePx })}</td>
                </tr>
                {!limited && (<>
                {areaRow(t('Min/Max Alarmed Area'), 'min_alarm_pixels', 'max_alarm_pixels')}
                {areaRow(t('Min/Max Filtered Area'), 'min_filter_pixels', 'max_filter_pixels')}
                {areaRow(t('Min/Max Blob Area'), 'min_blob_pixels', 'max_blob_pixels')}
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Min/Max Blobs')}</th>
                  <td className="py-1 pe-2">{numInput('min_blobs', t('Min/Max Blobs (min)'))}</td>
                  <td className="py-1">{numInput('max_blobs', t('Min/Max Blobs (max)'))}</td>
                </tr>
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Overload Frame Ignore Count')}</th>
                  <td colSpan={2} className="py-1">{numInput('overload_frames', t('Overload Frame Ignore Count'))}</td>
                </tr>
                <tr>
                  <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Extend Alarm Frame Count')}</th>
                  <td colSpan={2} className="py-1">{numInput('extend_alarm_frames', t('Extend Alarm Frame Count'))}</td>
                </tr>
                </>)}
              </tbody>
            </table>

            {limited && (
              <p className="mt-2 text-zinc-600">
                {t("This monitor runs on zm-next. Settings it doesn't use are hidden and keep their saved values.")}
              </p>
            )}
            {tool.showSettings && <ClassicRectangleSettings tool={tool} input={input} />}

            <PointTable
              className="mt-3"
              columns={2}
              unit="percent"
              editor={editor}
              inputClassName={classicInputClass}
            />
          </div>
        </div>
      )}
    </>
  );
}

/** Legacy `#rectangleSettings` (`zone.php:339-372`). */
function ClassicRectangleSettings({ tool, input }: { tool: ObjectSizeToolState; input: string }) {
  const { t } = useTranslation();
  const ratio = (key: 'fraction' | 'filter' | 'blob', label: string, hint: string) => (
    <tr>
      <th scope="row" className="text-start font-semibold pe-2 py-1">{label}</th>
      <td className="py-1">
        <input
          type="number"
          min={1}
          max={100}
          step={1}
          key={`${key}-${tool.ratios[key]}`}
          defaultValue={tool.ratios[key]}
          aria-label={label}
          onBlur={(e) => tool.setRatio(key, e.target.value)}
          className={input}
        />
        %
        <span className="ms-2 text-zinc-500">{hint}</span>
      </td>
    </tr>
  );
  return (
    <table className="w-full mt-3" aria-label={t('Rectangle measurement')}>
      <caption className="text-start font-bold">{t('Rectangle measurement')}</caption>
      <tbody>
        <tr>
          <th scope="row" className="text-start font-semibold pe-2 py-1">{t('Object size')}</th>
          <td className="py-1">
            <span className="inline-flex flex-wrap items-center gap-1">
              <input
                type="number" min={1} step={1}
                value={tool.typedWidth}
                onChange={(e) => tool.setTypedWidth(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); tool.applyTypedSize(); } }}
                aria-label={t('Object width in pixels')}
                title={t('Object width in pixels')}
                className={input}
              />
              ×
              <input
                type="number" min={1} step={1}
                value={tool.typedHeight}
                onChange={(e) => tool.setTypedHeight(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); tool.applyTypedSize(); } }}
                aria-label={t('Object height in pixels')}
                title={t('Object height in pixels')}
                className={input}
              />
              {t('px')}
              <ClassicButton size="sm" onClick={tool.applyTypedSize} title={t('Derive the detection settings from this object size')}>
                {t('Apply')}
              </ClassicButton>
              <span className="text-zinc-500">{t('in capture pixels, if you would rather not draw')}</span>
            </span>
          </td>
        </tr>
        {ratio('fraction', t('Alarmed area'), t('of the drawn rectangle'))}
        {ratio('filter', t('Filtered area'), t('of alarmed area'))}
        {ratio('blob', t('Blob area'), t('of filtered area'))}
      </tbody>
    </table>
  );
}
