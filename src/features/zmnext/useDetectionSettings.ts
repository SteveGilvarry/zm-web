import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiClientError } from '@/api/client';
import { clearMonitorDetection, getMonitorDetection, saveMonitorDetection, type DetectionModel } from '@/api/zmnext';
import {
  checkSettings, errorsFromDetails, isRecord, type SettingErrors, type SettingSchema, type Settings,
} from './schema/pluginSchema';
import { usePlugins } from './usePlugins';

/** The detector zm-api builds a pipeline around, and the settings of it a monitor may set for itself. */
const DETECTOR = 'decode_detect';
/** In the order to show them. */
const DETECTION_SETTINGS = [
  'class_filter', 'conf_threshold', 'still_after', 'roi_motion', 'motion_events', 'max_fps',
  'model_path', 'input_size', 'stream_filter', 'hw', 'motion',
];

/**
 * What `value` falls back on. zm-api worked `defaults` out for the `saved`
 * model, and a model built for one picture size brings that size along.
 */
export function defaultsFor(value: Settings, saved: Settings, defaults: Settings, models: DetectionModel[]): Settings {
  const modelOf = (s: Settings) => s.model_path ?? defaults.model_path;
  const sizeOf = (name: unknown) => models.find((m) => m.name === name)?.input_size;
  if (modelOf(value) === modelOf(saved)) return defaults;
  const side = sizeOf(modelOf(value));
  if (side != null) return { ...defaults, input_size: side };
  // The server's own size, unless the saved model's stands in its place: then it isn't known, so show none.
  const hidden = modelOf(saved) !== defaults.model_path && sizeOf(modelOf(saved)) != null;
  return hidden ? { ...defaults, input_size: '' } : defaults;
}

const NOTHING: Settings = {};
const NO_ERRORS: SettingErrors = {};

/** A zm-next monitor's detection settings, with a draft of the changes. Null, for a monitor on zmc, asks nothing. */
export function useDetectionSettings(monitorId: number | null) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const enabled = monitorId != null;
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
  const applies = q.data?.applies;
  const offered = useMemo(
    () => new Set(DETECTION_SETTINGS.filter((k) => applies?.includes(k) ?? true)),
    [applies],
  );
  const changeCount = draft == null ? 0
    : [...new Set([...Object.keys(draft), ...Object.keys(saved)])]
        .filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k])).length;

  return {
    /** Null while there is nothing to edit: still loading, an older zm-api, or a stored pipeline in charge. */
    form: schema && q.data?.in_use ? {
      schema,
      models,
      value,
      only: offered,
      inherited: defaultsFor(value, saved, q.data.defaults ?? q.data.effective ?? NOTHING, models),
      errors,
    } : null,
    loading: loading || (schema != null && q.isLoading),
    /** They exist, and could not be read. */
    failed: q.isError,
    refetch: () => { if (schema) void q.refetch(); },
    /** A pipeline stored for this monitor is in charge, so these settings do nothing. */
    stored: q.data?.in_use === false,
    /** This server's stages can be shown and edited. */
    hasStages: available === true,
    changeCount,
    change: (edited: Settings) => {
      let next = edited;
      if (edited.model_path !== value.model_path && models.find((m) => m.name === edited.model_path)?.input_size != null) {
        // The size set for the last model would be refused with this one.
        next = { ...edited };
        delete next.input_size;
      }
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
    save: async () => {
      if (monitorId == null) return;
      try {
        // The answer is what is set now: with it in place, nothing is left to re-read before the next save.
        const now = Object.keys(value).length === 0
          ? await clearMonitorDetection(monitorId)
          : await saveMonitorDetection(monitorId, value);
        qc.setQueryData(['zmnext-detection', monitorId], now);
      } catch (e) {
        if (e instanceof ApiClientError) setErrors(errorsFromDetails(e.details));
        throw e;
      }
      setDraft(null);
      setErrors(NO_ERRORS);
      void qc.invalidateQueries({ queryKey: ['zmnext-pipeline', monitorId] });
    },
    reset: () => {
      setDraft(null);
      setErrors(NO_ERRORS);
    },
  };
}

export type DetectionState = ReturnType<typeof useDetectionSettings>;
