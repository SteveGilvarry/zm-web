import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { Monitor } from '@/types';
import { RunningDetectors } from '../RunningDetectors';
import type { FormLook } from '../schema/formLook';
import { classNames } from '../schema/pluginSchema';
import { useDetectionSettings } from '../useDetectionSettings';

/** The monitor editor's word on what a zm-next monitor detects, and the way to the page that sets it. */
export function DetectionSummary({ monitor, look, unsaved }: {
  monitor: Monitor;
  look: FormLook;
  /** Edits the monitor editor would lose by leaving it. */
  unsaved: number;
}) {
  const { t } = useTranslation();
  const { form, loading, failed, hasStages } = useDetectionSettings(monitor.id);

  let body;
  if (loading) body = <p className="text-sm text-fg-dim">{t('Loading…')}</p>;
  else if (failed) body = <p className="text-sm text-fg-muted">{t('Could not read the detection settings.')}</p>;
  else if (!form) body = <RunningDetectors monitor={monitor} hasStages={hasStages} />;
  else if (monitor.analysing === 'None') body = <p className="text-sm text-fg-muted">{t('Nothing is detected while Analysing is None.')}</p>;
  else {
    const setting = (key: string) => form.value[key] ?? form.inherited[key];
    const ids = setting('class_filter');
    const names = classNames(setting, form.models);
    const things = Array.isArray(ids) && ids.length > 0
      ? ids.map((id) => names?.[Number(id)] ?? String(id)).join(', ')
      : t('everything the model knows');
    const sure = Number(setting('conf_threshold'));
    body = (
      <p className="text-sm text-fg">
        {sure > 0 ? t('Looks for {{things}}, at least {{sure}}% sure.', { things, sure: Math.round(sure * 100) }) : t('Looks for {{things}}.', { things })}
      </p>
    );
  }

  return (
    <section aria-label={t('Object detection')}>
      <h4 className={look.section}>{t('Object detection')}</h4>
      {body}
      <p className="mt-2 text-sm">
        <Link
          to="/monitors/$monitorId/detection"
          params={{ monitorId: String(monitor.id) }}
          className="text-accent hover:underline"
          onClick={(e) => {
            if (unsaved > 0 && !confirm(t('Discard {{count}} unsaved change?', { count: unsaved }))) e.preventDefault();
          }}
        >
          {t('Open the Detection page')}
        </Link>
      </p>
    </section>
  );
}
