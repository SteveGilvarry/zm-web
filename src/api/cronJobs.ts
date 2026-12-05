import { apiDelete, apiGet, apiPatch, apiPost } from './client';

/**
 * Options → Scheduled Tasks (legacy `views/cron.php`, `CronJobs` table).
 * zm-api checks the schedule and the command the way ZoneMinder does, refuses
 * a command outside `ZM_ALLOWED_COMMANDS` with a 403, and rebuilds the
 * crontab on every change.
 */
export interface CronJob {
  id: number;
  name: string;
  command: string;
  /** Five-field cron spec, `0 3 * * *`. */
  schedule: string;
  /** `null`: every server runs it. */
  server_id?: number | null;
  enabled: boolean;
}

/** What the crontab rebuild did. The row is saved even when it failed. */
export interface CrontabStatus {
  state: 'installed' | 'skipped' | 'failed';
  lines: string[];
  message?: string | null;
}

export interface CronJobSaved {
  job: CronJob;
  crontab: CrontabStatus;
}

export interface CronJobPayload {
  name?: string | null;
  command: string;
  schedule: string;
  server_id?: number | null;
  enabled?: boolean | null;
}

export async function listCronJobs(): Promise<CronJob[]> {
  return apiGet<CronJob[]>('/cron-jobs');
}

export async function createCronJob(data: CronJobPayload): Promise<CronJobSaved> {
  return apiPost<CronJobPayload, CronJobSaved>('/cron-jobs', data);
}

export async function updateCronJob(id: number, data: Partial<CronJobPayload>): Promise<CronJobSaved> {
  return apiPatch<Partial<CronJobPayload>, CronJobSaved>(`/cron-jobs/${id}`, data);
}

/** The crontab outcome of the rebuild the delete runs, or null with no body. */
export async function deleteCronJob(id: number): Promise<CrontabStatus | null> {
  const out = (await apiDelete(`/cron-jobs/${id}`)) as unknown as CrontabStatus | undefined;
  return out ?? null;
}
