import { useTranslation } from 'react-i18next';
import type { Monitor } from '@/types';
import { usePerms } from '@/features/auth/usePerms';
import { detectorsOf } from './detectors';
import { DETECTION_SETTINGS, type DetectionState } from './useDetectionSettings';
import { usePipeline } from './usePipeline';
import { SettingsForm } from './schema/SettingsForm';
import type { FormLook } from './schema/formLook';

/**
 * What a zm-next monitor detects with: a form where zm-api takes settings per
 * monitor, and otherwise what it runs now, to read.
 */
export function DetectionSettings({ monitor, detection, look }: { monitor: Monitor; detection: DetectionState; look: FormLook }) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const { form } = detection;

  let body;
  if (detection.loading) body = <p className="text-sm text-fg-dim">{t('Loading…')}</p>;
  else if (!form) body = <RunningDetectors monitor={monitor} />;
  else {
    body = (
      <>
        {monitor.analysing === 'None' && (
          <p className="text-sm text-fg-muted mb-3">{t('Nothing is detected while Analysing is None.')}</p>
        )}
        <SettingsForm
          {...form}
          only={DETECTION_SETTINGS}
          look={look}
          disabled={!can('monitors', 'Edit')}
          onChange={detection.change}
        />
      </>
    );
  }

  return (
    <section aria-label={t('Object detection')}>
      <h4 className={look.section}>{t('Object detection')}</h4>
      {body}
    </section>
  );
}

/**
 * What the monitor's pipeline runs, read only: it comes from a zm-api that
 * takes no settings per monitor, or from a pipeline stored for this one.
 */
function RunningDetectors({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation();
  const { data, isError, isLoading } = usePipeline(monitor);

  if (isLoading) return <p className="text-sm text-fg-dim">{t('Loading…')}</p>;
  if (isError || !data) return <p className="text-sm text-fg-muted">{t('Could not read the detection settings.')}</p>;
  const detectors = detectorsOf(data);
  if (detectors.length === 0) {
    return (
      <p className="text-sm text-fg-muted">
        {monitor.analysing === 'None' ? t('Nothing is detected while Analysing is None.') : t('This monitor runs no detector.')}
      </p>
    );
  }
  return (
    <>
      {detectors.map((d) => (
        <dl key={d.id} className="grid grid-cols-2 gap-x-6 gap-y-3 mb-3">
          {[
            [t('Model'), d.model],
            [t('Minimum confidence'), d.confidence == null ? null : `${Math.round(d.confidence * 100)}%`],
            [t('Model input size'), d.inputSize == null ? null : `${d.inputSize} × ${d.inputSize}`],
            [t('Hardware'), d.hardware === 'auto' ? t('Auto') : d.hardware],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-label text-fg-dim">{label}</dt>
              <dd className="text-sm text-fg break-words">{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      ))}
      <p className="text-xs text-fg-dim">
        {data.stored
          ? t("From the pipeline stored for this monitor. It can't be changed here.")
          : t("Set in zm-api's configuration for every zm-next monitor. It can't be changed here.")}
      </p>
    </>
  );
}
