import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { Cpu } from 'lucide-react';
import { Panel } from '@/components/common/Panel';
import { Button } from '@/components/common/Button';
import { useZmNextStatus } from '@/features/zmnext/useZmNextStatus';
import type { WorkerHealth } from '@/features/zmnext/workerHealth';
import { effectText, streamStateText } from '@/features/zmnext/workerText';
import type { Monitor } from '@/types';
import { Row } from './Row';

type Tone = 'ok' | 'warn' | 'danger' | undefined;

/**
 * The zm-next worker in the watch rail: whether it runs, which camera streams
 * are in trouble and what it is running without. Renders nothing, and asks
 * for nothing, for a monitor that is not on zm-next.
 */
export function ZmNextPanel({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation();
  const { active, health, isError, refetch } = useZmNextStatus(monitor);
  if (!active) return null;

  return (
    <Panel title={t('Capture worker')} icon={<Cpu size={16} />}>
      {health ? <Health health={health} capturing={monitor.capturing !== 'None'} /> : isError ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <p className="text-fg-muted">{t('Could not read the worker status.')}</p>
          <Button size="sm" onClick={refetch}>{t('Retry')}</Button>
        </div>
      ) : (
        <p className="text-sm text-fg-dim">{t('Loading…')}</p>
      )}
      <p className="mt-2 text-sm">
        <Link to="/monitors/$monitorId/detection" params={{ monitorId: String(monitor.id) }} className="text-accent hover:underline">
          {t('Open the Detection page')}
        </Link>
      </p>
    </Panel>
  );
}

function Health({ health, capturing }: { health: WorkerHealth; capturing: boolean }) {
  const { t } = useTranslation();

  const states: Record<WorkerHealth['state'], { label: string; tone: Tone }> = {
    running: { label: t('Running'), tone: 'ok' },
    starting: { label: t('Starting'), tone: 'warn' },
    stopping: { label: t('Stopping'), tone: 'warn' },
    // With capturing off there is nothing to run, so that is no alarm.
    stopped: { label: t('Not running'), tone: capturing ? 'danger' : undefined },
    failed: { label: t('Failed'), tone: 'danger' },
    gaveUp: { label: t('Failed, not restarting'), tone: 'danger' },
    unsupervised: { label: t('Not running'), tone: capturing ? 'danger' : undefined },
  };
  const state = states[health.state];

  const streamTone = (value: string): Tone =>
    value === 'streaming' ? 'ok' : ['connection_failed', 'capture_failed', 'auth_failed'].includes(value) ? 'danger' : undefined;

  const stateNotes = [
    ...(health.state === 'unsupervised' ? [t('zm-api does not control capture on this server.')] : []),
    ...(health.reason ? [health.reason] : []),
  ];

  return (
    <dl className="space-y-1.5 text-sm">
      <Row label={t('Engine')} value="zm-next" />
      <Row label={t('State')} value={state.label} tone={state.tone} notes={stateNotes} />
      {health.streams.map((stream) => {
        const notes = stream.state === 'streaming' ? [] : [
          ...(stream.error ? [stream.error] : []),
          ...(stream.attempt != null ? [t('Attempt {{attempt}}', { attempt: stream.attempt })] : []),
        ];
        return (
          <Row
            key={stream.id}
            label={stream.id === '0' ? t('Camera') : t('Camera stream {{id}}', { id: stream.id })}
            value={streamStateText(t, stream.state)}
            tone={streamTone(stream.state)}
            notes={notes}
          />
        );
      })}
      {health.degraded.map(({ component, effect: value }) => (
        <Row key={component} label={t('Degraded')} value={effectText(t, value, component)} tone="warn" />
      ))}
      {health.restarts > 0 && <Row label={t('Restarts')} value={String(health.restarts)} mono />}
      {health.version && <Row label={t('Version')} value={health.version} mono truncate />}
    </dl>
  );
}
