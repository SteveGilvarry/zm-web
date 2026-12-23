import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useZmConfig } from '@/features/config/useZmConfig';
import { useRoleGrants } from '@/features/roles/useRolePermissions';
import { ROLE_EDITOR_ROWS } from '@/features/roles/roleFields';
import type { User } from '@/types';
import { computeEffectivePermission, PERMISSION_NAMES, type PermissionName } from './permissions';
import { parseRoleId, useAccountForm } from './useAccountForm';
import { useUserPermissionTables } from './useUserPermissionTables';

/** A new user starts with nothing, as `User.php`'s defaults say. */
function storedLevels(user: User | null): Record<PermissionName, string> {
  return Object.fromEntries(PERMISSION_NAMES.map((k) => [k, user?.[k] || 'None'])) as Record<PermissionName, string>;
}

/**
 * The whole user form of legacy `user.php` as one draft: account,
 * preferences, global levels, and the group and monitor rows. Nothing is
 * sent until Save, which writes the account with its global levels first
 * and then the changed rows, each through its own route. When some rows
 * fail the form stays open and names what was saved and what was not
 * (`useAccountForm`); Save again sends only the rest.
 *
 * Self-edit has the account part alone.
 */
export function useUserForm(editing: User | null, onClose: () => void, { selfEdit = false }: { selfEdit?: boolean } = {}) {
  const queryClient = useQueryClient();
  // Follows the user a partly failed create made, whose rows now exist.
  const [userId, setUserId] = useState(editing?.id ?? 0);
  const [levels, setLevels] = useState(() => storedLevels(editing));
  const tables = useUserPermissionTables(userId);
  const showSnapshots = useZmConfig('ZM_FEATURES_SNAPSHOTS', false);
  const useApi = useZmConfig('ZM_OPT_USE_API', true);

  const refreshLists = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    // The modern editor's copies of the same rows.
    void queryClient.invalidateQueries({ queryKey: ['groups-permissions', 'all'] });
    void queryClient.invalidateQueries({ queryKey: ['monitors-permissions', 'all'] });
  };

  const account = useAccountForm(
    editing,
    () => {
      refreshLists();
      onClose();
    },
    selfEdit
      ? { selfEdit }
      : {
          levels,
          saveRest: async (id) => {
            const { savedLabels, failedLabels } = await tables.write(id);
            if (failedLabels.length > 0) {
              setUserId(id);
              refreshLists();
            }
            return { saved: savedLabels, failed: failedLabels };
          },
        },
  );

  // The role picked in the form, saved or not, as the levels shown are.
  const roleId = selfEdit ? null : parseRoleId(account.formData.roleId);
  const role = useRoleGrants(roleId);

  /** Null when part of the answer could not be read. */
  const effectiveLevel = (monitorId: number): string | null => {
    const own = tables.grants.monitor[monitorId];
    if (own && own !== 'Inherit') return own;
    if (!tables.readGroups || !role.isReady) return null;
    return computeEffectivePermission({
      monitorId,
      groupIds: tables.groupIds.get(monitorId) ?? [],
      monitorPermissions: tables.grants.monitor,
      groupPermissions: tables.grants.group,
      globalMonitors: levels.monitors,
      role: role.grants,
    });
  };

  return {
    account,
    levels,
    setLevel: (name: PermissionName, level: string) => setLevels((l) => ({ ...l, [name]: level })),
    levelRows: ROLE_EDITOR_ROWS.filter((r) => r.key !== 'snapshots' || showSnapshots),
    tables,
    effectiveLevel,
    /** `user.php` draws the QR for a saved user while the API is on. */
    qrUsername: useApi && account.current ? account.current.username : null,
  };
}

export interface LegacyUserCheck {
  username: string;
  password: string;
  confirmPassword: string;
  isNew: boolean;
  /** A user editing their own account has no Username field. */
  hasUsername: boolean;
}

export type LegacyUserProblem = 'username' | 'confirm' | 'mismatch' | 'password';

/** Legacy `validateForm()` (`js/user.js`): everything wrong with the form, in its order. */
export function legacyUserProblems(f: LegacyUserCheck): LegacyUserProblem[] {
  const out: LegacyUserProblem[] = [];
  if (f.hasUsername && !f.username) out.push('username');
  if (f.password) {
    if (!f.confirmPassword) out.push('confirm');
    else if (f.password !== f.confirmPassword) out.push('mismatch');
  } else if (f.isNew) out.push('password');
  return out;
}
