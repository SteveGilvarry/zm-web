import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MonitorCreatePayload } from '@/api/monitors-crud';

// Code-split: the wizard is only fetched when an operator opens it.
const DiscoveryDialog = lazy(() => import('@/features/monitors/discovery/DiscoveryDialog'));

/**
 * Legacy console `SCAN NETWORK` (console.php:175) as the modern skin has it:
 * opens the camera discovery wizard. (Classic opens legacy's own table,
 * `ClassicAddMonitors`.) Callers show it to Monitors editors only, as legacy does.
 *
 * Legacy also hides it unless `ZM_PATH_ARP` or `ZM_PATH_ARP_SCAN` is set.
 * Those are build settings in zm.conf, not Config rows, so zm-api cannot
 * report them, and its scan is ONVIF WS-Discovery, which needs no arp
 * binary. The button therefore shows wherever the operator may edit.
 *
 * Each skin draws its own button through `trigger`.
 */
export function ScanNetworkButton({ onEditFirst, trigger }: {
  /** "Edit first" on a discovered profile: open the Add editor with it. */
  onEditFirst?: (prefill: Partial<MonitorCreatePayload>) => void;
  trigger: (open: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  return (
    <>
      {trigger(() => setOpen(true))}
      {open && (
        <Suspense fallback={null}>
          <DiscoveryDialog
            open
            onClose={() => setOpen(false)}
            onEditFirst={onEditFirst}
            // "Add camera" wrote a monitor: the list behind the dialog shows it.
            onCreated={() => qc.invalidateQueries({ queryKey: ['monitors'] })}
          />
        </Suspense>
      )}
    </>
  );
}
