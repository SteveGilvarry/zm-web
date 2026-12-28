import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clearMonitorPipeline } from '@/api/zmnext';
import { useToast } from '@/components/common/toastStore';

/** Forget a monitor's stored pipeline, after asking. It follows its own settings again. */
export function useBackToDefault(monitorId: number, onDone?: () => void) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const clear = useMutation({
    mutationFn: () => clearMonitorPipeline(monitorId),
    onSuccess: async () => {
      // Until these are in, the page still shows the stages that are gone.
      await Promise.all(['zmnext-pipeline', 'zmnext-detection', 'zmnext'].map((key) => qc.invalidateQueries({ queryKey: [key, monitorId] })));
      setAsking(false);
      onDone?.();
      toast.success(t('Back to the default stages.'));
    },
    onError: (e) => {
      setAsking(false);
      toast.apiError(e);
    },
  });
  return { asking, ask: () => setAsking(true), cancel: () => setAsking(false), confirm: () => clear.mutate(), busy: clear.isPending };
}

export type BackToDefault = ReturnType<typeof useBackToDefault>;
