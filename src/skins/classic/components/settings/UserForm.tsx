import { useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eye, EyeOff, RefreshCw } from 'lucide-react';

import { MobileAppQr } from '@/features/users/MobileAppQr';
import { USERNAME_PATTERN_SOURCE } from '@/features/users/useAccountForm';
import { useRoleOptions } from '@/features/users/useRoleOptions';
import { legacyUserProblems, useUserForm, type LegacyUserProblem } from '@/features/users/useUserForm';
import { permLevelLabel, rolePermLabel } from '@/features/roles/roleFields';
import type { User } from '@/types';
import {
  ClassicGroupPermissions, ClassicMonitorPermissions, classicFieldset, classicLegend, classicRowTd, classicRowTh,
} from './PermissionTables';
import { ClassicButton, classicInput, classicLink } from './primitives';

type Form = ReturnType<typeof useUserForm>;
const wide = clsx(classicInput, 'w-full disabled:bg-zinc-100 disabled:text-zinc-500');

function Row({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row" className={classicRowTh}><label htmlFor={htmlFor}>{label}</label></th>
      <td className={classicRowTd}>{children}</td>
    </tr>
  );
}

/** A password input with legacy's visibility toggle in the input group. */
function PasswordInput({ id, value, onChange, minLength }: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  minLength?: number;
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <span className="flex">
      <input
        id={id}
        type={shown ? 'text' : 'password'}
        value={value}
        minLength={minLength}
        autoComplete="new-password"
        onChange={(e) => onChange(e.target.value)}
        className={clsx(classicInput, 'flex-1 min-w-0 rounded-e-none')}
      />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? t('Hide password') : t('Show password')}
        aria-controls={id}
        className="px-2 border border-s-0 border-zinc-400 rounded-e-sm bg-zinc-100 text-zinc-700"
      >
        {shown ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
      </button>
    </span>
  );
}

function RoleCell({ form, storedRoleId, onEditRole }: { form: Form; storedRoleId: number | null; onEditRole: (id: number) => void }) {
  const { t } = useTranslation();
  const { formData, setField } = form.account;
  const options = useRoleOptions(formData.roleId);
  return (
    <span className="flex items-center gap-2">
      <select id="user-role" value={formData.roleId} onChange={(e) => setField('roleId', e.target.value)} className={wide}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {/* The stored role, not an unsaved pick. */}
      {storedRoleId != null && (
        <button type="button" className={clsx(classicLink, 'text-sm')} onClick={() => onEditRole(storedRoleId)}>
          {t('Edit')}
        </button>
      )}
    </span>
  );
}

function LevelSelects({ form, rows }: { form: Form; rows: Form['levelRows'] }) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-sm text-zinc-800">
      <tbody>
        {rows.map((r) => (
          <Row key={r.key} label={rolePermLabel(t, r.key)} htmlFor={`user-${r.key}`}>
            <select
              id={`user-${r.key}`}
              value={form.levels[r.key]}
              onChange={(e) => form.setLevel(r.key, e.target.value)}
              className={wide}
            >
              {r.levels.map((lv) => <option key={lv} value={lv}>{permLevelLabel(t, lv)}</option>)}
            </select>
          </Row>
        ))}
      </tbody>
    </table>
  );
}

const LEFT_LEVELS = new Set(['stream', 'events', 'snapshots', 'control']);

/**
 * Legacy `?view=user&uid=`: one page holding the whole account, saved with
 * one button. Max Bandwidth is left out, as everywhere in this UI. A user
 * editing their own account gets the account part alone, and changes the
 * password through the route that asks for the current one.
 */
export function ClassicUserForm({ editing, selfEdit, onClose, onRefresh, onEditRole, onChangePassword }: {
  editing: User | null;
  selfEdit: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onEditRole: (roleId: number) => void;
  onChangePassword: () => void;
}) {
  const { t } = useTranslation();
  const form = useUserForm(editing, onClose, { selfEdit });
  const { account } = form;
  const { formData, setField, current } = account;
  const adminOnly = selfEdit ? { disabled: true, title: t('Only an administrator can change this') } : {};

  const problemText: Record<LegacyUserProblem, string> = {
    username: t('You must supply a username'),
    confirm: t('You must confirm the password'),
    mismatch: t('The new and confirm passwords are different'),
    password: t('You must supply a password'),
  };
  const save = () => {
    const problems = legacyUserProblems({ ...formData, isNew: !current, hasUsername: !selfEdit });
    if (problems.length > 0) window.alert(problems.map((p) => problemText[p]).join('\n'));
    else account.submit();
  };

  return (
    <form
      className="max-w-screen-xl mx-auto space-y-4"
      aria-label={t('User')}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1">
          <ClassicButton onClick={onClose} title={t('Back')} aria-label={t('Back')}>
            <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
          </ClassicButton>
          <ClassicButton onClick={onRefresh} title={t('Refresh')} aria-label={t('Refresh')}>
            <RefreshCw size={14} aria-hidden />
          </ClassicButton>
        </div>
        <h2 className="flex-1 text-center text-xl font-semibold text-zinc-800">{`${t('User')} - ${current?.username ?? ''}`}</h2>
        <div className="flex items-center gap-1">
          <ClassicButton type="submit" tone="primary" disabled={account.isSaving || (!selfEdit && form.tables.isLoading)}>{t('Save')}</ClassicButton>
          <ClassicButton onClick={onClose}>{t('Cancel')}</ClassicButton>
        </div>
      </div>

      {account.error && (
        <div role="alert" className="px-3 py-2 text-sm border border-[#f5c6cb] bg-[#f8d7da] text-[#721c24] rounded-sm">
          {account.error}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <fieldset className={classicFieldset}>
          <legend className={classicLegend}>{t('Account Details')}</legend>
          <table className="w-full text-sm text-zinc-800">
            <tbody>
              {!selfEdit && (
                <Row label={t('Username')} htmlFor="user-username">
                  <input
                    id="user-username"
                    type="text"
                    maxLength={64}
                    pattern={USERNAME_PATTERN_SOURCE}
                    placeholder={t('New User')}
                    value={formData.username}
                    // Legacy locks only `admin`; zm-api has no rename for anyone.
                    readOnly={!account.canChange('username')}
                    onChange={(e) => setField('username', e.target.value)}
                    className={clsx(wide, 'read-only:bg-zinc-100')}
                  />
                </Row>
              )}
              {selfEdit ? (
                <tr>
                  <th scope="row" className={classicRowTh}>{t('Password')}</th>
                  <td className={classicRowTd}><ClassicButton onClick={onChangePassword}>{t('Change password')}</ClassicButton></td>
                </tr>
              ) : (
                <>
                  <Row label={t('New Password')} htmlFor="user-password">
                    <PasswordInput
                      id="user-password"
                      value={formData.password}
                      minLength={account.passwordMinLength}
                      onChange={(v) => setField('password', v)}
                    />
                  </Row>
                  <Row label={t('Confirm Password')} htmlFor="user-confirm">
                    <PasswordInput id="user-confirm" value={formData.confirmPassword} onChange={(v) => setField('confirmPassword', v)} />
                  </Row>
                </>
              )}
              <Row label={t('Full Name')} htmlFor="user-name">
                <input id="user-name" type="text" maxLength={64} value={formData.name} onChange={(e) => setField('name', e.target.value)} className={wide} {...adminOnly} />
              </Row>
              <Row label={t('Email Address')} htmlFor="user-email">
                <input id="user-email" type="email" maxLength={64} value={formData.email} onChange={(e) => setField('email', e.target.value)} className={wide} {...adminOnly} />
              </Row>
              <Row label={t('Phone')} htmlFor="user-phone">
                <input id="user-phone" type="tel" value={formData.phone} onChange={(e) => setField('phone', e.target.value)} className={wide} {...adminOnly} />
              </Row>
            </tbody>
          </table>
        </fieldset>

        <fieldset className={classicFieldset}>
          <legend className={classicLegend}>{t('Preferences')}</legend>
          <table className="w-full text-sm text-zinc-800">
            <tbody>
              <Row label={t('Language')} htmlFor="user-language">
                <select id="user-language" value={formData.language} onChange={(e) => setField('language', e.target.value)} className={wide}>
                  {account.languages.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Row>
              <Row label={t('Home View')} htmlFor="user-homeview">
                <select id="user-homeview" value={formData.homeView} onChange={(e) => setField('homeView', e.target.value)} className={wide}>
                  {account.homeViews.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Row>
              {!selfEdit && (
                <>
                  <Row label={t('Enabled')} htmlFor="user-enabled">
                    <select id="user-enabled" value={formData.enabled} onChange={(e) => setField('enabled', Number(e.target.value))} className={wide}>
                      <option value={0}>{t('No')}</option>
                      <option value={1}>{t('Yes')}</option>
                    </select>
                  </Row>
                  <Row label={t('Role')} htmlFor="user-role">
                    <RoleCell form={form} storedRoleId={current?.role_id ?? null} onEditRole={onEditRole} />
                  </Row>
                </>
              )}
            </tbody>
          </table>
        </fieldset>
      </div>

      {form.qrUsername && <MobileAppQr username={form.qrUsername} />}

      {!selfEdit && (
        <>
          <div className="grid gap-4 lg:grid-cols-2 items-start">
            <fieldset className={classicFieldset}>
              <legend className={classicLegend}>{t('Global Permissions')}</legend>
              <div className="grid gap-x-4 md:grid-cols-2 items-start">
                <LevelSelects form={form} rows={form.levelRows.filter((r) => LEFT_LEVELS.has(r.key))} />
                <LevelSelects form={form} rows={form.levelRows.filter((r) => !LEFT_LEVELS.has(r.key))} />
              </div>
            </fieldset>
            <ClassicGroupPermissions tables={form.tables} />
          </div>
          <ClassicMonitorPermissions tables={form.tables} effectiveLevel={form.effectiveLevel} />
        </>
      )}
    </form>
  );
}
