import { apiGet, apiPost } from './client';
import { API_BASE } from './base';
import type { DaemonStatus, PaginatedResponse } from '@/types';

export interface VersionResponse {
  version: string;
  api_version: string;
  db_version: string;
}

export interface DaemonListResponse {
  daemons: DaemonStatus[];
}

export async function getVersion(): Promise<VersionResponse> {
  return apiGet<VersionResponse>('/host/getVersion');
}

export async function getDaemons(): Promise<DaemonListResponse> {
  return apiGet<DaemonListResponse>('/daemons');
}

export async function getDaemon(name: string): Promise<DaemonStatus> {
  return apiGet<DaemonStatus>(`/daemons/${encodeURIComponent(name)}`);
}

export async function startDaemon(name: string): Promise<void> {
  return apiPost(`/daemons/${encodeURIComponent(name)}/start`);
}

export async function stopDaemon(name: string): Promise<void> {
  return apiPost(`/daemons/${encodeURIComponent(name)}/stop`);
}

export async function restartDaemon(name: string): Promise<void> {
  return apiPost(`/daemons/${encodeURIComponent(name)}/restart`);
}

export interface SystemStats {
  cpu_load: number;
  cpu_usage_percent: number;
  total_mem: number;
  free_mem: number;
  total_swap: number;
  free_swap: number;
  total_disk: number;
  used_disk: number;
  free_disk: number;
  disk_usage_percent: number;
  /** Connections the pool currently holds — legacy `DB: n/max`. Null when the
   *  pool cannot be inspected; absent on zm-api builds before it was added. */
  db_connections?: number | null;
  /** Configured maximum size of the database connection pool. */
  db_max_connections?: number | null;
}

export interface SystemStatusResponse {
  running: boolean;
  daemons: string[];
  stats?: SystemStats;
}

export async function getSystemStatus(): Promise<SystemStatusResponse> {
  return apiGet('/system/status');
}

export async function systemStartup(): Promise<void> {
  return apiPost('/system/startup');
}

export async function systemShutdown(): Promise<void> {
  return apiPost('/system/shutdown');
}

export async function systemRestart(): Promise<void> {
  return apiPost('/system/restart');
}

// Server stats — one row per sample of `zmstats.pl`, per server (`server_id`
// 0 / null on a single-node install). Percentages and load are strings in
// `ServerStatResponse`; use `statNumber()` to read them.
export interface ServerStat {
  id: number;
  server_id?: number | null;
  time_stamp: string;
  cpu_load?: string | null;
  cpu_user_percent?: string | null;
  cpu_nice_percent?: string | null;
  cpu_system_percent?: string | null;
  cpu_idle_percent?: string | null;
  cpu_usage_percent?: string | null;
  total_mem?: number | null;
  free_mem?: number | null;
  total_swap?: number | null;
  free_swap?: number | null;
}

/** Rows come back oldest first; the newest sample is on the last page. */
export async function getServerStats(
  params?: { page?: number; page_size?: number },
): Promise<PaginatedResponse<ServerStat>> {
  return apiGet<PaginatedResponse<ServerStat>>('/server-stats', params);
}

/** `"40.2"` → 40.2; null/garbage → null. */
export function statNumber(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

export async function getHealthCheck(): Promise<{ status: string }> {
  return apiGet('/server/health_check');
}

/**
 * Legacy's privacy statement (`privacy.php`): shown while `ZM_SHOW_PRIVACY`
 * is on; the answer sets `ZM_TELEMETRY_DATA` and clears the flag (zm-api#189).
 */
export interface PrivacyResponse {
  show_privacy?: boolean | null;
  telemetry?: boolean | null;
}

export async function answerPrivacyStatement(accept: boolean): Promise<PrivacyResponse> {
  return apiPost<{ accept: boolean }, PrivacyResponse>('/system/privacy', { accept });
}

export async function systemLogRotate(): Promise<void> {
  return apiPost('/system/logrot');
}

/**
 * A file from ZoneMinder's sounds directory, such as `ZM_WEB_ALARM_SOUND`.
 * An `<audio>` element cannot send a header, so the token rides in `?token=`.
 */
export function getAlarmSoundUrl(name: string, token?: string): string {
  const base = `${API_BASE}/system/sounds/${encodeURIComponent(name)}`;
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}
