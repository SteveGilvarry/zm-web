import type { TFunction } from 'i18next';
import { clsx } from 'clsx';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { effectText, streamStateText } from '../workerText';
import type { DetectionBoxes } from '../useLiveDetections';
import { ago } from './ago';
import type { DetectionPageState } from './useDetectionPage';
import type { Working } from './workingState';

const DOT = { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger', idle: 'bg-fg-faint' };
const TEXT = { ok: 'text-fg', warn: 'text-warn', danger: 'text-danger', idle: 'text-fg-muted' };

/** What is in view, each kind of thing once, by the surest. */
function inView(boxes: DetectionBoxes, t: TFunction): string {
  const best = new Map<string, number>();
  for (const box of boxes.detection) {
    const label = box.label ?? '?';
    best.set(label, Math.max(best.get(label) ?? 0, box.confidence ?? 0));
  }
  if (best.size === 0 && boxes.motion.length > 0) return t('movement');
  return [...best].map(([label, sure]) => (sure > 0 ? `${label} ${Math.round(sure * 100)}%` : label)).join(', ');
}

function say(working: Working, boxes: DetectionBoxes, t: TFunction): string {
  switch (working.kind) {
    case 'captureOff': return t('Off, because Capturing is None.');
    case 'analysisOff': return t('Off, because Analysing is None.');
    case 'onDemand': return t('Not running. It starts when someone watches.');
    case 'loading': return t('Loading…');
    case 'unknown': return t('Could not read the worker status.');
    case 'starting': return t('Starting');
    case 'unsupervised': return t('Not working: {{reason}}', { reason: t('zm-api does not control capture on this server.') });
    case 'down': return working.reason ? t('Not working: {{reason}}', { reason: working.reason }) : t('Not working. The capture worker is not running.');
    case 'camera': return t('Not working: {{reason}}', {
      reason: [streamStateText(t, working.stream.state), working.stream.error].filter(Boolean).join('. '),
    });
    case 'degraded': return effectText(t, working.part.effect, working.part.component);
    case 'ok': {
      const things = inView(boxes, t);
      if (things) return t('Working. Sees: {{things}}', { things });
      return boxes.refused ? t('Working.') : t('Working. Nothing in view.');
    }
  }
}

/** One line on whether the monitor is detecting, and when it last made an event. */
export function WorkingLine({ page }: { page: DetectionPageState }) {
  const { t, i18n } = useTranslation();
  const { working, lastEvent, monitorId, canEdit } = page;
  if (!working) return null;
  const watch = { to: '/monitors/$monitorId', params: { monitorId: String(monitorId) } } as const;
  const off = working.kind === 'captureOff' ? 'source' : working.kind === 'analysisOff' ? 'analysis' : null;

  return (
    <div className="mt-2 flex items-start gap-2 text-sm" data-testid="detection-working">
      <span className={clsx('mt-1.5 w-2 h-2 rounded-full shrink-0', DOT[working.tone])} aria-hidden />
      <div className="min-w-0">
        <p className={clsx('break-words', TEXT[working.tone])}>
          {say(working, page.boxes, t)}
          {off && canEdit && <> <Link {...watch} search={{ edit: true, tab: off }} className="text-accent hover:underline">{t('Change')}</Link></>}
          {working.tone === 'danger' && <> <Link {...watch} className="text-accent hover:underline">{t('Open watch page')}</Link></>}
        </p>
        {lastEvent && (
          <p className="text-fg-muted">
            {t('Last event')}{' '}
            <Link to="/events/$eventId" params={{ eventId: String(lastEvent.id) }} className="text-accent hover:underline">
              {ago(lastEvent.ageMs, i18n.language)}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
