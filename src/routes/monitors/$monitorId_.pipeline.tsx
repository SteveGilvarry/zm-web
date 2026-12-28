import { createFileRoute } from '@tanstack/react-router';
import { MonitorPipelineRoute } from '@/features/nav/routeComponents';

export const Route = createFileRoute('/monitors/$monitorId_/pipeline')({
  component: MonitorPipelineRoute,
});
