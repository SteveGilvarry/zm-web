import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Monitor } from '@/types';
import { useIgnoresPrivacy } from '../usePipeline';
import type { PipelineEditorState } from './usePipelineEditor';

const LINK = 'text-accent underline';

/** Why these stages can't be saved, when the monitor has, or may have, a part to black out. */
export function PrivacyNotice({ page }: { page: PipelineEditorState }) {
  const { t } = useTranslation();
  if (page.zonesFailed) {
    return (
      <p role="alert" className="text-sm text-warn mb-3">
        {t("Could not read this monitor's zones. If it has a privacy zone, stages of its own would record it, so nothing can be saved here for now.")}
      </p>
    );
  }
  if (page.privacyZones.length === 0) return null;
  const zones = page.privacyZones.join(', ');
  return (
    <p role="alert" className={`text-sm mb-3 ${page.stored ? 'text-danger' : 'text-warn'}`}>
      {page.stored
        ? t("This monitor has a privacy zone ({{zones}}), and it isn't blacked out: stages of its own ignore it. Go back to the default to black it out. Changes can't be saved here.", { zones })
        : t("This monitor has a privacy zone ({{zones}}). Stages of its own would ignore it and record that part, so changes can't be saved here.", { zones })}{' '}
      <Link to="/monitors/$monitorId/zones" params={{ monitorId: String(page.monitor!.id) }} className={LINK}>{t('Zones')}</Link>
    </p>
  );
}

/** For the zone editor: a privacy zone that hides nothing, because the monitor runs stages of its own. */
export function UnmaskedZone({ monitor, type }: { monitor: Monitor | undefined; type: string | undefined }) {
  const { t } = useTranslation();
  const ignored = useIgnoresPrivacy(monitor);
  if (!monitor || !ignored || type !== 'Privacy') return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {t('This zone hides nothing: the monitor runs its own stages, which ignore privacy zones. Go back to the default stages first.')}{' '}
      <Link to="/monitors/$monitorId/pipeline" params={{ monitorId: String(monitor.id) }} className={LINK}>{t('Stages')}</Link>
    </p>
  );
}
