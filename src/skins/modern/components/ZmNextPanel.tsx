import { useTranslation } from 'react-i18next';
import { Cpu } from 'lucide-react';
import { Panel } from '@/components/common/Panel';
import { Button } from '@/components/common/Button';
import { useZmNextStatus } from '@/features/zmnext/useZmNextStatus';
import type { WorkerHealth } from '@/features/zmnext/workerHealth';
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

  const streamState = (value: string): { label: string; tone: Tone } => {
    switch (value) {
      case 'streaming': return { label: t('Connected'), tone: 'ok' };
      case 'connection_failed': return { label: t('Cannot connect'), tone: 'danger' };
      case 'capture_failed': return { label: t('No picture'), tone: 'danger' };
      case 'auth_failed': return { label: t('Sign-in refused'), tone: 'danger' };
      default: return { label: value, tone: undefined };
    }
  };

  const effect = (value: string, component: string) => {
    switch (value) {
      case 'detections_dropped': return t('Detections are being dropped ({{component}})', { component });
      case 'stage_skipped': return t('A step is being skipped ({{component}})', { component });
      default: return `${component}: ${value}`;
    }
  };

  const stateNotes = [
    ...(health.state === 'unsupervised' ? [t('zm-api does not control capture on this server.')] : []),
    ...(health.reason ? [health.reason] : []),
  ];

  return (
    <dl className="space-y-1.5 text-sm">
      <Row label={t('Engine')} value="zm-next" />
      <Row label={t('State')} value={state.label} tone={state.tone} notes={stateNotes} />
      {health.streams.map((stream) => {
        const { label, tone } = streamState(stream.state);
        const notes = stream.state === 'streaming' ? [] : [
          ...(stream.error ? [stream.error] : []),
          ...(stream.attempt != null ? [t('Attempt {{attempt}}', { attempt: stream.attempt })] : []),
        ];
        return (
          <Row
            key={stream.id}
            label={stream.id === '0' ? t('Camera') : t('Camera stream {{id}}', { id: stream.id })}
            value={label}
            tone={tone}
            notes={notes}
          />
        );
      })}
      {health.degraded.map(({ component, effect: value }) => (
        <Row key={component} label={t('Degraded')} value={effect(value, component)} tone="warn" />
      ))}
      {health.restarts > 0 && <Row label={t('Restarts')} value={String(health.restarts)} mono />}
      {health.version && <Row label={t('Version')} value={health.version} mono truncate />}
    </dl>
  );
}
