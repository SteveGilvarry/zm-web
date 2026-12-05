import { Link } from '@tanstack/react-router';

import { usePerms } from '@/features/auth/usePerms';
import { splitEventRefs } from './eventRefs';
import { componentMonitorId } from './filter';

/** A log message with its `event NNN` references linked to the event page. */
export function LogMessage({ message, className }: { message: string; className?: string }) {
  const parts = splitEventRefs(message);
  return (
    <>
      {parts.map((part, i) =>
        part.eventId === undefined ? (
          <span key={i}>{part.text}</span>
        ) : (
          <Link
            key={i}
            to="/events/$eventId"
            params={{ eventId: String(part.eventId) }}
            className={className}
          >
            {part.text}
          </Link>
        ),
      )}
    </>
  );
}

/**
 * A log row's component. A monitor daemon (`zmc_m4`, `zma_m4`, `zms_m4`,
 * `zmtrack_m4`) links to its monitor, as legacy does (`ajax/log.php:491-499`,
 * #8223): to Watch for a user who may stream, else to the editor for one who
 * may edit monitors, else it stays text.
 */
export function LogComponent({ component, className }: { component: string; className?: string }) {
  const { can } = usePerms();
  const monitorId = componentMonitorId(component);
  if (monitorId === undefined || !can('monitors', 'View')) return <>{component}</>;
  const params = { monitorId: String(monitorId) };
  if (can('stream', 'View')) {
    return <Link to="/monitors/$monitorId" params={params} className={className}>{component}</Link>;
  }
  if (can('monitors', 'Edit')) {
    return (
      <Link to="/monitors/$monitorId" params={params} search={{ edit: true }} className={className}>
        {component}
      </Link>
    );
  }
  return <>{component}</>;
}
