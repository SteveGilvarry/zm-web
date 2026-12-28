import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import type { BackToDefault } from './useBackToDefault';

export function BackToDefaultDialog({ state }: { state: BackToDefault }) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      isOpen={state.asking}
      onClose={state.cancel}
      onConfirm={state.confirm}
      isLoading={state.busy}
      variant="warning"
      title={t('Back to default')}
      confirmText={t('Back to default')}
      message={t('Its own stages are deleted, and the monitor follows its detection settings and Analysing again.')}
    />
  );
}
