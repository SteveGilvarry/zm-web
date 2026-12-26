import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { deleteMonitor, patchMonitor, postMonitor, type MonitorCreatePayload } from '@/api/monitors-crud';
import { getMonitors } from '@/api/monitors';
import { attachMonitorToGroup, detachMonitorFromGroup } from '@/api/groups';
import { ApiClientError, apiErrorMessage } from '@/api/client';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import type { Monitor } from '@/types';
import {
  validateDraft, fieldErrorsFromDetails, tabForField, lockedKeys, visibleTabs, columnFields, isFieldVisible, visibleFields, playerOffered,
  PLAYER_SERVER_KEYS, disabledSaveValues,
  type TabDef, type FieldValue, type FieldErrors, type FieldContext,
} from './fields';
import { useGroupMembership } from './useGroupMembership';
import { useMonitorActions } from './useMonitorActions';
import { useEncoderTemplates } from './useEncoderTemplates';
import { copyZones } from './copyZones';
import { extractEditableFields, sameValue, sameIdSet, isUnsetSecret } from './editorState';
import { usesZmNext } from '@/features/zmnext/engine';
import { withoutFields } from '@/features/zmnext/ignoredSettings';
import { useDetectionSettings } from '@/features/zmnext/useDetectionSettings';
import { badNameCharacters, legacyErrors, legacyWarnings, splitPathCredentials, type OtherMonitors } from './legacyValidation';
import { resolveManufacturer, resolveModel } from './relationLookups';

/** The relation fields whose "enter new" box legacy reads on Save. */
export type NewRelationKey = 'manufacturer_id' | 'model_id';
const NO_NEW_NAMES: Record<NewRelationKey, string> = { manufacturer_id: '', model_id: '' };
const relationId = (v: FieldValue | undefined) => (v == null || v === '' ? null : Number(v));

/**
 * Draft values in the shape the request wants. The draft keeps every value
 * as a string or number; `deleted` is a boolean on the wire.
 */
function toWire(values: Record<string, FieldValue>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values };
  if ('deleted' in out && out.deleted != null) out.deleted = Number(out.deleted) !== 0;
  return out;
}

/**
 * What a new monitor starts with: legacy `?view=monitor` (Add) or
 * `?view=monitor&dupId=N` (Clone). Nothing is written until Save.
 */
export interface MonitorEditorSeed {
  /** A complete create body; the draft starts from it and Save posts it with the edits on top. */
  values: MonitorCreatePayload;
  /** Name of the monitor the values were copied from, for the "cloned from" notice. */
  clonedFrom?: string;
  /** Monitor whose group membership a clone starts with (legacy copies `GroupIds`). */
  groupsFrom?: number;
  /** Monitor whose zones a clone may copy (legacy "Also clone the zones"). */
  zonesFrom?: number;
}

export interface UseMonitorEditorOptions {
  /** The tab catalogue the skin renders (labels already translated). */
  tabs: TabDef[];
  /** The monitor being edited; omit with `seed` to create one. */
  monitor?: Monitor;
  seed?: MonitorEditorSeed;
  onClose: () => void;
  /** After a delete. Defaults to `onClose`. */
  onDeleted?: () => void;
  /** After a create, with the new row. The editor closes first. */
  onCreated?: (monitor: Monitor) => void;
  /**
   * Save was refused by the form's own checks: every problem, for a skin that
   * announces them (legacy's `alert()`). The fields are marked either way.
   */
  onRefused?: (messages: string[]) => void;
  /**
   * Fields this monitor's capture engine doesn't use. They are not shown,
   * checked or saved, so their stored values stay as they are.
   */
  ignored?: ReadonlySet<string>;
  /** Tab to open on (legacy `?tab=`); unknown ids fall back to the first tab. */
  initialTab?: string;
}

const NOTHING_IGNORED: ReadonlySet<string> = new Set();

function omitKeys<T>(record: Record<string, T>, keys: ReadonlySet<string>): Record<string, T> {
  return keys.size === 0 ? record : Object.fromEntries(Object.entries(record).filter(([k]) => !keys.has(k)));
}

/**
 * State and verbs behind the monitor editor, shared by both skins: the
 * draft and its baseline, the per-tab change and error counts, client and
 * backend validation, group membership, and Save / Delete / Reset / Close.
 *
 * Edit mode PATCHes only the keys that changed. Create mode (a `seed`
 * instead of a `monitor`) posts the whole draft over the seed, then
 * attaches the chosen groups, copies a clone's zones and adds the actions.
 *
 * Callers key the component on the monitor id (or `new`) so a different
 * monitor starts a fresh draft; a refetch of the same monitor leaves an
 * edit in progress alone.
 */
export function useMonitorEditor({
  tabs: allTabs, monitor, seed, onClose, onDeleted, onCreated, onRefused, initialTab, ignored = NOTHING_IGNORED,
}: UseMonitorEditorOptions) {
  const tabs = useMemo(() => withoutFields(allTabs, ignored), [allTabs, ignored]);
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = usePerms();
  const isNew = !monitor;
  const source = (monitor ?? seed?.values ?? {}) as Monitor;

  const [activeTab, setActiveTab] = useState<string>(() =>
    initialTab && tabs.some((tab) => tab.id === initialTab) ? initialTab : tabs[0].id,
  );
  const [draft, setDraft] = useState<Record<string, FieldValue>>(() => extractEditableFields(source));
  // Baseline lives in state — not a ref — so updates after a save retrigger
  // the diff memo.
  const [baseline, setBaseline] = useState<Record<string, FieldValue>>(() => extractEditableFields(source));
  const [saveError, setSaveError] = useState<string | null>(null);
  // Names typed in the Manufacturer / Model "enter new" boxes and not yet
  // created. Legacy creates them when the monitor is saved.
  const [newNames, setNewNames] = useState<Record<NewRelationKey, string>>(NO_NEW_NAMES);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // Group membership is not a monitor column but a set of groups-monitors
  // rows. Draft `null` = untouched (follows the server); an array = edited.
  // A clone starts from its source's groups.
  const membership = useGroupMembership(monitor?.id ?? seed?.groupsFrom ?? -1);
  const [groupsDraft, setGroupsDraft] = useState<number[] | null>(null);
  const groupsBaseline = membership.baseline;
  const groupsValue = groupsDraft ?? groupsBaseline;
  const groupsDirty = groupsDraft != null && !sameIdSet(groupsDraft, groupsBaseline);

  // Legacy ticks "Also clone the zones" to start with.
  const [cloneZones, setCloneZones] = useState(true);

  // The Actions tab's rows load the first time the tab opens.
  const actionsTab = tabs.find((tab) => tab.panel === 'actions')?.id;
  const [actionsOpened, setActionsOpened] = useState(false);
  if (!actionsOpened && actionsTab && activeTab === actionsTab) setActionsOpened(true);

  const templates = useEncoderTemplates();
  const fieldContext = useMemo<FieldContext>(
    () => ({ isNew, templateEncoders: new Set(templates.keys()) }),
    [isNew, templates],
  );

  // Every other monitor's name and RTSP stream name, for legacy's duplicate checks.
  const othersQ = useQuery({
    queryKey: ['monitors', 'editor-names'],
    queryFn: () => getMonitors({ page: 1, page_size: 1000 }),
    staleTime: 60_000,
  });
  const others = useMemo<OtherMonitors>(() => {
    const rows = (othersQ.data?.items ?? []).filter((m) => m.id !== monitor?.id);
    return {
      names: new Set(rows.map((m) => m.name)),
      rtspStreamNames: new Set(rows.map((m) => m.rtsp_stream_name).filter((n): n is string => !!n)),
    };
  }, [othersQ.data, monitor?.id]);
  // The device list is the same whichever monitor it is asked of, so a new
  // monitor, with no id of its own yet, asks through one that exists.
  const actions = useMonitorActions(monitor?.id ?? null, {
    load: actionsOpened,
    targetsFrom: isNew ? seed?.zonesFrom ?? othersQ.data?.items[0]?.id ?? null : undefined,
    targetsPending: isNew && othersQ.isLoading,
  });

  // A zm-next monitor's detection settings, on the Analysis tab. Read the first time it opens.
  const [analysisOpened, setAnalysisOpened] = useState(false);
  if (!analysisOpened && activeTab === 'analysis') setAnalysisOpened(true);
  const detection = useDetectionSettings(monitor && usesZmNext(monitor) ? monitor.id : null, analysisOpened);

  // Field bounds win over legacy's form-wide checks when both flag a key.
  const validate = (d: Record<string, FieldValue>): FieldErrors =>
    omitKeys({ ...legacyErrors(omitKeys(d, ignored), others, t), ...validateDraft(tabs, d, t) }, ignored);

  // Fields the user may not change never reach the PATCH, whatever the draft says.
  // Nor do the ones the engine ignores: a preset or a change of Type can touch those unseen.
  const locked = useMemo(() => new Set([...lockedKeys(tabs, can), ...ignored]), [tabs, can, ignored]);

  // Write-only fields (`pass`, `onvif_password`) are dropped while blank:
  // the API never sends them back, so blank means "keep what is stored".
  const diff = useMemo(() => {
    const out: Record<string, FieldValue> = {};
    for (const [k, v] of Object.entries(draft)) {
      if (isUnsetSecret(k, v) || locked.has(k)) continue;
      if (!sameValue(v, baseline[k])) out[k] = v;
    }
    return out;
  }, [draft, baseline, locked]);

  // Keys are counted once even when a tab lists the same key under several `show` conditions.
  const tabDiffCount = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tab of tabs) {
      const keys = new Set(columnFields([tab]).filter((f) => f.key in diff).map((f) => f.key));
      counts[tab.id] = keys.size + (tab.id === 'general' && groupsDirty ? 1 : 0)
        + (tab.panel === 'actions' ? actions.changeCount : 0)
        + (tab.id === 'analysis' ? detection.changeCount : 0);
    }
    return counts;
  }, [diff, tabs, groupsDirty, actions.changeCount, detection.changeCount]);

  const tabErrorCount = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const key of Object.keys(fieldErrors)) {
      const id = tabForField(tabs, key);
      if (id) counts[id] = (counts[id] ?? 0) + 1;
    }
    if (detection.errorCount > 0) counts.analysis = (counts.analysis ?? 0) + detection.errorCount;
    return counts;
  }, [fieldErrors, tabs, detection.errorCount]);

  // Locked keys never take a new name, as they never reach the PATCH.
  const pendingNewNames = (Object.keys(newNames) as NewRelationKey[])
    .filter((k) => newNames[k].trim() !== '' && relationId(draft[k]) == null && !locked.has(k));
  const diffCount = Object.keys(diff).length + (groupsDirty ? 1 : 0) + actions.changeCount + detection.changeCount + pendingNewNames.length;

  /**
   * Legacy `actions/monitor.php`: a typed manufacturer, then a typed model
   * under it, each reused when one already has that name and created
   * otherwise. Each id goes into the draft as soon as it exists, so a
   * failure further on does not create it twice.
   */
  const resolveNewNames = async (): Promise<Record<string, number>> => {
    const out: Record<string, number> = {};
    let manufacturerId = relationId(draft.manufacturer_id);
    const adopt = (key: NewRelationKey, id: number) => {
      out[key] = id;
      setDraft((d) => ({ ...d, [key]: id }));
      setNewNames((n) => ({ ...n, [key]: '' }));
    };
    if (pendingNewNames.includes('manufacturer_id')) {
      manufacturerId = await resolveManufacturer(qc, newNames.manufacturer_id.trim());
      adopt('manufacturer_id', manufacturerId);
    }
    if (pendingNewNames.includes('model_id')) {
      adopt('model_id', await resolveModel(qc, newNames.model_id.trim(), manufacturerId));
    }
    return out;
  };

  // Re-validate live once the operator has seen errors, so fixing a field
  // clears its message without another Save click. Adjusting state during
  // render rather than in an effect clears it in the same frame.
  const [validatedDraft, setValidatedDraft] = useState(draft);
  if (validatedDraft !== draft) {
    setValidatedDraft(draft);
    if (Object.keys(fieldErrors).length > 0) {
      const next = validate(draft);
      // Keep backend messages for keys the client cannot judge.
      for (const [k, msg] of Object.entries(fieldErrors)) {
        if (!(k in next) && k in diff) next[k] = msg;
      }
      setFieldErrors(next);
    }
  }

  /**
   * What legacy alerts: a bad name on its own, since that check runs first;
   * otherwise one line per problem. The bounds messages do not say which
   * field they mean, so those get its label.
   */
  const refusals = (errors: FieldErrors): string[] => {
    if (badNameCharacters(draft.name).length > 0 && errors.name) return [errors.name];
    const bounds = validateDraft(tabs, draft, t);
    const labels = new Map(tabs.flatMap((tab) => visibleFields(tab, draft)).map((f) => [f.key, f.label]));
    return Object.entries(errors).map(([key, message]) =>
      (key in bounds && labels.has(key) ? `${labels.get(key)}: ${message}` : message));
  };

  const jumpToFirstError = (errors: FieldErrors) => {
    const withErrors = new Set(Object.keys(errors).map((k) => tabForField(tabs, k)));
    const id = tabs.find((tab) => withErrors.has(tab.id))?.id;
    if (id) setActiveTab(id);
  };

  const showApiError = (e: unknown) => {
    const fromApi = e instanceof ApiClientError ? fieldErrorsFromDetails(e.details) : {};
    if (Object.keys(fromApi).length > 0) {
      setFieldErrors(fromApi);
      jumpToFirstError(fromApi);
    }
    setSaveError(e instanceof Error ? e.message : String(e));
    toast.apiError(e);
  };

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['monitors'] });
    qc.invalidateQueries({ queryKey: ['groups-monitors'] });
  };

  // The variables only steer onSuccess (close afterwards, then `after`).
  const saveMutation = useMutation<Record<string, number>, unknown, { closeAfter: boolean; after?: () => void }>({
    mutationFn: async () => {
      if (!monitor) throw new Error('save called without a monitor');
      const created = await resolveNewNames();
      const body = { ...diff, ...created, ...disabledSaveValues(tabs, draft) };
      if (Object.keys(body).length > 0) await patchMonitor(monitor.id, toWire(body));
      if (groupsDirty && groupsDraft) {
        const want = new Set(groupsDraft);
        const have = new Set(groupsBaseline);
        for (const id of want) if (!have.has(id)) await attachMonitorToGroup(id, monitor.id);
        for (const id of have) if (!want.has(id)) await detachMonitorFromGroup(membership.rowIds[id]);
      }
      // Actions are rows of their own, saved one call per changed row.
      if (actions.changeCount > 0) await actions.persist(monitor.id);
      if (detection.changeCount > 0) {
        try {
          await detection.persist();
        } catch (e) {
          setActiveTab('analysis');
          throw e;
        }
      }
      return created;
    },
    onSuccess: (created, { closeAfter, after }) => {
      setSaveError(null);
      setFieldErrors({});
      // Promote the saved draft to the baseline so the counter zeroes now.
      setBaseline({ ...draft, ...created });
      setGroupsDraft(null);
      actions.settle();
      void detection.settle();
      if (monitor) qc.invalidateQueries({ queryKey: ['monitor', monitor.id] });
      invalidate();
      toast.success(t('Monitor saved.'));
      if (closeAfter) onClose();
      after?.();
    },
    onError: showApiError,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { ...seed!.values };
      const named = await resolveNewNames();
      for (const [k, v] of Object.entries(toWire({ ...draft, ...named, ...disabledSaveValues(tabs, draft) }))) {
        if (!isUnsetSecret(k, v as FieldValue)) body[k] = v;
      }
      body.deleted = false;
      const created = await postMonitor(body as MonitorCreatePayload);
      // The monitor exists now. What follows may fail without undoing it:
      // throwing here would leave the form open, and a second Save would
      // create a second monitor.
      const failures: string[] = [];
      const attempt = async (what: string, run: () => Promise<unknown>) => {
        try { await run(); } catch (e) { failures.push(`${what}: ${apiErrorMessage(e)}`); }
      };
      for (const id of groupsValue) await attempt(t('Groups'), () => attachMonitorToGroup(id, created.id));
      const zonesFrom = seed?.zonesFrom;
      if (zonesFrom != null && cloneZones) {
        await attempt(t('Zones'), async () => {
          for (const f of await copyZones(zonesFrom, created.id)) failures.push(`${t('Zone "{{name}}"', { name: f.zone })}: ${f.message}`);
        });
      }
      if (actions.changeCount > 0) await attempt(t('Actions'), () => actions.persist(created.id));
      return { created, failures };
    },
    onSuccess: ({ created, failures }) => {
      setSaveError(null);
      setFieldErrors({});
      invalidate();
      if (failures.length > 0) {
        // Stays until closed: the form it is about has gone.
        toast.toast(`${t('Monitor "{{name}}" was created, but not everything was copied to it.', { name: created.name })} ${failures.join(' ')}`, 'error', 0);
      } else {
        toast.success(t('Monitor "{{name}}" created.', { name: created.name }));
      }
      onClose();
      onCreated?.(created);
    },
    onError: showApiError,
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteMonitor(monitor!.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['monitors'] });
      toast.success(t('Monitor "{{name}}" deleted.', { name: monitor!.name }));
      (onDeleted ?? onClose)();
    },
    onError: toast.apiError,
  });

  /**
   * Validate, then PATCH (edit) or POST (create). Create always closes.
   * `after` runs once an edit is saved (the Zones guard's "Save").
   */
  const save = (closeAfter: boolean, after?: () => void) => {
    const errors = validate(draft);
    const detectionOk = detection.check();
    if (Object.keys(errors).length > 0 || !detectionOk) {
      setFieldErrors(errors);
      if (Object.keys(errors).length > 0) jumpToFirstError(errors);
      else setActiveTab('analysis');
      if (onRefused && Object.keys(errors).length > 0) onRefused(refusals(errors));
      else setSaveError(t('Fix the highlighted fields first.'));
      return;
    }
    // Legacy asks before saving something that will not work as expected.
    const warnings = legacyWarnings(omitKeys(draft, ignored), t);
    if (warnings.length > 0 && !confirm(warnings.join('\n'))) return;
    setSaveError(null);
    if (isNew) createMutation.mutate();
    else saveMutation.mutate({ closeAfter, after });
  };

  /** Close, asking first when there are unsaved edits. */
  const requestClose = () => {
    if (diffCount > 0 && !confirm(t('Discard {{count}} unsaved change?', { count: diffCount }))) return;
    onClose();
  };

  const requestDelete = () => {
    if (!monitor) return;
    if (!confirm(t('Delete monitor "{{name}}"? Its events stay on disk until a filter removes them.', { name: monitor.name }))) {
      return;
    }
    deleteMutation.mutate();
  };

  const reset = () => {
    setDraft({ ...baseline });
    setGroupsDraft(null);
    setNewNames(NO_NEW_NAMES);
    actions.reset();
    detection.reset();
    setFieldErrors({});
    setSaveError(null);
  };

  const updateField = (key: string, value: FieldValue) =>
    setDraft((d) => {
      const next = { ...d, [key]: value };
      // Legacy `change_Path`: credentials in an FFmpeg URL move into Username / Password.
      if (key === 'path' && d.type === 'Ffmpeg' && typeof value === 'string') {
        const split = splitPathCredentials(value);
        if (split && !locked.has('user')) {
          next.path = split.path;
          next.user = split.user;
          next.pass = split.pass;
        }
      }
      // A setting the new Type brings into view is stored as it is shown (`unsetAs`), not as null.
      if (key === 'type') {
        for (const f of columnFields(tabs)) {
          if (f.unsetAs == null || (next[f.key] ?? '') !== '') continue;
          if (isFieldVisible(f, next) && !isFieldVisible(f, d)) next[f.key] = f.unsetAs;
        }
      }
      // Legacy `update_players`: turning a streaming server off drops its players back to Auto.
      if (PLAYER_SERVER_KEYS.includes(key) && next.default_player && !playerOffered(String(next.default_player), next)) {
        next.default_player = '';
      }
      // Legacy `changeDeviceClass`: a camera starts with the Go2RTC back channel
      // disabled; anything else has none to disable.
      if (key === 'device_class' && value !== d.device_class) {
        next.go2rtc_disable_back_channel = value === 'Camera' ? 1 : 0;
      }
      // Legacy `buffer_setting_oninput`: Pre Event Count may not exceed a set Maximum Image Buffer Size.
      if (key === 'pre_event_count' || key === 'max_image_buffer_count') {
        const max = Number(next.max_image_buffer_count) || 0;
        const pre = Number(next.pre_event_count) || 0;
        if (max && pre > max) {
          if (key === 'pre_event_count') next.max_image_buffer_count = pre;
          else next.pre_event_count = max;
        }
      }
      return next;
    });

  /**
   * Write several values into the draft at once (a monitor preset, an ONVIF
   * profile). Keys the user may not change, and keys no field edits, are
   * ignored; nothing is saved until Save.
   */
  const applyValues = (values: Record<string, unknown>) =>
    setDraft((d) => {
      const next = { ...d };
      for (const [k, v] of Object.entries(values)) {
        if (!(k in d) || locked.has(k) || v === undefined) continue;
        next[k] = v as FieldValue;
      }
      return next;
    });

  // Legacy builds the tab list from Type, DeviceClass and the Control
  // permission; a tab that disappears under the operator falls back to the first.
  const shownTabs = visibleTabs(tabs, draft, can);
  const formTabs = shownTabs.filter((tab) => !tab.navigatesTo);

  return {
    isNew,
    monitorId: monitor?.id ?? null,
    clonedFrom: seed?.clonedFrom,
    /** "Also clone the zones": whether a clone copies them, or null when this is not a clone. */
    cloneZones: seed?.zonesFrom != null ? cloneZones : null,
    setCloneZones,
    /** Placeholder for a blank password box: the API never returns a stored password, so it is not cloned either. */
    passwordHint: !isNew ? t('Unchanged — type to replace')
      : seed?.clonedFrom ? t('Not copied. Type it if the camera needs one.') : '',
    tabs: shownTabs,
    activeTab,
    setActiveTab,
    activeTabDef: formTabs.find((tab) => tab.id === activeTab) ?? formTabs[0],
    fieldContext,
    actions,
    /** A zm-next monitor's detection settings; both skins show them on the Analysis tab. */
    detection,
    draft,
    baseline,
    diff,
    diffCount,
    tabDiffCount,
    tabErrorCount,
    fieldErrors,
    saveError,
    groupsValue,
    setGroups: setGroupsDraft,
    /** Names typed in the Manufacturer / Model "enter new" boxes; Save creates them. */
    newNames,
    setNewName: (key: NewRelationKey, name: string) => setNewNames((n) => ({ ...n, [key]: name })),
    updateField,
    applyValues,
    save,
    reset,
    requestClose,
    requestDelete,
    saving: saveMutation.isPending || createMutation.isPending,
    deleting: deleteMutation.isPending,
    busy: saveMutation.isPending || createMutation.isPending || deleteMutation.isPending,
  };
}

export type MonitorEditorState = ReturnType<typeof useMonitorEditor>;
