import { apiGet, apiPost, apiPatch, apiDelete } from './client';
import i18next from '@/i18n';
import type { PaginatedResponse } from '@/types';

/**
 * A `Control` is a PTZ-protocol definition — the catalogue of camera
 * control drivers ZoneMinder knows how to drive. It mirrors the legacy
 * `Controls` table and the very wide /controls editor: ~50 boolean
 * capability flags + range/speed/step sub-objects per axis.
 *
 * Monitors reference a Control via `monitor.control_id`.
 */
export interface Control {
  id: number;
  name: string;
  /**
   * Always null: ZoneMinder 1.39.39 dropped `Controls.Type`, which nothing
   * ever read. zm-api still sends the key and ignores it on writes, so the
   * UI neither shows nor sends it.
   */
  type?: null;
  protocol?: string | null;

  // Movement capabilities
  can_pan: number;
  can_tilt: number;
  can_zoom: number;
  can_move: number;
  can_move_abs: number;
  can_move_rel: number;
  can_move_con: number;
  can_move_diag: number;
  can_move_map: number;

  // Zoom / focus / iris / gain / white capabilities (the long tail)
  can_auto_zoom: number;
  can_zoom_abs: number;
  can_zoom_rel: number;
  can_zoom_con: number;
  has_zoom_speed: number;
  can_focus: number;
  can_auto_focus: number;
  can_focus_abs: number;
  can_focus_rel: number;
  can_focus_con: number;
  has_focus_speed: number;
  can_iris: number;
  can_auto_iris: number;
  can_iris_abs: number;
  can_iris_rel: number;
  can_iris_con: number;
  has_iris_speed: number;
  can_gain: number;
  can_auto_gain: number;
  can_gain_abs: number;
  can_gain_rel: number;
  can_gain_con: number;
  has_gain_speed: number;
  can_white: number;
  can_auto_white: number;
  can_white_abs: number;
  can_white_rel: number;
  can_white_con: number;
  has_white_speed: number;

  // Presets
  has_presets: number;
  num_presets: number;
  has_home_preset: number;
  can_set_presets: number;

  // Pan / tilt sub-flags
  has_pan_speed: number;
  has_turbo_pan: number;
  has_tilt_speed: number;
  has_turbo_tilt: number;

  // Power / scan
  can_wake: number;
  can_sleep: number;
  can_reset: number;
  can_reboot: number;
  can_auto_scan: number;
  num_scan_paths: number;

  // Per-axis ranges, steps and speeds (`ControlResponse`; all nullable).
  min_pan_range?: number | null;
  max_pan_range?: number | null;
  min_pan_step?: number | null;
  max_pan_step?: number | null;
  min_pan_speed?: number | null;
  max_pan_speed?: number | null;
  turbo_pan_speed?: number | null;
  min_tilt_range?: number | null;
  max_tilt_range?: number | null;
  min_tilt_step?: number | null;
  max_tilt_step?: number | null;
  min_tilt_speed?: number | null;
  max_tilt_speed?: number | null;
  turbo_tilt_speed?: number | null;
  min_zoom_range?: number | null;
  max_zoom_range?: number | null;
  min_zoom_step?: number | null;
  max_zoom_step?: number | null;
  min_zoom_speed?: number | null;
  max_zoom_speed?: number | null;
  min_focus_range?: number | null;
  max_focus_range?: number | null;
  min_focus_step?: number | null;
  max_focus_step?: number | null;
  min_focus_speed?: number | null;
  max_focus_speed?: number | null;
  min_gain_range?: number | null;
  max_gain_range?: number | null;
  min_gain_step?: number | null;
  max_gain_step?: number | null;
  min_gain_speed?: number | null;
  max_gain_speed?: number | null;
  min_white_range?: number | null;
  max_white_range?: number | null;
  min_white_step?: number | null;
  max_white_step?: number | null;
  min_white_speed?: number | null;
  max_white_speed?: number | null;
  min_iris_range?: number | null;
  max_iris_range?: number | null;
  min_iris_step?: number | null;
  max_iris_step?: number | null;
  min_iris_speed?: number | null;
  max_iris_speed?: number | null;
  /** Light and audio capabilities (ZoneMinder 1.39, zm-api #177). */
  can_light: number;
  can_indicator_light: number;
  can_audio_play: number;
  can_audio_volume: number;
  min_audio_file?: number | null;
  max_audio_file?: number | null;
}

/** `CreateControlRequest`: only `name` is required; the rest default server-side. */
export type CreateControlPayload = Pick<Control, 'name'> & Partial<Omit<Control, 'id' | 'name'>>;
/** `UpdateControlRequest`: every field optional. */
export type UpdateControlPayload = Partial<Omit<Control, 'id'>>;

export async function listControls(params?: {
  page?: number; page_size?: number;
}): Promise<PaginatedResponse<Control>> {
  return apiGet<PaginatedResponse<Control>>(
    '/controls',
    (params ?? { page: 1, page_size: 200 }) as Record<string, string | number | undefined>,
  );
}

export async function getControl(id: number): Promise<Control> {
  return apiGet<Control>(`/controls/${id}`);
}

export async function createControl(payload: CreateControlPayload): Promise<Control> {
  return apiPost<CreateControlPayload, Control>('/controls', payload);
}

export async function updateControl(
  id: number,
  payload: UpdateControlPayload,
): Promise<Control> {
  return apiPatch<UpdateControlPayload, Control>(`/controls/${id}`, payload);
}

export async function deleteControl(id: number): Promise<void> {
  return apiDelete(`/controls/${id}`);
}

/**
 * Name a cloned profile starts with. Legacy `views/controlcap.php` (the
 * `dupId` branch) prefixes "Clone of " untranslated and trims to the 64
 * characters `Controls.Name` holds; the copy is a saved name, not UI text.
 */
export function cloneControlName(name: string): string {
  return `Clone of ${name}`.slice(0, 64);
}

/**
 * The form seed for a clone: every field of the source under the clone name.
 * Saving it goes through `createControl` (`POST /controls`), so the source's
 * `id` never reaches the wire and the copy is a new row.
 */
export function cloneControlSeed(source: Control): Control {
  return { ...source, name: cloneControlName(source.name) };
}

/** Compact capability summary for the list view. */
export function summarizeCapabilities(c: Control): string {
  const t = i18next.t.bind(i18next);
  const tags: string[] = [];
  if (c.can_pan && c.can_tilt) tags.push(t('Pan/Tilt'));
  else if (c.can_pan) tags.push(t('Pan'));
  else if (c.can_tilt) tags.push(t('Tilt'));
  if (c.can_zoom) tags.push(t('Zoom'));
  if (c.can_focus) tags.push(t('Focus'));
  // Legacy's list has Iris and White Bal. columns after Focus.
  if (c.can_iris) tags.push(t('Iris'));
  if (c.can_white) tags.push(t('White Bal.'));
  // Light and audio (ZoneMinder 1.39, zm-api#177).
  if (c.can_light) tags.push(t('Light'));
  if (c.can_indicator_light) tags.push(t('Indicator light'));
  if (c.can_audio_play) tags.push(t('Audio'));
  if (c.has_presets) tags.push(t('Presets ({{count}})', { count: c.num_presets }));
  return tags.length ? tags.join(' · ') : t('View only');
}
