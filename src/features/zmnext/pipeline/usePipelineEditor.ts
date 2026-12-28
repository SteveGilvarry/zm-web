import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ApiClientError, apiErrorMessage } from '@/api/client';
import { getMonitor } from '@/api/monitors';
import { listZonesForMonitor } from '@/api/zones';
import {
  checkMonitorPipeline, getMonitorDetection, saveMonitorPipeline, type MonitorPipeline, type PipelineProblem,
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
import { withOwnSettings } from './startingPoint';
import {
  addStage, cannotRead, changeStage, errorsByStage, graphFromStages, parentsFor, placeStages,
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
  // It masks nothing while it runs a stored pipeline.
  const zonesOf = { queryKey: ['zones', monitorId], queryFn: () => listZonesForMonitor(monitorId, { page: 1, page_size: 100 }) };
  const zonesQ = useQuery({ ...zonesOf, enabled: available === true });
  const privacyZones = zonesQ.data?.items.filter((z) => z.type === 'Privacy').map((z) => z.name) ?? [];
  const stored = pipelineQ.data?.stored === true;
  const saved = useMemo(() => {
    const read = pipelineQ.data ? stagesFromGraph(pipelineQ.data.graph) : null;
    return read && !stored && detection ? withOwnSettings(read, detection, infos) : read;
  }, [pipelineQ.data, stored, detection, infos]);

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

  /** Asked again each time: somebody may have drawn one since this page was opened. */
  const hasPrivacyZones = async () => (await qc.fetchQuery({ ...zonesOf, staleTime: 0 })).items.some((z) => z.type === 'Privacy');
  const store = useMutation({
    mutationFn: async (): Promise<MonitorPipeline | null> =>
      (await hasPrivacyZones()) ? null : saveMonitorPipeline(monitorId, graphFromStages(stages)),
    onSuccess: (now) => {
      setAsking(false);
      if (!now) return;
      setOpen({ path: selected?.path });
      qc.setQueryData(['zmnext-pipeline', monitorId], now);
      for (const key of ['zmnext-detection', 'zmnext']) void qc.invalidateQueries({ queryKey: [key, monitorId] });
      startOver();
      toast.success(t('Stages saved.'));
    },
    onError: refused,
  });
  const verify = useMutation({
    mutationFn: async () => ((await hasPrivacyZones()) ? null : checkMonitorPipeline(monitorId, graphFromStages(stages))),
    onSuccess: (result) => {
      if (!result) return;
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

  const server: ServerParts = { models: modelsKnown ? models : null, serverModel };

  return {
    monitor,
    onZmNext,
    canEdit,
    loading: monitorQ.isLoading || pluginsLoading || pipelineQ.isLoading || detectionQ.isLoading || zonesQ.isLoading,
    // Without its detection settings, a first save would lose them.
    error: monitorQ.error ?? pipelineQ.error ?? (stored ? null : detectionQ.error),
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
    /** Their names. A pipeline is not saved for a monitor that has one. */
    privacyZones,
    /** Unread, there may be a privacy zone, so nothing is saved then either. */
    zonesFailed: zonesQ.isError,
    canSave: canEdit && zonesQ.isSuccess && privacyZones.length === 0,
    changed,
    empty: stages.length === 0,
    errors,
    problems,
    /** Each stage's, by key. */
    notes: Object.fromEntries(placed.map((p) => [p.stage.key, notesOn(p, placed, infos, server)])),
    obstacles: (info: PluginInfo) => obstacles(info, server),
    parents: (stage: Stage) => parentsFor(stages, stage, infos),
    add: (kind: string) => {
      const others = placed.filter((p) => p.stage.kind === kind).length;
      const next = addStage(stages, kind, selected?.stage.key ?? null, infos, firstSettings(kind, monitorId, others));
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
      setErrors(NO_ERRORS);
    },
    rename: (key: string, id: string) => update(key, (s) => ({ ...s, id })),
    setSettings: (key: string, cfg: Settings) => update(key, (s) => {
      // A model built for one picture size runs at no other, and zm-next doesn't look the size up.
      const chosen = modelName(cfg.model_path);
      const side = chosen === modelName(s.cfg.model_path) ? null : models.find((m) => m.name === chosen)?.input_size;
      return { ...s, cfg: side != null && infos.get(s.kind)?.schema?.properties?.input_size ? { ...cfg, input_size: side } : cfg };
    }),
    refresh: () => {
      if (unsaved && !confirm(t('Discard your changes?'))) return;
      startOver();
      for (const q of available ? [monitorQ, pipelineQ, detectionQ, zonesQ] : [monitorQ]) void q.refetch();
    },
    json,
    openJson: () => {
      const text = JSON.stringify(graphFromStages(stages), null, 2);
      setJson({ text, was: text, bad: false });
    },
    typeJson: (text: string) => setJson((j) => j && { ...j, text, bad: false }),
    closeJson: () => {
      if (!typed || confirm(t('Discard your changes?'))) setJson(null);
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
