import { useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Zone } from '@/api/zones';
import type { FormLook } from '../schema/formLook';
import { SettingsForm } from '../schema/SettingsForm';
import { RunningDetectors } from '../RunningDetectors';
import { DetectionPicture } from './DetectionPicture';
import { WorkingLine } from './WorkingLine';
import type { DetectionPageState } from './useDetectionPage';

/** What most people set, in the order to ask it. */
const FIRST = ['class_filter', 'conf_threshold', 'still_after'];
const MORE = ['roi_motion', 'motion_events', 'max_fps', 'model_path', 'input_size', 'stream_filter', 'hw', 'motion'];
const LINK = 'text-accent hover:underline';

/**
 * What a zm-next monitor detects, beside its picture. Shared by both skins,
 * which bring their own chrome.
 */
export function DetectionPage({ page, look }: { page: DetectionPageState; look: FormLook }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { monitor } = page;
  if (!monitor) return <p className="text-sm text-fg-muted">{t('Monitor not found')}</p>;
  if (!page.onZmNext) {
    return (
      <p className="text-sm text-fg-muted">
        {t('This monitor runs on zmc, which detects motion in its zones. This page is for monitors on zm-next.')}{' '}
        <Link to="/monitors/$monitorId/zones" params={{ monitorId: String(monitor.id) }} className={LINK}>{t('Zones')}</Link>
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-x-6 gap-y-4 items-start">
      <div className="min-w-0 lg:sticky lg:top-0">
        <DetectionPicture
          monitor={monitor}
          frame={page.frame}
          zones={page.zones}
          boxes={page.boxes}
          canEdit={page.canEdit}
          onZoneClick={(zid) => {
            if (page.canEdit) void navigate({ to: '/monitors/$monitorId/zones', params: { monitorId: String(monitor.id) }, search: { zid } });
          }}
        />
        <WorkingLine page={page} />
      </div>
      <div className="min-w-0">
        <Part title={t('Looks for')} look={look}><LooksFor page={page} look={look} /></Part>
        <Part title={t('Looks in')} look={look}><LooksIn page={page} /></Part>
        <Part title={t('Records')} look={look}><Records page={page} /></Part>
      </div>
    </div>
  );
}

function Part({ title, look, children }: { title: string; look: FormLook; children: ReactNode }) {
  return (
    <section aria-label={title} className="mb-6">
      <h2 className={look.section}>{title}</h2>
      {children}
    </section>
  );
}

function LooksFor({ page, look }: { page: DetectionPageState; look: FormLook }) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const { detection, monitor } = page;
  const { form } = detection;
  if (detection.loading) return <p className="text-sm text-fg-dim">{t('Loading…')}</p>;
  if (!form) return <RunningDetectors monitor={monitor!} />;

  const part = (keys: string[]) => new Set(keys.filter((k) => form.only.has(k)));
  const more = part(MORE);
  const refused = Object.keys(form.errors).some((path) => more.has(path.split('.')[0]));
  const shared = { ...form, look, flat: true, disabled: !page.canEdit || page.busy, onChange: detection.change };
  return (
    <>
      <SettingsForm {...shared} only={part(FIRST)} />
      {more.size > 0 && (
        <details className="mt-4" open={opened || refused} onToggle={(e) => setOpened(e.currentTarget.open)}>
          <summary className="text-sm text-accent cursor-pointer w-fit">{t('More settings')}</summary>
          <div className="mt-3"><SettingsForm {...shared} only={more} /></div>
        </details>
      )}
    </>
  );
}

function LooksIn({ page }: { page: DetectionPageState }) {
  const { t } = useTranslation();
  const { roles, canEdit } = page;
  const params = { monitorId: String(page.monitorId) };
  if (!roles) return <p className="text-sm text-fg-dim">{page.zonesFailed ? t('Could not read the zones.') : t('Loading…')}</p>;

  const names = (zones: Zone[]) => zones.map((zone, i) => (
    <span key={zone.id}>
      {i > 0 && ', '}
      {canEdit
        ? <Link to="/monitors/$monitorId/zones" params={params} search={{ zid: zone.id }} className={LINK}>{zone.name}</Link>
        : zone.name}
    </span>
  ));
  const rows: [string, Zone[]][] = [
    [t('Ignores'), roles.ignores],
    [t('Movement here cancels the alarm'), roles.cancels],
    [t('Blacked out'), roles.hides],
  ];
  return (
    <div className="text-sm text-fg space-y-1.5">
      <p>{roles.looksIn.length > 0 ? names(roles.looksIn) : t('The whole picture')}</p>
      {rows.map(([label, zones]) => zones.length > 0 && (
        <p key={label}><span className="text-fg-muted">{label}:</span> {names(zones)}</p>
      ))}
      {canEdit && (
        <p><Link to="/monitors/$monitorId/zones" params={params} search={{ zid: 'new' }} className={LINK}>{t('Add zone')}</Link></p>
      )}
    </div>
  );
}

function Records({ page }: { page: DetectionPageState }) {
  const { t } = useTranslation();
  const { form } = page.detection;
  const setting = (key: string) => form?.value[key] ?? form?.inherited[key];
  const onMotion = setting('roi_motion') === true && setting('motion_events') === true;
  const none = page.monitor!.recording === 'None';
  const text = none ? t('Never. Nothing it finds is kept.')
    : page.monitor!.recording === 'Always' ? t('All the time')
      : onMotion ? t('When it finds something, or anything moves') : t('When it finds something');
  return (
    <p className="text-sm">
      <span className={clsx(none ? 'text-warn' : 'text-fg')}>{text}</span>{' '}
      {page.canEdit && (
        <Link
          to="/monitors/$monitorId"
          params={{ monitorId: String(page.monitorId) }}
          search={{ edit: true, tab: 'recording' }}
          className={LINK}
          aria-label={t('Change when it records')}
        >
          {t('Change')}
        </Link>
      )}
    </p>
  );
}
