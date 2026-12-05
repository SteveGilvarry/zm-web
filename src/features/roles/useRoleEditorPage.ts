import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { createRole, getRole, updateRole, type Role } from '@/api/roles';
import { useAuthStore } from '@/stores/auth';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import { useZmConfig } from '@/features/config/useZmConfig';
import { useAllRoles, useAllUsers } from './queries';
import { useRolePermissions } from './useRolePermissions';
import { ROLE_EDITOR_ROWS, roleChanges, roleCreateInput, roleToForm, type RoleForm } from './roleFields';

/**
 * The role editor (`role.php`): Name, Description and the global
 * permission selects, the Groups Permissions and Monitor Permissions
 * tables (`useRolePermissions`), Save / Cancel, and the users holding the
 * role. `roleId` 0 creates one, as legacy's `rid=0` does.
 *
 * Save follows `actions/role.php`: write the role, then the permission rows
 * that changed. A new role has to exist before its rows can be written, so
 * the create goes first and the rows use the id it returns. If some rows
 * fail, the page stays open on the role it just saved (a new role becomes an
 * existing one), names the rows that failed and keeps their edits; Save
 * again sends only those.
 */
export function useRoleEditorPage(routeRoleId: number) {
  const { t } = useTranslation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { can } = usePerms();
  const canEdit = can('system', 'Edit');
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Set once a new role is created but some of its rows failed: from then
  // on the editor edits that role instead of creating a second one.
  const [createdId, setCreatedId] = useState<number | null>(null);
  const roleId = createdId ?? routeRoleId;
  const isNew = roleId === 0;
  const showSnapshots = useZmConfig('ZM_FEATURES_SNAPSHOTS', false);

  const roleQ = useQuery({
    queryKey: ['roles', roleId],
    queryFn: () => getRole(roleId),
    enabled: isAuthenticated && !isNew,
  });
  const rolesQ = useAllRoles();
  const usersQ = useAllUsers();
  const perms = useRolePermissions(roleId);
  const role = roleQ.data ?? null;

  // Edits sit on top of the stored row, so the form fills in when the role
  // arrives without an effect copying it into state.
  const [draft, setDraft] = useState<Partial<RoleForm>>({});
  const form: RoleForm = { ...roleToForm(role), ...draft };
  const setField = <K extends keyof RoleForm>(key: K, value: RoleForm[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const [error, setError] = useState<string | null>(null);

  const assignedUsers = useMemo(
    () =>
      (usersQ.data?.items ?? [])
        .filter((u) => u.role_id === roleId && !isNew)
        .sort((a, b) => a.username.localeCompare(b.username)),
    [usersQ.data, roleId, isNew],
  );

  const backToList = () => void navigate({ to: '/settings/roles' });

  const saveMutation = useMutation({
    mutationFn: async () => {
      let saved: Role;
      if (isNew) {
        saved = await createRole(roleCreateInput(form));
        queryClient.setQueryData(['roles', saved.id], saved);
      } else {
        const changes = roleChanges(role!, form);
        saved = Object.keys(changes).length > 0 ? await updateRole(roleId, changes) : role!;
      }
      const { failedLabels } = await perms.write(saved.id);
      return { saved, failedLabels };
    },
    onSuccess: ({ saved, failedLabels }) => {
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      if (failedLabels.length > 0) {
        if (isNew) setCreatedId(saved.id);
        const message = t('The role was saved, but these permissions were not: {{rows}}', {
          rows: failedLabels.join(', '),
        });
        setError(message);
        toast.error(message);
        return;
      }
      toast.success(t('Role saved'));
      backToList();
    },
    onError: (e: Error) => {
      setError(e.message);
      toast.apiError(e);
    },
  });

  /** Legacy `actions/role.php`: the name is required and unique. */
  const validate = (): string | null => {
    const name = form.name.trim();
    if (!name) return t('Role name is required');
    const clash = (rolesQ.data ?? []).find((r) => r.name === name && r.id !== roleId);
    if (clash) return t('There already exists a role with this Name');
    return null;
  };

  const save = () => {
    const problem = validate();
    setError(problem);
    if (problem) return;
    saveMutation.mutate();
  };

  return {
    isAuthenticated,
    canEdit,
    isNew,
    isLoading: !isNew && roleQ.isLoading,
    isError: !isNew && roleQ.isError,
    error: roleQ.error,
    refetch: () => {
      setDraft({});
      perms.reset();
      setError(null);
      void roleQ.refetch();
      void usersQ.refetch();
    },
    role,
    /** The stored name, for the page title (`Role - <name>`). */
    title: role?.name ?? '',
    form,
    setField,
    permRows: ROLE_EDITOR_ROWS.filter((r) => r.key !== 'snapshots' || showSnapshots),
    assignedUsers,
    perms,
    saveError: error,
    isSaving: saveMutation.isPending,
    save,
    cancel: backToList,
  };
}
