import { useTranslation } from 'react-i18next';
import type { PipelineEditorState } from './usePipelineEditor';

/** Save, Reset and Back to default, as each skin draws its buttons. */
export function usePipelineActions(page: PipelineEditorState) {
  const { t } = useTranslation();
  if (!page.available || !page.canEdit) return [];
  // The text has its own two buttons, and isn't the stages yet.
  const typing = page.json != null;
  return [
    ...(page.stored ? [{ key: 'clear', label: t('Back to default'), run: page.backToDefault.ask, disabled: page.busy, primary: false }] : []),
    { key: 'reset', label: t('Reset'), run: page.reset, disabled: page.busy || !page.changed || typing, primary: false },
    { key: 'save', label: t('Save'), run: page.save, disabled: page.busy || !page.changed || typing || page.empty || !page.canSave, primary: true },
  ];
}
