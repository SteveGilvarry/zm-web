import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';

export const Route = createFileRoute('/settings/cron')({
  component: () => <SkinPage page="settings.cron" />,
});
