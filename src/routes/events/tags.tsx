import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';

/** Legacy `?view=tags`. */
export const Route = createFileRoute('/events/tags')({
  component: () => <SkinPage page="events.tags" />,
});
