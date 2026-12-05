import { apiGet, apiPost, apiPut, apiDelete } from './client';
import type { PaginatedResponse } from '@/types';
import type { UserPermissionsInput } from './users';
import type { components } from '@/types/api.generated';

/**
 * Roles (ZoneMinder 1.39, zm-api#143): a named permission set a user holds
 * through `role_id`. Legacy's Options → Roles tab (`_options_roles.php`) and
 * the role editor (`role.php`). A role grants only what it names; a user's
 * own levels still apply on top.
 */
export interface Role {
  id: number;
  name: string;
  description?: string | null;
  system: string;
  stream: string;
  events: string;
  control: string;
  monitors: string;
  groups: string;
  devices: string;
  snapshots: string;
}

export interface RoleInput extends UserPermissionsInput {
  name: string;
  description?: string | null;
}

export async function listRoles(params?: { page?: number; page_size?: number }): Promise<PaginatedResponse<Role>> {
  return apiGet<PaginatedResponse<Role>>('/roles', params);
}

export async function getRole(id: number): Promise<Role> {
  return apiGet<Role>(`/roles/${id}`);
}

/** Omitted permission levels default to `None`. */
export async function createRole(input: RoleInput): Promise<Role> {
  return apiPost<RoleInput, Role>('/roles', input);
}

export async function updateRole(id: number, input: Partial<RoleInput>): Promise<Role> {
  return apiPut<Partial<RoleInput>, Role>(`/roles/${id}`, input);
}

/** Its users keep their own permission levels. */
export async function deleteRole(id: number): Promise<void> {
  return apiDelete(`/roles/${id}`);
}

/* ----- Per-monitor and per-group permissions (zm-api#196) --------------- */

/**
 * One row of `Role_Monitors_Permissions` or `Role_Groups_Permissions`.
 * `target_id` is the monitor or the group, as the route says. A monitor or
 * group with no row is `Inherit`: the role's global level applies.
 */
export type RolePermission = components['schemas']['RolePermissionResponse'];
type SetRolePermission = components['schemas']['SetRolePermissionRequest'];

export async function listRoleMonitorPermissions(roleId: number): Promise<RolePermission[]> {
  return apiGet<RolePermission[]>(`/roles/${roleId}/monitors-permissions`);
}

export async function setRoleMonitorPermission(roleId: number, monitorId: number, permission: string): Promise<RolePermission> {
  return apiPut<SetRolePermission, RolePermission>(`/roles/${roleId}/monitors-permissions/${monitorId}`, { permission });
}

/** 404 when the role has no row for that monitor. */
export async function clearRoleMonitorPermission(roleId: number, monitorId: number): Promise<void> {
  return apiDelete(`/roles/${roleId}/monitors-permissions/${monitorId}`);
}

export async function listRoleGroupPermissions(roleId: number): Promise<RolePermission[]> {
  return apiGet<RolePermission[]>(`/roles/${roleId}/groups-permissions`);
}

export async function setRoleGroupPermission(roleId: number, groupId: number, permission: string): Promise<RolePermission> {
  return apiPut<SetRolePermission, RolePermission>(`/roles/${roleId}/groups-permissions/${groupId}`, { permission });
}

/** 404 when the role has no row for that group. */
export async function clearRoleGroupPermission(roleId: number, groupId: number): Promise<void> {
  return apiDelete(`/roles/${roleId}/groups-permissions/${groupId}`);
}
