import { useTranslation } from 'react-i18next';
import type { Monitor } from '@/types';
import { detectorsOf } from './detectors';
import { usePipeline } from './usePipeline';

/**
 * What the monitor's pipeline runs, read only: it comes from a zm-api that
 * takes no settings per monitor, or from stages stored for this one, which
 * have a page of their own (`hasStages`) where the server can show them.
 */
export function RunningDetectors({ monitor, hasStages }: { monitor: Monitor; hasStages: boolean }) {
  const { t } = useTranslation();
  const { data, isError, isLoading } = usePipeline(monitor);

  if (isLoading) return <p className="text-sm text-fg-dim">{t('Loading…')}</p>;
  if (isError || !data) return <p className="text-sm text-fg-muted">{t('Could not read the detection settings.')}</p>;
  const detectors = detectorsOf(data);
  if (detectors.length === 0) {
    return (
      <p className="text-sm text-fg-muted">
        {monitor.analysing === 'None' && !data.stored ? t('Nothing is detected while Analysing is None.') : t('This monitor runs no detector.')}
      </p>
    );
  }
  return (
    <>
      {data.stored && hasStages && <p className="text-sm text-fg-muted mb-3">{t("This monitor runs its own stages. Its detection settings don't apply, and Analysing doesn't decide what it detects.")}</p>}
      {detectors.map((d) => (
        <dl key={d.id} className="grid grid-cols-2 gap-x-6 gap-y-3 mb-3">
          {[
            [t('Model'), d.model ?? t('Default')],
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
      {!(data.stored && hasStages) && (
        <p className="text-sm text-fg-muted">
          {data.stored
            ? t("From the pipeline stored for this monitor. It can't be changed here.")
            : t("Set in zm-api's configuration for every zm-next monitor. It can't be changed here.")}
        </p>
      )}
    </>
  );
}
