import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiClientError } from '@/api/client';
import { clearMonitorDetection, getMonitorDetection, saveMonitorDetection } from '@/api/zmnext';
import {
  checkSettings, errorsFromDetails, isRecord, type SettingErrors, type SettingSchema, type Settings,
} from './schema/pluginSchema';
import { usePlugins } from './usePlugins';

/** The detector zm-api builds a pipeline around, and the settings of it a monitor may set for itself. */
const DETECTOR = 'decode_detect';
export const DETECTION_SETTINGS: ReadonlySet<string> = new Set([
  'model_path', 'input_size', 'conf_threshold', 'class_filter', 'roi_motion', 'motion_events', 'motion',
  'max_fps', 'still_after', 'hw', 'stream_filter',
]);

const NOTHING: Settings = {};
const NO_ERRORS: SettingErrors = {};

/**
 * A zm-next monitor's detection settings, as a draft the monitor editor saves
 * with everything else. `load` holds the requests back until they are wanted;
 * nothing is asked about a monitor on zmc.
 */
export function useDetectionSettings(monitorId: number | null, load: boolean) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const enabled = load && monitorId != null;
  const { plugins, models, available, loading } = usePlugins(enabled);
  const schema = useMemo(() => {
    const s = plugins.find((p) => p.kind === DETECTOR)?.schema;
    return isRecord(s) && isRecord(s.properties) ? (s as SettingSchema) : null;
  }, [plugins]);
  const q = useQuery({
    queryKey: ['zmnext-detection', monitorId],
    queryFn: () => getMonitorDetection(monitorId!),
    enabled: enabled && schema != null,
    staleTime: 60_000,
  });

  // null = untouched, so a refetch shows through until something is changed.
  const [draft, setDraft] = useState<Settings | null>(null);
  const [errors, setErrors] = useState<SettingErrors>(NO_ERRORS);
  const saved = q.data?.settings ?? NOTHING;
  const value = draft ?? saved;
  const changeCount = draft == null ? 0
    : [...new Set([...Object.keys(draft), ...Object.keys(saved)])]
        .filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k])).length;

  return {
    /** Null while there is nothing to edit: still loading, an older zm-api, or a stored pipeline in charge. */
    form: schema && q.data?.in_use ? {
      schema,
      models,
      value,
      inherited: q.data.defaults ?? q.data.effective ?? NOTHING,
      errors,
    } : null,
    loading: loading || (schema != null && q.isLoading),
    available,
    changeCount,
    errorCount: Object.keys(errors).length,
    change: (next: Settings) => {
      setDraft(next);
      // Once something has been refused, fixing it clears its message.
      if (errors !== NO_ERRORS && schema) {
        const now = checkSettings(schema, next, t);
        setErrors(Object.keys(now).length > 0 ? now : NO_ERRORS);
      }
    },
    /** False, with the settings marked, when something can't be saved as it is. */
    check: (): boolean => {
      if (changeCount === 0 || !schema) return true;
      const now = checkSettings(schema, value, t);
      setErrors(Object.keys(now).length > 0 ? now : NO_ERRORS);
      return Object.keys(now).length === 0;
    },
    persist: async () => {
      if (monitorId == null) return;
      try {
        if (Object.keys(value).length === 0) await clearMonitorDetection(monitorId);
        else await saveMonitorDetection(monitorId, value);
      } catch (e) {
        if (!(e instanceof ApiClientError)) throw e;
        setErrors(errorsFromDetails(e.details));
        // Without the details: a setting can share its name with one of the monitor's own fields.
        throw new ApiClientError(e.message, e.status);
      }
    },
    settle: async () => {
      setErrors(NO_ERRORS);
      void qc.invalidateQueries({ queryKey: ['zmnext-pipeline', monitorId] });
      await qc.invalidateQueries({ queryKey: ['zmnext-detection', monitorId] });
      setDraft(null);
    },
    reset: () => {
      setDraft(null);
      setErrors(NO_ERRORS);
    },
  };
}

export type DetectionState = ReturnType<typeof useDetectionSettings>;
