import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ApiClientError, apiErrorMessage } from '@/api/client';
import { getMonitor } from '@/api/monitors';
import {
  checkMonitorPipeline, clearMonitorPipeline, getMonitorDetection, saveMonitorPipeline, type MonitorPipeline, type PipelineProblem,
} from '@/api/zmnext';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import { HAS_DEFAULT_MODEL } from '../detectors';
import { usesZmNext } from '../engine';
import { checkSettings, errorsFromDetails, isRecord, modelName, type Settings } from '../schema/pluginSchema';
import { usePipeline } from '../usePipeline';
import { usePlugins } from '../usePlugins';
import { describePlugins } from './plugins';
import {
  addStage, betterFormat, cannotRead, changeStage, errorsByStage, graphFromStages, missingSource, parentsFor, placeStages,
  stagesFromGraph, withStage, withoutStage, wrongFormat, type Placed, type Stage, type StageErrors,
} from './stages';

const NONE: Stage[] = [];
const NOTHING: Settings = {};
const NO_ERRORS: StageErrors = {};
const asText = (stages: Stage[]) => JSON.stringify(graphFromStages(stages));

/** State and verbs of a monitor's pipeline editor, for both skins. */
export function usePipelineEditor(monitorId: number) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = usePerms();
  const canEdit = can('monitors', 'Edit');

  const monitorQ = useQuery({ queryKey: ['monitor', monitorId], queryFn: () => getMonitor(monitorId) });
  const monitor = monitorQ.data;
  const onZmNext = usesZmNext(monitor);
  const { plugins, models, available, loading: pluginsLoading } = usePlugins(onZmNext);
  const infos = useMemo(() => describePlugins(plugins), [plugins]);
  const pipelineQ = usePipeline(available ? monitor : undefined);
  // Only for the name of the server's own model, which a detector that names none runs. The editor works without it.
  const detectionQ = useQuery({
    queryKey: ['zmnext-detection', monitorId],
    queryFn: () => getMonitorDetection(monitorId),
    enabled: available === true,
    staleTime: 60_000,
  });
  const serverModel = detectionQ.data?.defaults?.model_path;
  const saved = useMemo(() => (pipelineQ.data ? stagesFromGraph(pipelineQ.data.graph) : null), [pipelineQ.data]);

  // null = untouched.
  const [draft, setDraft] = useState<Stage[] | null>(null);
  // By key, or after a save, which gives every stage a new one, by where it was.
  const [open, setOpen] = useState<{ key?: string | null; path?: string }>({});
  const setSelectedKey = (key: string | null) => setOpen({ key });
  const [errors, setErrors] = useState<StageErrors>(NO_ERRORS);
  const [problems, setProblems] = useState<string[]>([]);
  const [asking, setAsking] = useState<'save' | 'clear' | null>(null);

  const stages = draft ?? saved ?? NONE;
  const placed = useMemo(() => placeStages(stages, infos), [stages, infos]);
  const selected = placed.find((p) => p.stage.key === open.key || p.path === open.path) ?? placed[0] ?? null;
  const changed = draft != null && asText(draft) !== asText(saved ?? NONE);
  const stored = pipelineQ.data?.stored === true;

  useBlocker({
    shouldBlockFn: () => changed && !confirm(t('Leave without saving the pipeline?')),
    enableBeforeUnload: changed,
  });

  const forget = () => {
    setErrors(NO_ERRORS);
    setProblems([]);
  };
  const edit = (next: Stage[]) => {
    setDraft(next);
    setProblems([]);
  };

  const showProblems = (list: PipelineProblem[]) => {
    const { byStage, other } = errorsByStage(list, placed);
    setErrors(byStage);
    setProblems(other);
    const first = placed.find((p) => byStage[p.stage.key]);
    if (first) setSelectedKey(first.stage.key);
  };

  /** What can be told without asking: settings, names, and video a stage can't read. */
  const check = (): boolean => {
    const found: StageErrors = {};
    const names = new Set<string>();
    for (const p of placed) {
      const info = infos.get(p.stage.kind);
      const own = info?.schema ? checkSettings(info.schema, p.stage.cfg, t, { complete: true }) : {};
      if (!isRecord(p.stage.cfg)) own.cfg = t('This is not valid JSON.');
      if (cannotRead(p, infos)) own[''] = t("It can't read the video it gets here. Move it.");
      if (p.stage.id && names.has(p.stage.id)) own[''] = t('Another stage has this name.');
      names.add(p.stage.id);
      if (Object.keys(own).length > 0) found[p.stage.key] = own;
    }
    setErrors(found);
    const first = placed.find((p) => found[p.stage.key]);
    if (first) setSelectedKey(first.stage.key);
    return !first;
  };

  const settle = (now?: MonitorPipeline) => {
    if (now) qc.setQueryData(['zmnext-pipeline', monitorId], now);
    else void qc.invalidateQueries({ queryKey: ['zmnext-pipeline', monitorId] });
    void qc.invalidateQueries({ queryKey: ['zmnext-detection', monitorId] });
    void qc.invalidateQueries({ queryKey: ['zmnext', monitorId] });
    setDraft(null);
    setAsking(null);
    forget();
  };
  const refused = (e: unknown) => {
    setAsking(null);
    const details = Object.entries(errorsFromDetails(e instanceof ApiClientError ? e.details : null)).map(([path, message]) => ({ path, message }));
    if (details.length > 0) showProblems(details);
    else setProblems([apiErrorMessage(e)]);
  };

  const store = useMutation({
    mutationFn: () => saveMonitorPipeline(monitorId, graphFromStages(stages)),
    onSuccess: (now) => {
      setOpen({ path: selected?.path });
      settle(now);
      toast.success(t('Pipeline saved.'));
    },
    onError: refused,
  });
  const verify = useMutation({
    mutationFn: () => checkMonitorPipeline(monitorId, graphFromStages(stages)),
    onSuccess: (result) => {
      if (!result.valid) showProblems(result.errors);
      else if (stored) store.mutate();
      else setAsking('save');
    },
    onError: refused,
  });
  const clear = useMutation({
    mutationFn: () => clearMonitorPipeline(monitorId),
    onSuccess: () => {
      settle();
      toast.success(t('Back to the default pipeline.'));
    },
    onError: refused,
  });

  const update = (key: string, change: (s: Stage) => Stage) => {
    edit(changeStage(stages, key, change));
    if (errors[key]) setErrors(Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key)));
  };

  /** Notes on a stage that will run but may do nothing. */
  const warnings = (p: Placed) => {
    const missing = missingSource(p.stage, placed, infos);
    return {
      missing: missing?.map((i) => i.label) ?? null,
      format: wrongFormat(p, infos) ? { has: p.format!, better: betterFormat(p, placed, infos) } : null,
    };
  };

  return {
    monitor,
    onZmNext,
    canEdit,
    loading: monitorQ.isLoading || pluginsLoading || pipelineQ.isLoading,
    error: monitorQ.error ?? pipelineQ.error,
    /** False when this zm-api can't list what zm-next offers. */
    available: available === true,
    infos,
    models,
    /** What a stage has for the settings it leaves out, past its schema's defaults. */
    inherited: (kind: string): Settings => (serverModel && HAS_DEFAULT_MODEL.has(kind) ? { model_path: serverModel } : NOTHING),
    placed,
    selected,
    select: setSelectedKey,
    stored,
    changed,
    empty: stages.length === 0,
    errors,
    problems,
    warnings,
    parents: (stage: Stage) => parentsFor(stages, stage, infos),
    add: (kind: string) => {
      const next = addStage(stages, kind, selected?.stage.key ?? null, infos);
      edit(next.stages);
      setSelectedKey(next.added.key);
    },
    remove: (key: string) => {
      const parent = placed.find((p) => p.stage.key === key)?.parent;
      edit(withoutStage(stages, key));
      setSelectedKey(parent?.key ?? null);
    },
    move: (stage: Stage, parentKey: string | null) => {
      edit(withStage(withoutStage(stages, stage.key), parentKey, stage));
      setErrors(NO_ERRORS);
    },
    rename: (key: string, id: string) => update(key, (s) => ({ ...s, id })),
    setSettings: (key: string, cfg: Settings) => update(key, (s) => {
      // A model built for one picture size runs at no other, and zm-next doesn't look the size up.
      const chosen = modelName(cfg.model_path);
      const side = chosen === modelName(s.cfg.model_path) ? null : models.find((m) => m.name === chosen)?.input_size;
      return { ...s, cfg: side != null && infos.get(s.kind)?.schema?.properties?.input_size ? { ...cfg, input_size: side } : cfg };
    }),
    json: () => JSON.stringify(graphFromStages(stages), null, 2),
    /** Take a graph typed as JSON. False when it isn't one. */
    refresh: () => {
      setDraft(null);
      forget();
      void pipelineQ.refetch();
    },
    setJson: (text: string): boolean => {
      let next: Stage[] | null = null;
      try {
        next = stagesFromGraph(JSON.parse(text));
      } catch { /* not JSON */ }
      if (!next) return false;
      edit(next);
      setErrors(NO_ERRORS);
      setSelectedKey(null);
      return true;
    },
    save: () => {
      setProblems([]);
      if (check()) verify.mutate();
    },
    reset: () => {
      setDraft(null);
      forget();
    },
    asking,
    askToClear: () => setAsking('clear'),
    cancel: () => setAsking(null),
    confirm: () => (asking === 'clear' ? clear : store).mutate(),
    busy: verify.isPending || store.isPending || clear.isPending,
  };
}

export type PipelineEditorState = ReturnType<typeof usePipelineEditor>;
