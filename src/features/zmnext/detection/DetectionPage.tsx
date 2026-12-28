import { useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { Button } from '@/components/common/Button';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Zone } from '@/api/zones';
import type { FormLook } from '../schema/formLook';
import { errorAt } from '../schema/pluginSchema';
import { SettingsForm } from '../schema/SettingsForm';
import { BackToDefaultDialog } from '../pipeline/BackToDefaultDialog';
import { RunningDetectors } from '../RunningDetectors';
import { DetectionPicture } from './DetectionPicture';
import { WorkingLine } from './WorkingLine';
import type { DetectionPageState } from './useDetectionPage';

/** What most people set. The rest is behind More settings. */
const FIRST = new Set(['class_filter', 'conf_threshold', 'still_after']);
const LINK = 'text-accent underline';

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
          videoTry={page.videoTry}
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
        {page.detection.hasStages && (
          <p className="text-sm">
            <Link to="/monitors/$monitorId/pipeline" params={{ monitorId: String(monitor.id) }} className={LINK}>{t('Advanced: the stages')}</Link>
          </p>
        )}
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
  if (detection.failed) {
    return (
      <p className="text-sm text-fg-muted">
        {t('Could not read the detection settings.')}{' '}
        <button type="button" onClick={detection.refetch} className={LINK}>{t('Retry')}</button>
      </p>
    );
  }
  if (!form) {
    return (
      <>
        <RunningDetectors monitor={monitor!} />
        {detection.stored && page.canEdit && (
          <>
            <Button size="sm" className="mt-3" onClick={page.backToDefault.ask} disabled={page.backToDefault.busy}>{t('Back to default')}</Button>
            <BackToDefaultDialog state={page.backToDefault} />
          </>
        )}
      </>
    );
  }

  const first = new Set([...form.only].filter((key) => FIRST.has(key)));
  const more = new Set([...form.only].filter((key) => !FIRST.has(key)));
  const refused = [...more].some((key) => errorAt(form.errors, key));
  const shared = { ...form, look, flat: true, disabled: !page.canEdit || page.busy, onChange: detection.change };
  return (
    <>
      <SettingsForm {...shared} only={first} />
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
  // zm-api masks the picture with a detector of its own then, and tells it of no other zone.
  const masked = roles.hides.length > 0 && !page.detection.stored;
  const unused = [...roles.looksIn, ...roles.ignores, ...roles.cancels];
  const bare = page.detection.stored ? roles.hides : [];
  const rows: [string, Zone[]][] = masked
    ? [[t('Blacked out'), roles.hides], [t('Not used while part of the picture is blacked out'), unused]]
    : [[t('Ignores'), roles.ignores], [t('Movement here cancels the alarm'), roles.cancels]];
  return (
    <div className="text-sm text-fg space-y-1.5">
      <p>{!masked && roles.looksIn.length > 0 ? names(roles.looksIn) : t('The whole picture')}</p>
      {rows.map(([label, zones]) => zones.length > 0 && (
        <p key={label}><span className="text-fg-muted">{label}:</span> {names(zones)}</p>
      ))}
      {bare.length > 0 && (
        <p className="text-danger">{t('Not blacked out, because this monitor runs its own stages:')} {names(bare)}</p>
      )}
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
    : page.working?.kind === 'captureOff' ? t('Nothing while Capturing is None.')
    : page.monitor!.recording === 'Always' ? t('All the time')
      : page.working?.kind === 'analysisOff' ? t('Nothing while Analysing is None.')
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
