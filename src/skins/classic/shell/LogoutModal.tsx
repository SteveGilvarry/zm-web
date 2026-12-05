import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/common/Modal';
import { useZmConfig } from '@/features/config/useZmConfig';
import { ClassicButton } from '@/skins/classic/components';

interface ClassicLogoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  username: string | null;
  onLogout: () => void;
  /** Own user page; shown as Config when `ZM_USER_SELF_EDIT` is on. */
  onConfig: () => void;
}

/**
 * Legacy's logout modal (`ajax/modals/logout.php`), opened from the
 * account-circle link in the navbar: "<title> Logout", the current login,
 * then Logout, Config (only with `ZM_USER_SELF_EDIT`) and Cancel.
 */
export function ClassicLogoutModal({
  isOpen, onClose, username, onLogout, onConfig,
}: ClassicLogoutModalProps) {
  const { t } = useTranslation();
  const webTitle = useZmConfig('ZM_WEB_TITLE', 'ZoneMinder');
  const selfEdit = useZmConfig('ZM_USER_SELF_EDIT', false);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`${webTitle} ${t('Logout')}`}>
      <div className="text-sm text-zinc-800">
        <p>
          {username
            ? t("Current login is '{{username}}'", { username })
            : t('You are not logged in.')}
        </p>
        {/* Legacy lists the other logged-in users here for System viewers.
            zm-api removed /sessions (zm-api#198); the list returns when
            zm-api offers a route that gives username, IP and last access
            only. */}
        <div className="mt-4 flex justify-end gap-2 border-t border-zinc-200 pt-3">
          <ClassicButton onClick={onLogout}>{t('Logout')}</ClassicButton>
          {selfEdit && <ClassicButton onClick={onConfig}>{t('Config')}</ClassicButton>}
          <ClassicButton onClick={onClose}>{t('Cancel')}</ClassicButton>
        </div>
      </div>
    </Modal>
  );
}
