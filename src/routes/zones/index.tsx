import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';

/** Legacy `?view=zones` with no monitor. */
export const Route = createFileRoute('/zones/')({
  component: () => <SkinPage page="zones.all" />,
});
