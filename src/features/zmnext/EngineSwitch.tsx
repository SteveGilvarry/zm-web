import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Monitor } from '@/types';
import { switchToZmNext, switchToZmc } from '@/api/zmnext';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useToast } from '@/components/common/toastStore';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { canChooseEngine, usesZmNext } from './engine';
import { refreshDetection } from './usePipeline';

/**
 * Which engine captures a monitor, and the button that changes it. Renders
 * nothing where there is no choice, so an installation without zm-next never
 * sees it. Not part of the form: it takes effect at once, so it asks first.
 */
export function EngineSwitch({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const onZmNext = usesZmNext(monitor);

  const change = useMutation({
    mutationFn: () => (onZmNext ? switchToZmc(monitor.id) : switchToZmNext(monitor.id)),
    onSuccess: () => {
      toast.success(onZmNext ? t('Switched to zmc.') : t('Switched to zm-next.'));
    },
    onError: toast.apiError,
    onSettled: () => {
      setAsking(false);
      for (const key of [['monitor', monitor.id], ['monitors'], ['monitorStatuses'], ['zmnext', monitor.id]]) {
        void qc.invalidateQueries({ queryKey: key });
      }
      refreshDetection(qc, monitor.id);
    },
  });

  if (!canChooseEngine(monitor)) return null;

  // zm-next opens Path as an RTSP URL, whatever the source type says.
  const noRtsp = !onZmNext && !/^rtsps?:\/\//i.test((monitor.path ?? '').trim());

  return (
    <section aria-label={t('Capture engine')}>
      <h4 className="text-label font-medium text-fg-muted pt-2 pb-1 mb-3 border-b border-border-subtle">
        {t('Capture engine')}
      </h4>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm text-fg">{onZmNext ? 'zm-next' : 'zmc'}</p>
          <p className="text-xs text-fg-dim mt-1">
            {noRtsp
              ? t('zm-next needs a Source path that starts with rtsp://. Save one to switch.')
              : onZmNext
                ? t('Captures, records and detects objects.')
                : t("ZoneMinder's own capture process. zm-next can run this monitor instead, and detects objects.")}
          </p>
        </div>
        <RequirePerm feature="monitors" level="Edit">
          <Button onClick={() => setAsking(true)} disabled={noRtsp || change.isPending}>
            {onZmNext ? t('Switch to zmc') : t('Switch to zm-next')}
          </Button>
        </RequirePerm>
      </div>
      <ConfirmDialog
        isOpen={asking}
        onClose={() => setAsking(false)}
        onConfirm={() => change.mutate()}
        isLoading={change.isPending}
        variant="warning"
        title={onZmNext ? t('Switch to zmc') : t('Switch to zm-next')}
        confirmText={t('Switch')}
        message={onZmNext
          ? t('Capture and recording stop for a moment while the engine changes. Zones added on zm-next may need their alarm settings filled in.')
          : t('Capture and recording stop for a moment while the engine changes. Saved settings stay as they are, and you can switch back.')}
      />
    </section>
  );
}
