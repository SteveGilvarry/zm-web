import { useTranslation } from 'react-i18next';
import { useZmConfigTable } from '@/features/config/useZmConfig';
import { versionState, type VersionStatus, type VersionTone } from './versionState';

/**
 * `getZMVersionHTML` for any shell: the version's state from the `ZM_DYN_*`
 * config rows, and the tooltip legacy hangs on it (`RunLocalUpdate`,
 * `UpdateAvailable` or `UpdateNotNecessary`).
 */
export function useVersionState(version: string | undefined): {
  tone: VersionTone;
  status: VersionStatus;
  title: string;
  lastVersion: string;
} {
  const { t } = useTranslation();
  const { data: configs } = useZmConfigTable();
  const ver = versionState({
    version,
    dbVersion: configs?.ZM_DYN_DB_VERSION,
    lastVersion: configs?.ZM_DYN_LAST_VERSION,
    checkForUpdates: configs?.ZM_CHECK_FOR_UPDATES === '1',
    nextReminder: Number(configs?.ZM_DYN_NEXT_REMINDER ?? 0) || 0,
  });
  const title = ver.status === 'db-upgrade'
    ? t('Please run zmupdate.pl to update')
    : ver.status === 'update-available'
      ? t('An update to ZoneMinder is available.')
      : t('No update is necessary.');
  return { ...ver, title, lastVersion: configs?.ZM_DYN_LAST_VERSION ?? '' };
}
