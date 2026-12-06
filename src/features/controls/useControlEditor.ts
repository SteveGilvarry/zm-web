import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { createControl, updateControl, type Control } from '@/api/controls';
import { useToast } from '@/components/common/toastStore';
import {
  CONTROL_FIELD_KEYS,
  CONTROL_TABS,
  controlToForm,
  emptyControlForm,
  formToPayload,
  type ControlFieldKey,
  type ControlFormValues,
  type ControlTabKey,
} from './controlFields';

/**
 * Form state for one PTZ control profile. `editing === null` creates
 * (`POST /controls`); otherwise PATCHes the row with every field, so an
 * unticked flag is written as 0 rather than left out. `seed` prefills a
 * create (legacy Clone), so the copy is POSTed as a new row.
 *
 * Mount it keyed on the profile id so switching rows resets the form.
 */
export function useControlEditor(
  editing: Control | null,
  onSaved: (saved: Control) => void,
  seed: Control | null = null,
) {
  const { t } = useTranslation();
  const toast = useToast();
  const [values, setValues] = useState<ControlFormValues>(() => {
    const from = editing ?? seed;
    return from ? controlToForm(from) : emptyControlForm();
  });
  const [tab, setTab] = useState<ControlTabKey>('main');
  const [dirty, setDirty] = useState(false);

  const setField = (key: ControlFieldKey, value: string | number | null) => {
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
  };
  const toggleFlag = (key: ControlFieldKey) => setField(key, values[key] ? 0 : 1);

  const save = useMutation({
    mutationFn: () => {
      const payload = formToPayload(values);
      return editing ? updateControl(editing.id, payload) : createControl({ ...seedExtras(seed), ...payload });
    },
    onSuccess: (saved) => {
      toast.success(editing ? t('Control profile saved') : t('Control profile created'));
      setDirty(false);
      onSaved(saved);
    },
    onError: (err) => toast.apiError(err),
  });

  const name = typeof values.name === 'string' ? values.name.trim() : '';
  /** Legacy and the backend both require only a name. */
  const validationError = name ? null : t('Name is required');

  return {
    values,
    setField,
    toggleFlag,
    tab,
    setTab,
    tabs: CONTROL_TABS,
    dirty,
    submit: () => {
      if (validationError) {
        setTab('main');
        return;
      }
      save.mutate();
    },
    isSaving: save.isPending,
    submitDisabled: save.isPending || !!validationError,
    validationError,
  };
}

/**
 * The seed's fields the form does not show (`can_auto_scan`, `num_scan_paths`),
 * so a clone copies them too instead of letting the server default them.
 */
function seedExtras(seed: Control | null): Partial<Control> {
  if (!seed) return {};
  const shown = new Set<string>([...CONTROL_FIELD_KEYS, 'id', 'type']);
  return Object.fromEntries(Object.entries(seed).filter(([key]) => !shown.has(key))) as Partial<Control>;
}
