import { useTranslation } from 'react-i18next';
import type { Monitor } from '@/types';
import { detectorsOf } from './detectors';
import { usePipeline } from './usePipeline';

/**
 * What a zm-next monitor detects with. Read only: these come from zm-api's
 * configuration, or from a pipeline stored for this monitor. Storing one just
 * to change a value would stop the monitor following its own settings.
 */
export function DetectionSettings({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation();
  const { data, isError, isLoading } = usePipeline(monitor);

  let body;
  if (isLoading) body = <p className="text-sm text-fg-dim">{t('Loading…')}</p>;
  else if (isError || !data) body = <p className="text-sm text-fg-muted">{t('Could not read the detection settings.')}</p>;
  else {
    const detectors = detectorsOf(data);
    body = detectors.length === 0 ? (
      <p className="text-sm text-fg-muted">
        {monitor.analysing === 'None' ? t('Nothing is detected while Analysing is None.') : t('This monitor runs no detector.')}
      </p>
    ) : (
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

  return (
    <section aria-label={t('Object detection')}>
      <h4 className="text-label font-medium text-fg-muted pt-2 pb-1 mb-3 border-b border-border-subtle">
        {t('Object detection')}
      </h4>
      {body}
    </section>
  );
}
