import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { exportEvents, type ExportPart } from '@/api/eventVideos';
import { EXPORT_PART_KEYS, saveBlob } from './eventMedia';

export type ExportStatus =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; blob: Blob; filename: string }
  | { kind: 'error'; message: string };

export interface EventExportState {
  parts: Record<ExportPart, boolean>;
  togglePart: (part: ExportPart) => void;
  labels: Record<ExportPart, string>;
  status: ExportStatus;
  /** Something to export, something to put in it, and nothing running. */
  canExport: boolean;
  /** Build the archive and save it; `status` keeps it for the Download button. */
  run: () => Promise<void>;
}

/** The export form itself: which parts, the request, and its result. */
export function useEventExport(ids: number[]): EventExportState {
  const { t } = useTranslation();
  // Legacy starts with every part ticked (export.php, no session values).
  const [parts, setParts] = useState<Record<ExportPart, boolean>>({
    details: true, frames: true, images: true, video: true, misc: true,
  });
  const [status, setStatus] = useState<ExportStatus>({ kind: 'idle' });
  const include = EXPORT_PART_KEYS.filter((p) => parts[p]);

  return {
    parts,
    togglePart: (part) => setParts((prev) => ({ ...prev, [part]: !prev[part] })),
    labels: {
      details: t('Export Event Details'),
      frames: t('Export Frame Details'),
      images: t('Export Image Files'),
      video: t('Export Video Files (if present)'),
      misc: t('Export Other Files (if present)'),
    },
    status,
    canExport: ids.length > 0 && include.length > 0 && status.kind !== 'running',
    run: async () => {
      setStatus({ kind: 'running' });
      try {
        const { blob, filename } = await exportEvents({ ids, include });
        const name = filename || 'zmExport.zip';
        saveBlob(blob, name);
        setStatus({ kind: 'done', blob, filename: name });
      } catch (err) {
        setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    },
  };
}
