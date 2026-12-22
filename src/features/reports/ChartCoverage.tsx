import { useTranslation } from 'react-i18next';
import type { ReportChartState } from './useReportDetailPage';

/** Says when a report chart stopped at its page cap. Nothing when it read every event. */
export function ChartCoverage({ chart }: { chart: ReportChartState }) {
  const { t } = useTranslation();
  if (chart.read >= chart.available) return null;
  const counts = { read: chart.read.toLocaleString(), available: chart.available.toLocaleString() };
  return chart.mode === 'server'
    ? t('Charted the first {{read}} of {{available}} matching events.', counts)
    : t('This filter is evaluated in the browser. It checked the newest {{read}} of {{available}} events.', counts);
}
