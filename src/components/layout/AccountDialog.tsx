import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';

interface AccountDialogProps {
  isOpen: boolean;
  onClose: () => void;
  username: string | null;
  /** Absent when users may not edit their own account (`ZM_USER_SELF_EDIT` off). */
  onChangePassword?: () => void;
  onLogout: () => void;
}

/**
 * The modern shell's account sheet: who is signed in, change password
 * (where the box lets users edit their own account) and log out.
 */
export function AccountDialog({
  isOpen, onClose, username, onChangePassword, onLogout,
}: AccountDialogProps) {
  const { t } = useTranslation();

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Account')}>
      <div className="space-y-4 text-sm">
        <p className="text-fg">
          {username ? t('Signed in as {{username}}', { username }) : t('You are not logged in.')}
        </p>
        {/* Legacy's logout modal lists the other logged-in users here for
            System viewers. zm-api removed /sessions (zm-api#198); the list
            returns when zm-api offers a route that gives username, IP and
            last access only. */}
        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          {onChangePassword && (
            <Button variant="ghost" size="sm" onClick={onChangePassword}>{t('Change password')}</Button>
          )}
          <Button variant="ghost" size="sm" onClick={onLogout}>{t('Log out')}</Button>
          <Button variant="secondary" size="sm" onClick={onClose}>{t('Close')}</Button>
        </div>
      </div>
    </Modal>
  );
}
