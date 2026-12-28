import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ApiClientError, apiErrorMessage } from '@/api/client';
import { getMonitor } from '@/api/monitors';
import {
  checkMonitorPipeline, getMonitorDetection, saveMonitorPipeline, type PipelineProblem,
} from '@/api/zmnext';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';
import { HAS_DEFAULT_MODEL } from '../detectors';
import { usesZmNext } from '../engine';
import { checkSettings, errorsFromDetails, isRecord, modelName, type Settings } from '../schema/pluginSchema';
import { usePipeline } from '../usePipeline';
import { usePlugins } from '../usePlugins';
import { firstSettings, notesOn, obstacles, type ServerParts } from './notes';
import { describePlugins, type PluginInfo } from './plugins';
import { hasSecondStream, SECOND_STREAM, withOwnSettings } from './startingPoint';
import {
  addStage, cannotRead, changeStage, errorsByStage, graphFromStages, parentsFor, placeStages, secretsOf,
  stagesFromGraph, withStage, withoutStage, type Stage, type StageErrors,
} from './stages';
import { useBackToDefault } from './useBackToDefault';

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
  const { plugins, models, modelsKnown, available, loading: pluginsLoading } = usePlugins(onZmNext);
  const infos = useMemo(() => describePlugins(plugins), [plugins]);
  const pipelineQ = usePipeline(available ? monitor : undefined);
  // What this monitor detects with until it has a pipeline stored, and the name of the server's own model.
  const detectionQ = useQuery({
    queryKey: ['zmnext-detection', monitorId],
    queryFn: () => getMonitorDetection(monitorId),
    enabled: available === true,
    staleTime: 60_000,
  });
  const detection = detectionQ.data;
  const serverModel = modelName(detection?.defaults?.model_path);
  const secondStream = hasSecondStream(monitor);
  const stored = pipelineQ.data?.stored === true;
  const saved = useMemo(() => {
    const read = pipelineQ.data ? stagesFromGraph(pipelineQ.data.graph) : null;
    return read && !stored && detection ? withOwnSettings(read, detection, infos, secondStream) : read;
  }, [pipelineQ.data, stored, detection, infos, secondStream]);

  // null = untouched.
  const [draft, setDraft] = useState<Stage[] | null>(null);
  // By key, or after a save, which gives every stage a new one, by where it was.
  const [open, setOpen] = useState<{ key?: string | null; path?: string }>({});
  /** Where the reader is: `n` counts the moves, and a phone shows one of the two at a time. */
  const [view, setView] = useState<{ at: 'list' | 'stage'; n: number }>({ at: 'list', n: 0 });
  const go = (at: 'list' | 'stage') => setView(({ n }) => ({ at, n: n + 1 }));
  const openStage = (key: string) => {
    setOpen({ key });
    go('stage');
  };
  const [errors, setErrors] = useState<StageErrors>(NO_ERRORS);
  const [problems, setProblems] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  /** The pipeline as text, while it is shown that way. */
  const [json, setJson] = useState<{ text: string; was: string; bad: boolean } | null>(null);

  const stages = draft ?? saved ?? NONE;
  const placed = useMemo(() => placeStages(stages, infos), [stages, infos]);
  const selected = placed.find((p) => p.stage.key === open.key || p.path === open.path) ?? placed[0] ?? null;
  const changed = draft != null && asText(draft) !== asText(saved ?? NONE);
  const typed = json != null && json.text !== json.was;
  const unsaved = changed || typed;

  useBlocker({
    // Signed out, there is nothing left to save with.
    shouldBlockFn: () => unsaved && useAuthStore.getState().isAuthenticated && !confirm(t('Leave without saving the stages?')),
    enableBeforeUnload: unsaved,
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
    if (first) openStage(first.stage.key);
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
      // Stored under this stage's name, a new one would replace the one another stage still uses.
      const replaces = placed.some((q) => q !== p && secretsOf(q.stage).some((name) =>
        name.startsWith(`${p.stage.id}.`) && typeof p.stage.cfg[name.slice(p.stage.id.length + 1)] === 'string'));
      if (replaces) own[''] = t('Another stage still keeps its password under this name. Choose another name.');
      if (Object.keys(own).length > 0) found[p.stage.key] = own;
    }
    setErrors(found);
    const first = placed.find((p) => found[p.stage.key]);
    if (first) openStage(first.stage.key);
    return !first;
  };

  const startOver = () => {
    setDraft(null);
    setJson(null);
    forget();
  };
  const refused = (e: unknown) => {
    setAsking(false);
    const details = Object.entries(errorsFromDetails(e instanceof ApiClientError ? e.details : null)).map(([path, message]) => ({ path, message }));
    if (details.length > 0) showProblems(details);
    else setProblems([apiErrorMessage(e)]);
  };

  const store = useMutation({
    mutationFn: () => saveMonitorPipeline(monitorId, graphFromStages(stages)),
    onSuccess: (now) => {
      setAsking(false);
      setOpen({ path: selected?.path });
      qc.setQueryData(['zmnext-pipeline', monitorId], now);
      for (const key of ['zmnext-detection', 'zmnext']) void qc.invalidateQueries({ queryKey: [key, monitorId] });
      startOver();
      toast.success(t('Stages saved.'));
    },
    onError: refused,
  });
  const verify = useMutation({
    mutationFn: () => checkMonitorPipeline(monitorId, graphFromStages(stages)),
    onSuccess: (result) => {
      if (!result.valid) showProblems(result.errors);
      else if (stored) store.mutate();
      else setAsking(true);
    },
    onError: refused,
  });
  const backToDefault = useBackToDefault(monitorId, startOver);
  const busy = verify.isPending || store.isPending || backToDefault.busy;

  const update = (key: string, change: (s: Stage) => Stage) => {
    edit(changeStage(stages, key, change));
    if (errors[key]) setErrors(Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key)));
  };

  const server: ServerParts = { models: modelsKnown ? models : null, serverModel, secondStream };

  /** The picture size a model needs, null for the server's own. Undefined: it takes any, or it isn't known. */
  const sizeFor = (kind: string, model: string | null): unknown => {
    if (!infos.get(kind)?.schema?.properties?.input_size) return undefined;
    if (model) return models.find((m) => m.name === model)?.input_size ?? undefined;
    if (!HAS_DEFAULT_MODEL.has(kind)) return undefined;
    return models.find((m) => m.name === serverModel)?.input_size
      // zm-api gives the size that goes with the monitor's own model, if it has one.
      ?? (detection?.settings.model_path ? undefined : detection?.defaults?.input_size) ?? undefined;
  };
  const firstOf = (kind: string): Settings => {
    const side = sizeFor(kind, null);
    const known = infos.get(kind)?.schema?.properties ?? {};
    return {
      ...firstSettings(kind, monitorId, placed),
      ...(side !== undefined && { input_size: side }),
      // As the detector zm-api sets up does.
      ...(kind === 'decode_detect' && secondStream && 'stream_filter' in known && { stream_filter: [SECOND_STREAM] }),
    };
  };

  return {
    monitor,
    onZmNext,
    canEdit,
    loading: monitorQ.isLoading || pluginsLoading || pipelineQ.isLoading || detectionQ.isLoading,
    // Without its detection settings, a first save would lose them.
    // Read once, a failed refresh changes nothing: what is being edited stays.
    error: [monitorQ, pipelineQ, ...(stored ? [] : [detectionQ])].find((q) => q.data === undefined && q.error)?.error ?? null,
    retry: () => {
      for (const q of [monitorQ, pipelineQ, detectionQ]) if (q.isError) void q.refetch();
    },
    /** False when this zm-api can't list what zm-next offers. */
    available: available === true,
    infos,
    models,
    /** What a stage has for the settings it leaves out, past its schema's defaults. */
    inherited: (kind: string): Settings => (serverModel && HAS_DEFAULT_MODEL.has(kind) ? { model_path: serverModel } : NOTHING),
    placed,
    selected,
    select: openStage,
    view,
    showList: () => go('list'),
    stored,
    changed,
    empty: stages.length === 0,
    errors,
    problems,
    /** Each stage's, by key. */
    notes: Object.fromEntries(placed.map((p) => [p.stage.key, notesOn(p, placed, infos, server)])),
    obstacles: (info: PluginInfo) => obstacles(info, server),
    parents: (stage: Stage) => parentsFor(stages, stage, infos),
    add: (kind: string) => {
      const next = addStage(stages, kind, selected?.stage.key ?? null, infos, firstOf(kind));
      edit(next.stages);
      openStage(next.added.key);
    },
    remove: (key: string) => {
      const parent = placed.find((p) => p.stage.key === key)?.parent;
      edit(withoutStage(stages, key));
      setOpen({ key: parent?.key });
      go('list');
    },
    move: (stage: Stage, parentKey: string | null) => {
      edit(withStage(withoutStage(stages, stage.key), parentKey, stage));
      // It may be open by its place, and that has just changed.
      setOpen({ key: stage.key });
      setErrors(NO_ERRORS);
    },
    rename: (key: string, id: string) => update(key, (s) => ({ ...s, id })),
    setSettings: (key: string, cfg: Settings) => update(key, (s) => {
      // A model built for one picture size runs at no other, and zm-next doesn't look the size up.
      const chosen = modelName(cfg.model_path);
      const before = modelName(s.cfg.model_path);
      if (chosen === before) return { ...s, cfg };
      const side = sizeFor(s.kind, chosen);
      if (side !== undefined) return { ...s, cfg: { ...cfg, input_size: side } };
      // The last model's own size is no use to this one.
      const next = { ...cfg };
      if (next.input_size === sizeFor(s.kind, before)) delete next.input_size;
      return { ...s, cfg: next };
    }),
    refresh: () => {
      if (unsaved && !confirm(t('Discard your changes?'))) return;
      startOver();
      for (const q of available ? [monitorQ, pipelineQ, detectionQ] : [monitorQ]) void q.refetch();
    },
    json,
    openJson: () => {
      const text = JSON.stringify(graphFromStages(stages), null, 2);
      setJson({ text, was: text, bad: false });
    },
    typeJson: (text: string) => setJson((j) => j && { ...j, text, bad: false }),
    closeJson: () => {
      if (typed && !confirm(t('Discard your changes?'))) return;
      setJson(null);
      go('list');
    },
    /** Take the text as the stages, if that is what it is. */
    useJson: () => {
      if (!json) return;
      let next: Stage[] | null = null;
      try {
        next = stagesFromGraph(JSON.parse(json.text));
      } catch { /* not JSON */ }
      if (!next) return setJson({ ...json, bad: true });
      setJson(null);
      go('list');
      if (!typed) return;
      edit(next);
      setErrors(NO_ERRORS);
      setOpen({});
    },
    save: () => {
      setProblems([]);
      if (check()) verify.mutate();
    },
    reset: startOver,
    /** The first save replaces what the monitor's settings did, so it asks. */
    asking,
    cancel: () => setAsking(false),
    confirm: () => store.mutate(),
    backToDefault,
    busy,
  };
}

export type PipelineEditorState = ReturnType<typeof usePipelineEditor>;
