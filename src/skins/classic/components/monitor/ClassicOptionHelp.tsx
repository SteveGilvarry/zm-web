import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/common/Modal';
import { ClassicButton } from '../Button';

/**
 * Legacy `makeHelpLink` and its dialog (`ajax/modals/optionhelp.php`): a
 * "(?)" that opens "Option Help", headed by the help text's key without its
 * `ZM_` prefix, with the text and a Close button.
 */
export function ClassicOptionHelp({ optionKey, field, help }: { optionKey: string; field: string; help: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={t('Help for {{field}}', { field })}
        className="ms-1 text-[#337ab7] hover:underline"
      >
        (?)
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title={t('Option Help')}>
        <h3 className="mb-2 text-lg break-words">{optionKey.replace(/^ZM_/, '')}</h3>
        <p className="mb-3 text-sm">{help}</p>
        <div className="flex justify-end">
          <ClassicButton onClick={() => setOpen(false)}>{t('Close')}</ClassicButton>
        </div>
      </Modal>
    </>
  );
}
