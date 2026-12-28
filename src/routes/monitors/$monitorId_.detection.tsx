import { createFileRoute } from '@tanstack/react-router';
import { MonitorDetectionRoute } from '@/features/nav/routeComponents';

export const Route = createFileRoute('/monitors/$monitorId_/detection')({
  component: MonitorDetectionRoute,
});
