import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { createUser, updateUser, type UserPermissionsInput } from '@/api/users';
import { useToast } from '@/components/common/toastStore';
import { zmLanguageOptions } from '@/i18n/zmLanguages';
import { useZmConfig } from '@/features/config/useZmConfig';
import type { User } from '@/types';
import { userHomeViewOptions } from './homeViews';
import { PERMISSION_NAMES, type PermissionName } from './permissions';

/** Legacy `user.php` input pattern for Username. */
export const USERNAME_PATTERN = /^[A-Za-z0-9_ .@]+$/;
export const USERNAME_PATTERN_SOURCE = '[A-Za-z0-9_ .@]+';

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(username);
}

export interface SelectOption {
  value: string;
  label: string;
}

/**
 * The Language picker: ZoneMinder stores the `web/lang/<file>` name, so the
 * values are those file names. '' is the site
 * default (legacy's blank option). A stored value the list does not know
 * is kept as its own option rather than silently rewritten.
 */
export function languageOptions(current: string | null | undefined, defaultLabel: string): SelectOption[] {
  const known = zmLanguageOptions();
  const options = [{ value: '', label: defaultLabel }, ...known];
  if (current && !known.some((o) => o.value === current)) options.push({ value: current, label: current });
  return options;
}

export interface AccountFormData {
  username: string;
  password: string;
  confirmPassword: string;
  name: string;
  email: string;
  phone: string;
  enabled: number;
  /** ZoneMinder language file name, '' for the site default. */
  language: string;
  /** '' is the site's `ZM_WEB_HOMEVIEW`. */
  homeView: string;
  apiEnabled: number;
  /** `Roles.Id` as select value; '' is legacy's "NoRole". */
  roleId: string;
}

/** What an admin may edit on any account. Self-edit (below) is a subset. */
export type AccountField = Exclude<keyof AccountFormData, 'confirmPassword'>;

/** '' (no role) → null; anything else → the role id. */
export function parseRoleId(value: string): number | null {
  const n = Number(value);
  return value !== '' && Number.isInteger(n) && n > 0 ? n : null;
}

/** `ZM_USER_SELF_EDIT` (legacy `actions/user.php`): password, language, home view only. */
const SELF_EDIT_FIELDS: ReadonlySet<AccountField> = new Set(['password', 'language', 'homeView']);

export interface AccountFormOptions {
  /**
   * Self-edit: the signed-in user editing their own row without System
   * Edit. Legacy saves password, language and home view and nothing else.
   */
  selfEdit?: boolean;
  /**
   * The form's global levels, sent in the same request as the account: all
   * of them for a new user, the changed ones for an edit, none on self-edit.
   */
  levels?: Readonly<Record<PermissionName, string>>;
  /**
   * Runs once the account is saved, with its id: the rows other routes
   * store. Rows that fail do not undo the account, so the form stays open
   * on it and says what was saved and what was not.
   */
  saveRest?: (userId: number) => Promise<PartialSave>;
}

/** Labels of the rows {@link AccountFormOptions.saveRest} saved and of those it could not. */
export interface PartialSave {
  saved: string[];
  failed: string[];
}

type UpdatePayload = Parameters<typeof updateUser>[1];

/**
 * The fields that differ from the stored row, as an `UpdateUserRequest`.
 * A blank password means "leave it"; self-edit drops everything legacy
 * would not save. A cleared language is '', since zm-api reads null as
 * "leave unchanged".
 */
export function editPatch(editing: User, form: AccountFormData, selfEdit: boolean): UpdatePayload {
  const patch: UpdatePayload = {};
  if (form.password) patch.password = form.password;
  if ((editing.language ?? '') !== form.language) patch.language = form.language;
  if ((editing.home_view ?? '') !== form.homeView) patch.home_view = form.homeView;
  if (selfEdit) return patch;
  if (editing.name !== form.name) patch.name = form.name;
  if (editing.email !== form.email) patch.email = form.email;
  if ((editing.phone ?? '') !== form.phone) patch.phone = form.phone;
  if (editing.enabled !== form.enabled) patch.enabled = form.enabled;
  if ((editing.api_enabled ?? 1) !== form.apiEnabled) patch.api_enabled = form.apiEnabled;
  const roleId = parseRoleId(form.roleId);
  if ((editing.role_id ?? null) !== roleId) patch.role_id = roleId;
  return patch;
}

/** The global levels that differ from the stored row. */
export function levelPatch(editing: User, levels: Readonly<Record<PermissionName, string>>): UserPermissionsInput {
  return Object.fromEntries(PERMISSION_NAMES.filter((k) => levels[k] !== editing[k]).map((k) => [k, levels[k]]));
}

/**
 * Form state + create/update mutation for the user editor's Account tab.
 * `target === null` means "create"; otherwise username is fixed and only
 * the fields that changed are sent (`editPatch`).
 */
export function useAccountForm(target: User | null, onSaved: () => void, options: AccountFormOptions = {}) {
  const { t } = useTranslation();
  const toast = useToast();
  // Set when the account was saved but some of its rows were not: from then
  // on the form edits that row, so a retry neither creates a second user nor
  // sends the account again.
  const [partlySaved, setPartlySaved] = useState<User | null>(null);
  const editing = partlySaved ?? target;
  const selfEdit = !!options.selfEdit && editing !== null;
  const [formData, setFormData] = useState<AccountFormData>({
    username: editing?.username || '',
    password: '',
    confirmPassword: '',
    name: editing?.name || '',
    email: editing?.email || '',
    phone: editing?.phone || '',
    enabled: editing?.enabled ?? 1,
    language: editing?.language ?? '',
    homeView: editing?.home_view ?? '',
    apiEnabled: editing?.api_enabled ?? 1,
    roleId: editing?.role_id != null ? String(editing.role_id) : '',
  });
  const [error, setError] = useState<string | null>(null);
  // `ZM_PASSWORD_MIN_LENGTH` (1.39.41, `b631d2efc`): legacy puts it on the
  // password inputs as `minlength`. 0 or unset means no minimum.
  const passwordMinLength = Math.max(0, useZmConfig('ZM_PASSWORD_MIN_LENGTH', 0));
  const passwordTooShort = !!formData.password && formData.password.length < passwordMinLength;

  const pendingPatch = (row: User): UpdatePayload => ({
    ...editPatch(row, formData, selfEdit),
    ...(options.levels && !selfEdit ? levelPatch(row, options.levels) : {}),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      let user: User;
      if (editing) {
        const patch = pendingPatch(editing);
        user = Object.keys(patch).length > 0 ? await updateUser(editing.id, patch) : editing;
      } else {
        const roleId = parseRoleId(formData.roleId);
        user = await createUser({
          username: formData.username,
          password: formData.password,
          name: formData.name,
          email: formData.email,
          enabled: formData.enabled,
          phone: formData.phone || undefined,
          language: formData.language || undefined,
          home_view: formData.homeView,
          api_enabled: formData.apiEnabled,
          ...(roleId != null ? { role_id: roleId } : {}),
          ...options.levels,
        });
      }
      const rest = await options.saveRest?.(user.id);
      return { user, rest };
    },
    onSuccess: ({ user, rest }) => {
      if (rest && rest.failed.length > 0) {
        setPartlySaved(user);
        setFormData((f) => ({ ...f, password: '', confirmPassword: '' }));
        const message = t('Saved: {{saved}}. Not saved: {{failed}}. Save again to retry what was not saved.', {
          saved: [t('the account and its global permissions'), ...rest.saved].join(', '),
          failed: rest.failed.join(', '),
        });
        setError(message);
        toast.error(message);
        return;
      }
      toast.success(editing ? t('User saved') : t('User created'));
      onSaved();
    },
    onError: (e: Error) => {
      // The account goes first, so when it fails nothing after it was sent.
      setError(options.saveRest ? t('Nothing was saved: {{message}}', { message: e.message }) : e.message);
      toast.apiError(e);
    },
  });

  const isSaving = saveMutation.isPending;

  const setField = <K extends keyof AccountFormData>(key: K, value: AccountFormData[K]) =>
    setFormData((f) => ({ ...f, [key]: value }));

  const toggleEnabled = () =>
    setFormData((f) => ({ ...f, enabled: f.enabled === 1 ? 0 : 1 }));
  const toggleApiEnabled = () =>
    setFormData((f) => ({ ...f, apiEnabled: f.apiEnabled === 1 ? 0 : 1 }));

  const usernameError =
    !editing && formData.username && !isValidUsername(formData.username)
      ? t('Username may only contain letters, digits, underscores, spaces, dots and @')
      : null;

  const submit = () => {
    setError(null);
    if (usernameError) {
      setError(usernameError);
      return;
    }
    if (passwordTooShort) {
      setError(t('Password must be at least {{count}} characters.', { count: passwordMinLength }));
      return;
    }
    if (formData.password && formData.password !== formData.confirmPassword) {
      setError(t('Passwords do not match.'));
      return;
    }
    if (editing && !options.saveRest && Object.keys(pendingPatch(editing)).length === 0) {
      onSaved();
      return;
    }
    saveMutation.mutate();
  };

  const submitDisabled =
    isSaving || !formData.username || !!usernameError || (!editing && !formData.password);

  /** Whether this form may change `field` — the username is fixed once created. */
  const canChange = (field: AccountField) =>
    field === 'username' ? editing === null : !selfEdit || SELF_EDIT_FIELDS.has(field);

  return {
    /** The row being edited; a user just created whose permissions partly failed counts. */
    current: editing,
    formData, setField, toggleEnabled, toggleApiEnabled, error, usernameError, isSaving, submitDisabled, submit,
    canChange, selfEdit, passwordMinLength: passwordMinLength || undefined,
    languages: languageOptions(editing?.language, t('Default')),
    homeViews: userHomeViewOptions(t, editing?.home_view),
  };
}
