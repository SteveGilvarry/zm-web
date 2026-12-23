import { useTranslation } from 'react-i18next';
import { useMonitorAlarmState } from '@/features/alarms/useMonitorAlarmState';
import type { MonitorRuntime } from '@/features/monitors/useMonitorStatuses';

/**
 * The state word on the zones pages' status line: Idle, Prealarm, Alarm or
 * Alert as legacy prints it, from `GET /monitor-status/{id}`. While zmc is
 * down that route has no alarm state, so the capture status stands in.
 *
 * `live` is off on the all-monitors page: the alarm state takes one request
 * per monitor every two seconds, more than zm-api's limiter allows for.
 */
export function useZoneStreamState(
  monitorId: number,
  runtime: MonitorRuntime | undefined,
  live: boolean,
): string | null {
  const { t } = useTranslation();
  const { state } = useMonitorAlarmState(monitorId, live);
  switch (state) {
    case 'idle': return t('Idle');
    case 'prealarm': return t('Prealarm');
    case 'alarm': return t('Alarm');
    case 'alert': return t('Alert');
    default: return runtime?.status ?? null;
  }
}
