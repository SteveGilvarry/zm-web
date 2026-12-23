import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';
import { parseEventsExportSearch } from '@/features/events/eventsSearch';

/** Legacy `?view=export`. */
export const Route = createFileRoute('/events/export')({
  component: () => <SkinPage page="events.export" />,
  validateSearch: parseEventsExportSearch,
});
