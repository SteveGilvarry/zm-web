import { useState } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Lock, Loader2, RotateCcw, Save } from 'lucide-react';
import { TypedConfigInput } from '@/features/settings/TypedConfigInput';
import { configDefaultValue, formatConfigValue, isAtDefault } from '@/features/settings/configFormat';
import { configFileValue, isFileSet, type ConfigLock } from '@/features/settings/configRequires';
import type { ZmConfig } from '@/types';

export function ConfigRow({
  config,
  isEditing,
  editValue,
  editError = null,
  onEditValueChange,
  onStartEdit,
  onSave,
  onCancel,
  onReset,
  isSaving,
  dirtyValue,
  lock,
}: {
  config: ZmConfig;
  isEditing: boolean;
  editValue: string;
  /** Pattern-validation message for the value being edited; blocks Save. */
  editError?: string | null;
  onEditValueChange: (v: string) => void;
  onStartEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  /** Write `default_value` back. Omit to hide the reset control. */
  onReset?: () => void;
  isSaving: boolean;
  /** A value typed but not yet written (see "Save all"); shown in place of the stored one. */
  dirtyValue?: string;
  /**
   * Why the row cannot be changed (`configLock`). Omitted, the row's own
   * `readonly` flag decides, as before.
   */
  lock?: ConfigLock;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const effectiveLock: ConfigLock = lock !== undefined ? lock : config.readonly === 1 ? 'readonly' : null;
  const isReadonly = effectiveLock !== null;
  // `private` rows (ZM_AUTH_HASH_SECRET, reCAPTCHA keys) and password-typed rows never render their value.
  const isSecret = config.private === 1 || config.type === 'password';
  // Set in zm.conf or conf.d: shown with the value in effect, never editable.
  const fileSet = isFileSet(config);
  const shownConfig = fileSet ? { ...config, value: configFileValue(config.value, config.type) } : config;
  const canReset = !!onReset && !isReadonly && !isAtDefault(config);
  const defaultValue = configDefaultValue(config);

  return (
    <>
      <tr className="group hover:bg-surface-2 transition-colors">
        <td className="px-4 py-2 align-top">
          <div className="flex items-center gap-2">
            {config.help && (
              <button
                onClick={() => setExpanded(!expanded)}
                aria-label={expanded ? t('Hide help') : t('Show help')}
                aria-expanded={expanded}
                className="text-fg-dim hover:text-fg transition-colors flex-shrink-0"
              >
                {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} className="rtl:-scale-x-100" />}
              </button>
            )}
            {!config.help && <span className="w-3" />}
            <span className="font-mono text-xs text-fg">{config.name}</span>
            {isReadonly && <Lock size={11} className="text-fg-dim flex-shrink-0" aria-label={t('Read-only')} />}
          </div>
          {config.prompt && (
            <p className="ps-5 mt-0.5 text-xs leading-snug text-fg-dim">{config.prompt}</p>
          )}
          {effectiveLock === 'file' && (
            <p className="ps-5 mt-0.5 text-xs leading-snug text-fg-muted" data-testid="config-lock-note">
              {isSecret
                ? t('Set by the system owner in {{file}}. The value is not shown.', { file: config.source_file ?? '' })
                : t('Set by the system owner in {{file}}.', { file: config.source_file ?? '' })}
            </p>
          )}
          {effectiveLock === 'requires' && (
            <p className="ps-5 mt-0.5 text-xs leading-snug text-fg-muted" data-testid="config-lock-note">
              {t('Needs {{requires}}', { requires: (config.requires ?? '').split(';').filter((c) => c.trim()).join(', ') })}
            </p>
          )}
        </td>
        <td className="px-4 py-2 align-top">
          {isEditing ? (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <TypedConfigInput
                  config={config}
                  label={config.name}
                  value={editValue}
                  onChange={onEditValueChange}
                  onCommit={onSave}
                  onCancel={onCancel}
                  autoFocus
                />
                <button
                  onClick={onSave}
                  disabled={isSaving || !!editError}
                  aria-label={t('Save')}
                  className="p-1 rounded text-accent hover:bg-accent/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                </button>
              </div>
              {editError && (
                <p role="alert" className="text-xs text-danger">{editError}</p>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span
                onClick={isReadonly ? undefined : onStartEdit}
                className={clsx(
                  'text-xs font-mono block truncate max-w-[400px]',
                  isReadonly
                    ? 'text-fg-dim'
                    : 'text-fg-muted cursor-pointer hover:text-fg transition-colors'
                )}
                title={isSecret ? undefined : (dirtyValue ?? shownConfig.value)}
              >
                {dirtyValue !== undefined
                  ? (isSecret ? '••••••••' : formatConfigValue({ ...config, value: dirtyValue }))
                  : shownConfig.value
                    ? (isSecret ? '••••••••' : formatConfigValue(shownConfig))
                    : <span className="italic text-fg-dim">{t('empty')}</span>}
              </span>
              {/* Unsaved is state: this row differs from what the server holds. */}
              {dirtyValue !== undefined && (
                <span className="text-xs px-1 rounded bg-warn/15 text-warn" title={t('Unsaved')}>{t('unsaved')}</span>
              )}
              {canReset && (
                <button
                  onClick={onReset}
                  disabled={isSaving}
                  aria-label={t('Reset {{name}} to default', { name: config.name })}
                  title={t('Reset to default ({{value}})', { value: isSecret ? '••••' : defaultValue })}
                  className="p-1 rounded text-fg-dim opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-fg hover:bg-surface-2 transition-all"
                >
                  {isSaving ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                </button>
              )}
            </div>
          )}
        </td>
      </tr>
      {expanded && config.help && (
        <tr>
          <td colSpan={2} className="px-4 py-2 bg-surface-2">
            <p className="text-xs text-fg-muted ps-5 whitespace-pre-line">{config.help.trim()}</p>
          </td>
        </tr>
      )}
    </>
  );
}
