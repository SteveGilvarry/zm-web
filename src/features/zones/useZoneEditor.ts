import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  listZonesForMonitor, createZone, updateZone, deleteZone,
  listZonePresets, createZonePreset, deleteZonePreset,
  type CreateZonePresetPayload, type Point, type Zone, type ZonePreset, type ZoneSettingsPayload,
} from '@/api/zones';
import { refreshDetection } from '@/features/zmnext/usePipeline';
import { useToast } from '@/components/common/toastStore';
import { coordsToPixels, polygonArea } from './zoneArea';
import {
  areaFromPercent, areaFromPixels, areaToPercent, storedZoneUnit, zoneCoordsForSave, type ZoneUnit,
} from './zoneFormat';
import { isBuiltinPreset, isBuiltinPresetName } from './zonePresets';
import { isSelfIntersecting } from './selfIntersects';
import { zoneFieldEnabledFor, type ZoneFieldEnabled, type ZoneSettingField } from './zoneSettings';
import { clampUnsignedByte, validateZoneForm, type ZoneFormValues } from './zoneValidation';

/** The zone the editor has open: an id, a not-yet-created zone, or nothing. */
export type ZoneSelection = number | 'new' | null;

/** Every motion setting except the two that are not plain numbers. */
export type ZoneNumField = Exclude<ZoneSettingField, 'check_method' | 'alarm_rgb'>;

export const ZONE_NUM_FIELDS: readonly ZoneNumField[] = [
  'min_pixel_threshold', 'max_pixel_threshold',
  'min_alarm_pixels', 'max_alarm_pixels',
  'filter_x', 'filter_y',
  'min_filter_pixels', 'max_filter_pixels',
  'min_blob_pixels', 'max_blob_pixels',
  'min_blobs', 'max_blobs',
  'overload_frames', 'extend_alarm_frames',
];

/**
 * The six area thresholds legacy shows as a percentage of the zone with a
 * mirrored pixel box beside it (`zone.php:310-323`).
 */
export const ZONE_AREA_FIELDS = [
  'min_alarm_pixels', 'max_alarm_pixels',
  'min_filter_pixels', 'max_filter_pixels',
  'min_blob_pixels', 'max_blob_pixels',
] as const satisfies readonly ZoneNumField[];

export type ZoneAreaField = (typeof ZONE_AREA_FIELDS)[number];

/** Form state, so a half-typed or deliberately empty box stays empty. */
export type ZoneNums = Record<ZoneNumField, string>;

export const CHECK_METHODS = ['AlarmedPixels', 'FilteredPixels', 'Blobs'] as const;

export type AlarmChannel = 'r' | 'g' | 'b';

/**
 * What the form edits. The polygon is always in frame pixels, which is what
 * the canvas draws. The six area thresholds stay in the unit the zone is
 * stored in (`unit`), so a save writes back what was loaded; `AreaPair`
 * shows both forms.
 */
export interface ZoneDraft {
  id: number | null;
  name: string;
  type: string;
  points: Point[];
  /** Unit of `coords` and of the area thresholds in `nums`. */
  unit: ZoneUnit;
  /** `Coords` as loaded, so unmoved points go back unchanged; null when new. */
  storedCoords: string | null;
  checkMethod: string;
  /** Legacy's three 0–255 boxes, kept as typed so an empty one shows. */
  alarm: Record<AlarmChannel, string>;
  nums: ZoneNums;
}

export interface ZoneFrame {
  width: number;
  height: number;
}

function numString(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? '' : String(v);
}

export function emptyNums(): ZoneNums {
  return Object.fromEntries(ZONE_NUM_FIELDS.map((f) => [f, ''])) as ZoneNums;
}

/** Packed `(R << 16) | (G << 8) | B`, as `Zones.AlarmRGB` holds it. */
export function alarmFromPacked(rgb: number | null | undefined): Record<AlarmChannel, string> {
  // Legacy prints `($zone['AlarmRGB']>>16)&0xff` etc., so a NULL column
  // shows as 0 / 0 / 0 rather than three empty boxes.
  const v = rgb == null || !Number.isFinite(rgb) ? 0 : Math.floor(rgb) & 0xffffff;
  return { r: String((v >> 16) & 0xff), g: String((v >> 8) & 0xff), b: String(v & 0xff) };
}

export function alarmToPacked(alarm: Record<AlarmChannel, string>): number {
  const c = (s: string) => Math.min(255, Math.max(0, parseInt(s, 10) || 0));
  return (c(alarm.r) << 16) | (c(alarm.g) << 8) | c(alarm.b);
}

export function alarmToHex(alarm: Record<AlarmChannel, string>): string {
  return `#${alarmToPacked(alarm).toString(16).padStart(6, '0')}`;
}

/** The draft polygon's area in square capture pixels. */
export function draftAreaPx(points: Point[]): number {
  return Math.round(polygonArea(points));
}

/**
 * A stored zone as the form edits it. In a percent zone a threshold above
 * 100 is a pixel count that was never converted, and legacy converts it on
 * load (`zone.php:112-122`).
 */
export function draftFromZone(z: Zone, frame: ZoneFrame): ZoneDraft {
  const points = coordsToPixels(z.coords, frame);
  const unit = storedZoneUnit(z.coords);
  const nums = Object.fromEntries(ZONE_NUM_FIELDS.map((f) => [f, numString(z[f])])) as ZoneNums;
  if (unit === 'Percent') {
    const zonePx = draftAreaPx(points);
    for (const f of ZONE_AREA_FIELDS) {
      const v = z[f];
      if (v != null && v > 100 && zonePx > 0) nums[f] = areaFromPixels(unit, v, zonePx);
    }
  }
  return {
    id: z.id,
    name: z.name,
    type: z.type,
    points,
    unit,
    storedCoords: z.coords,
    checkMethod: z.check_method || 'AlarmedPixels',
    alarm: alarmFromPacked(z.alarm_rgb),
    nums,
  };
}

/**
 * Legacy's new zone (`zone.php:114-140`): the whole frame in percent, named
 * "New", Blobs, red, every threshold blank — so `validateForm` sends the operator to a
 * preset or the object-size tool before it will save.
 */
export function newZoneDraft(frame: ZoneFrame, name: string): ZoneDraft {
  const { width, height } = frame;
  return {
    id: null,
    name,
    type: 'Active',
    points: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }],
    unit: 'Percent',
    storedCoords: null,
    checkMethod: 'Blobs',
    alarm: { r: '255', g: '0', b: '0' },
    nums: emptyNums(),
  };
}

/**
 * The settings half of the save body. A field the current Type / Check Method
 * disables is left out entirely, so the column keeps its stored value — the
 * same thing legacy gets from not submitting a disabled input. A field that
 * is on but empty goes out as `null`, which clears it.
 */
export function settingsPayload(draft: ZoneDraft, enabled: ZoneFieldEnabled): ZoneSettingsPayload {
  const out: ZoneSettingsPayload = {};
  if (enabled.check_method) out.check_method = draft.checkMethod;
  if (enabled.alarm_rgb) out.alarm_rgb = alarmToPacked(draft.alarm);
  for (const field of ZONE_NUM_FIELDS) {
    if (!enabled[field]) continue;
    const raw = draft.nums[field].trim();
    const n = Number(raw);
    out[field] = raw !== '' && Number.isFinite(n) ? n : null;
  }
  return out;
}

/** The values `validateZoneForm` checks, read off a draft. */
export function formValues(draft: ZoneDraft): ZoneFormValues {
  const n = draft.nums;
  return {
    type: draft.type,
    checkMethod: draft.checkMethod,
    alarmRgb: draft.alarm,
    minPixelThreshold: n.min_pixel_threshold, maxPixelThreshold: n.max_pixel_threshold,
    filterX: n.filter_x, filterY: n.filter_y,
    minAlarmPixels: n.min_alarm_pixels, maxAlarmPixels: n.max_alarm_pixels,
    minFilterPixels: n.min_filter_pixels, maxFilterPixels: n.max_filter_pixels,
    minBlobPixels: n.min_blob_pixels, maxBlobPixels: n.max_blob_pixels,
    minBlobs: n.min_blobs, maxBlobs: n.max_blobs,
    selfIntersecting: isSelfIntersecting(draft.points),
  };
}

/** Two drafts say the same thing — what legacy's `checkDirty` compares. */
export function sameDraft(a: ZoneDraft, b: ZoneDraft): boolean {
  if (a.name !== b.name || a.type !== b.type || a.checkMethod !== b.checkMethod) return false;
  if (a.alarm.r !== b.alarm.r || a.alarm.g !== b.alarm.g || a.alarm.b !== b.alarm.b) return false;
  // Numbers by value, so "100" and "100.0" are not a change (`formState`).
  for (const f of ZONE_NUM_FIELDS) {
    const x = a.nums[f].trim();
    const y = b.nums[f].trim();
    if (x === '' || y === '' ? x !== y : Number(x) !== Number(y)) return false;
  }
  return samePoints(a.points, b.points);
}

/** The same polygon, give or take floating-point noise. */
function samePoints(a: Point[], b: Point[]): boolean {
  return a.length === b.length
    && a.every((p, i) => Math.abs(p.x - b[i].x) < 1e-6 && Math.abs(p.y - b[i].y) < 1e-6);
}

/**
 * A preset onto the draft, as legacy's `applyPreset` (`zone.js:255-293`)
 * does: the check method and the thresholds, never the name or the type. The
 * area values go in as whatever unit the zone is stored in.
 */
export function applyPresetToDraft(draft: ZoneDraft, preset: ZonePreset): ZoneDraft {
  const zonePx = draftAreaPx(draft.points);
  const nums = { ...draft.nums };
  for (const f of ZONE_NUM_FIELDS) {
    const v = preset[f];
    if (v === undefined) continue; // the response did not carry it
    if (v === null) { nums[f] = ''; continue; }
    if (!isAreaField(f)) nums[f] = String(v);
    else if (preset.units === 'Percent') nums[f] = areaFromPercent(draft.unit, v, zonePx);
    else nums[f] = areaFromPixels(draft.unit, v, zonePx);
  }
  return { ...draft, checkMethod: preset.check_method || draft.checkMethod, nums };
}

function isAreaField(f: ZoneNumField): f is ZoneAreaField {
  return (ZONE_AREA_FIELDS as readonly string[]).includes(f);
}

/**
 * The draft's detection settings as a preset, the way legacy's `save_preset`
 * stores them: always Active and Percent, areas as a share of the zone, and
 * the disabled boxes included. The two frame counts are NOT NULL columns, so
 * a blank one is 0.
 */
export function presetFromDraft(draft: ZoneDraft, name: string): CreateZonePresetPayload {
  const zonePx = draftAreaPx(draft.points);
  const out: CreateZonePresetPayload = {
    name, type: 'Active', units: 'Percent', check_method: draft.checkMethod,
  };
  for (const f of ZONE_NUM_FIELDS) {
    const raw = isAreaField(f) ? areaToPercent(draft.unit, draft.nums[f], zonePx) : draft.nums[f].trim();
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n)) out[f] = f === 'overload_frames' || f === 'extend_alarm_frames' ? 0 : null;
    else out[f] = isAreaField(f) ? Math.min(100, Math.max(0, n)) : n;
  }
  return out;
}

/** The undo step for one coordinate: typing in its box and nudging it are one. */
export function pointStep(index: number, axis: 'x' | 'y'): string {
  return `point-${index}-${axis}`;
}

/** Legacy keeps this many undo steps (`zone.js`). */
const UNDO_LIMIT = 50;

/** Typing goes to the field, not to the zone (`isTextEntryTarget`). */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
}

export interface UseZoneEditorArgs {
  monitorId: number;
  width: number;
  height: number;
  /**
   * Zone the parent wants open — a list row, or `'new'` for Add New Zone.
   * Omit to leave the selection to the editor.
   */
  openZoneId?: ZoneSelection;
  /** Fires when the selection changes, so the parent can mirror it. */
  onSelectionChange?: (id: ZoneSelection) => void;
  /**
   * How to tell the operator the capture process restarts after a Privacy
   * zone save. Legacy uses `alert()` (`zone.js:522`); a toast by default.
   */
  notifyPrivacyRestart?: (message: string) => void;
  /**
   * Told why a save was refused, all reasons in one message. Legacy uses
   * `alert()` (`zone.js`); without this the caller shows `errors` itself.
   */
  notifyErrors?: (message: string) => void;
  /** Settings the monitor's capture engine doesn't use: not checked, and left out of a save. */
  ignored?: ReadonlySet<ZoneSettingField>;
}

const NOTHING_IGNORED: ReadonlySet<ZoneSettingField> = new Set();

export interface ZoneEditorState {
  monitorId: number;
  ignored: ReadonlySet<ZoneSettingField>;
  frame: ZoneFrame;
  zones: Zone[];
  zonesLoading: boolean;
  presets: ZonePreset[];
  selectedId: ZoneSelection;
  select: (id: ZoneSelection) => void;
  startNewZone: () => void;
  /** Cancel: drop the draft and close. */
  cancel: () => void;
  draft: ZoneDraft | null;
  setDraft: (next: ZoneDraft) => void;
  /**
   * Replace the polygon, undoably. Changes in a row with the same `step` are
   * one undo step: a drag, or the keystrokes in one coordinate box.
   */
  setPoints: (points: Point[], step?: string) => void;
  /** Legacy's Undo: the polygon as it was before the last change. */
  undo: () => void;
  canUndo: boolean;
  /** The vertex the arrow keys move, or null. */
  selectedPoint: number | null;
  selectPoint: (index: number) => void;
  /** Something differs from what was loaded — legacy's Reset enable. */
  dirty: boolean;
  /** Legacy's Reset: back to the zone as it was opened. */
  reset: () => void;
  /** Bumped by every reset, so tools holding their own state can drop it. */
  resetCount: number;
  /** Legacy's Refresh reloads the page: drop the edits and fetch the zone again. */
  refresh: () => void;
  enabled: ZoneFieldEnabled | null;
  /** The draft polygon's area in square pixels (legacy's `areaPixels`). */
  zonePx: number;
  /** …and as a share of the frame (legacy's `areaPercent`). */
  zonePct: number;
  selfIntersecting: boolean;
  setNum: (field: ZoneNumField, value: string) => void;
  /** Type into the % box: the pixel value follows, clamped to 0–100%. */
  setAreaPercent: (field: ZoneAreaField, pct: string) => void;
  /** Type into the px box: clamped to the zone's own area. */
  setAreaPixels: (field: ZoneAreaField, px: string) => void;
  setAlarmChannel: (channel: AlarmChannel, value: string) => void;
  setAlarmHex: (hex: string) => void;
  /** The preset the select has chosen, or null for "Choose Preset". */
  preset: ZonePreset | null;
  /** Pick a preset and apply it, as legacy's select does. */
  choosePreset: (presetId: number | null) => void;
  /** Load: write the chosen preset's settings into the form again. */
  applyPreset: () => void;
  /** Ask for a name and store the form's settings under it. */
  savePreset: () => void;
  /** The chosen preset is the operator's own, so it can be deleted. */
  canDeletePreset: boolean;
  /** Confirm, then delete the chosen preset. */
  removePreset: () => void;
  presetBusy: boolean;
  /** Validation messages from the last Save attempt. */
  errors: string[];
  /** Validate, then create or update. */
  save: () => void;
  saving: boolean;
  remove: () => void;
  removing: boolean;
}

/**
 * The zone editor's state and verbs, shared by both skins' layouts — legacy
 * `?view=zone&mid=&zid=` (`views/zone.php`, `views/js/zone.js`).
 *
 * Edits stay local until Save. A zone goes back in the unit it was stored
 * in, with `units` saying which: zm-api's pipeline trusts that column, so
 * pixel coords labelled `Percent` would be read as percentages there.
 */
export function useZoneEditor({
  monitorId, width, height, openZoneId, onSelectionChange, notifyPrivacyRestart, notifyErrors,
  ignored = NOTHING_IGNORED,
}: UseZoneEditorArgs): ZoneEditorState {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const frame = useMemo(() => ({ width, height }), [width, height]);

  const zonesQ = useQuery({
    queryKey: ['zones', monitorId],
    queryFn: () => listZonesForMonitor(monitorId, { page: 1, page_size: 100 }),
  });
  const zones: Zone[] = useMemo(() => zonesQ.data?.items ?? [], [zonesQ.data]);

  const presetsQ = useQuery({
    queryKey: ['zonePresets'],
    queryFn: listZonePresets,
    staleTime: 5 * 60_000,
  });
  const presets = presetsQ.data?.items ?? [];

  // Selection is controlled when the parent passes `openZoneId` and owned
  // here otherwise. No effect syncs the two — that only ever fights the parent.
  const controlled = openZoneId !== undefined;
  const [internalId, setInternalId] = useState<ZoneSelection>(null);
  const selectedId: ZoneSelection = controlled ? openZoneId : internalId;

  const select = (id: ZoneSelection) => {
    if (!controlled) setInternalId(id);
    onSelectionChange?.(id);
  };

  // The draft the form starts from, rebuilt whenever the selection moves.
  const baseDraft = useMemo<ZoneDraft | null>(() => {
    if (selectedId == null) return null;
    if (selectedId === 'new') return newZoneDraft(frame, t('New'));
    const z = zones.find((x) => x.id === selectedId);
    return z ? draftFromZone(z, frame) : null; // null while the list is still loading
  }, [selectedId, zones, frame, t]);

  // Unsaved edits, tagged with the zone they belong to. A refetch of the
  // list lands underneath without wiping what the operator typed, and
  // selecting another zone shows that zone's stored values again.
  const [edited, setEdited] = useState<{ for: number | 'new'; draft: ZoneDraft } | null>(null);
  const [errorState, setErrorState] = useState<{ for: ZoneSelection; errors: string[] }>({ for: null, errors: [] });
  const [resetCount, setResetCount] = useState(0);
  const draft = edited && edited.for === selectedId ? edited.draft : baseDraft;
  const setDraft = (next: ZoneDraft) => {
    if (selectedId != null) setEdited({ for: selectedId, draft: next });
  };
  const errors = errorState.for === selectedId ? errorState.errors : [];

  // Undo holds polygons only, as legacy's does; it belongs to the open zone.
  const [history, setHistory] = useState<{ for: ZoneSelection; stack: Point[][]; step: string | null }>(
    { for: null, stack: [], step: null },
  );
  const undoStack = history.for === selectedId ? history.stack : [];
  const [picked, setPicked] = useState<{ for: ZoneSelection; index: number } | null>(null);
  const selectedPoint = draft && picked && picked.for === selectedId && picked.index < draft.points.length
    ? picked.index : null;

  /** Remember `points` for Undo, unless `step` carries on the last change. */
  const pushUndo = (points: Point[], step: string | null) => {
    setHistory((h) => {
      const stack = h.for === selectedId ? h.stack : [];
      if (step != null && h.for === selectedId && h.step === step) return h;
      return { for: selectedId, stack: [...stack, points].slice(-UNDO_LIMIT), step };
    });
  };

  const setPoints = (points: Point[], step?: string) => {
    if (!draft || samePoints(points, draft.points)) return;
    pushUndo(draft.points, step ?? null);
    // Adding or removing a vertex renumbers them, so the selection is stale.
    if (points.length !== draft.points.length) setPicked(null);
    setDraft({ ...draft, points });
  };

  const undo = () => {
    const last = undoStack.at(-1);
    if (!draft || !last) return;
    setHistory({ for: selectedId, stack: undoStack.slice(0, -1), step: null });
    setPicked(null);
    setDraft({ ...draft, points: last });
  };

  const dirty = !!(draft && baseDraft && !sameDraft(draft, baseDraft));
  const reset = () => {
    // Undo can bring back the polygon Reset throws away, as legacy's can.
    if (draft && baseDraft && !samePoints(draft.points, baseDraft.points)) pushUndo(draft.points, null);
    setPicked(null);
    setEdited(null);
    setErrorState({ for: null, errors: [] });
    setResetCount((n) => n + 1);
  };

  const cancel = () => {
    setEdited(null);
    setHistory({ for: null, stack: [], step: null });
    setPicked(null);
    setErrorState({ for: null, errors: [] });
    select(null);
  };

  const zonePx = draft ? draftAreaPx(draft.points) : 0;
  const frameArea = width * height;
  const zonePct = frameArea > 0 ? (zonePx / frameArea) * 100 : 0;
  const selfIntersecting = draft ? isSelfIntersecting(draft.points) : false;
  const enabled = draft ? zoneFieldEnabledFor(draft.type, draft.checkMethod, ignored) : null;

  const setNum = (field: ZoneNumField, value: string) => {
    if (!draft) return;
    // Legacy clamps the pixel thresholds to a byte as you type.
    const v = field === 'min_pixel_threshold' || field === 'max_pixel_threshold' ? clampUnsignedByte(value) : value;
    setDraft({ ...draft, nums: { ...draft.nums, [field]: v } });
  };

  const setAreaPercent = (field: ZoneAreaField, pct: string) => {
    if (!draft) return;
    const n = parseFloat(pct);
    const value = pct.trim() !== '' && Number.isFinite(n)
      ? areaFromPercent(draft.unit, Math.min(100, Math.max(0, n)), zonePx)
      : '';
    setDraft({ ...draft, nums: { ...draft.nums, [field]: value } });
  };

  const setAreaPixels = (field: ZoneAreaField, raw: string) => {
    if (!draft) return;
    const n = parseInt(raw, 10);
    const value = raw.trim() !== '' && Number.isFinite(n)
      ? areaFromPixels(draft.unit, Math.max(0, zonePx > 0 ? Math.min(n, zonePx) : n), zonePx)
      : '';
    setDraft({ ...draft, nums: { ...draft.nums, [field]: value } });
  };

  const setAlarmChannel = (channel: AlarmChannel, value: string) => {
    if (!draft) return;
    setDraft({ ...draft, alarm: { ...draft.alarm, [channel]: clampUnsignedByte(value) } });
  };

  const setAlarmHex = (hex: string) => {
    if (!draft) return;
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
    if (!m) return;
    setDraft({
      ...draft,
      alarm: { r: String(parseInt(m[1], 16)), g: String(parseInt(m[2], 16)), b: String(parseInt(m[3], 16)) },
    });
  };

  const [presetId, setPresetId] = useState<number | null>(null);
  const preset = presets.find((p) => p.id === presetId) ?? null;
  const canDeletePreset = preset != null && !isBuiltinPreset(preset);

  const applyPreset = (p = preset) => {
    if (p && draft) setDraft(applyPresetToDraft(draft, p));
  };
  const choosePreset = (id: number | null) => {
    setPresetId(id);
    applyPreset(presets.find((p) => p.id === id) ?? null);
  };

  const savePresetMutation = useMutation({
    mutationFn: async (payload: CreateZonePresetPayload) => {
      const same = presets.filter((p) => !isBuiltinPreset(p) && p.name.toLowerCase() === payload.name.toLowerCase());
      const created = await createZonePreset(payload);
      // Legacy overwrites a preset of the same name. PATCH cannot blank a
      // threshold (it reads null as "leave alone"), so the new one replaces
      // the old, which goes only once the new one is stored.
      for (const old of same) await deleteZonePreset(old.id);
      return created;
    },
    onSuccess: (created) => setPresetId(created.id),
    onError: toast.apiError,
    onSettled: () => qc.invalidateQueries({ queryKey: ['zonePresets'] }),
  });

  const savePreset = () => {
    if (!draft) return;
    const answer = window.prompt(t('Enter zone preset name:'), canDeletePreset ? preset.name : '');
    if (answer === null) return;
    const name = answer.trim();
    if (name === '' || name.length > 64 || isBuiltinPresetName(name)) {
      window.alert(t('Please enter a valid preset name that does not match a built-in preset.'));
      return;
    }
    savePresetMutation.mutate(presetFromDraft(draft, name));
  };

  const deletePresetMutation = useMutation({
    mutationFn: deleteZonePreset,
    onSuccess: () => setPresetId(null),
    onError: toast.apiError,
    onSettled: () => qc.invalidateQueries({ queryKey: ['zonePresets'] }),
  });

  const removePreset = () => {
    if (!preset || !canDeletePreset) return;
    if (window.confirm(t('Are you sure you want to delete this preset?'))) deletePresetMutation.mutate(preset.id);
  };

  // Legacy's page keys (`onZoneKeydown`): Ctrl/Cmd+Z undoes, and the arrows
  // move the selected point by 1% of the frame, 10% with Shift.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!draft || e.altKey || e.defaultPrevented || isTextEntry(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.shiftKey || e.key.toLowerCase() !== 'z' || undoStack.length === 0) return;
        e.preventDefault();
        undo();
        return;
      }
      if (selectedPoint == null) return;
      const size = e.shiftKey ? 10 : 1;
      const step = {
        ArrowLeft: { x: -size, y: 0 }, ArrowRight: { x: size, y: 0 },
        ArrowUp: { x: 0, y: -size }, ArrowDown: { x: 0, y: size },
      }[e.key];
      if (!step) return;
      e.preventDefault();
      const move = (v: number, pct: number, max: number) => (pct ? Math.min(max, Math.max(0, v + (pct * max) / 100)) : v);
      setPoints(
        draft.points.map((p, i) => (i === selectedPoint
          ? { x: move(p.x, step.x, width), y: move(p.y, step.y, height) } : p)),
        pointStep(selectedPoint, step.x ? 'x' : 'y'),
      );
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['zones', monitorId] });
    void qc.invalidateQueries({ queryKey: ['monitor', monitorId] });
    refreshDetection(qc, monitorId);
  };

  const saveMutation = useMutation({
    mutationFn: async (d: ZoneDraft) => {
      const coords = zoneCoordsForSave(d.points, d.unit, d.storedCoords, frame);
      const settings = settingsPayload(d, zoneFieldEnabledFor(d.type, d.checkMethod, ignored));
      if (d.id == null) {
        await createZone(monitorId, {
          name: d.name, type: d.type, units: d.unit,
          coords, num_coords: d.points.length,
          ...settings,
        });
      } else {
        await updateZone(d.id, { name: d.name, type: d.type, units: d.unit, coords, ...settings });
      }
      // Returned, not read off `draft`: by the time this settles the
      // selection has moved on.
      return d.type;
    },
    onSuccess: (savedType) => {
      // Legacy alerts on every Privacy-zone save (`zone.js:521`): the capture
      // process has to restart before the blackout changes on the stream.
      if (savedType === 'Privacy') {
        const message = t('Capture process for this monitor will be restarted for the Privacy zone changes to take effect.');
        if (notifyPrivacyRestart) notifyPrivacyRestart(message); else toast.info(message);
      }
      invalidate();
      // 1.39.41 returns to the zones list after a save (`actions/zone.php:84-91`).
      cancel();
    },
    onError: toast.apiError,
  });

  const save = () => {
    if (!draft) return;
    // zmc needs its thresholds to fit together. An engine that ignores most
    // of them has no such rules, only a polygon to get right.
    const found = ignored.size > 0
      ? (selfIntersecting ? [t('Polygon edges must not intersect')] : [])
      : validateZoneForm(formValues(draft), t);
    setErrorState({ for: selectedId, errors: found });
    if (found.length) {
      notifyErrors?.(found.join('\n'));
      return;
    }
    saveMutation.mutate(draft);
  };

  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteZone(id),
    onSuccess: () => {
      invalidate();
      cancel();
    },
    onError: toast.apiError,
  });

  const remove = () => {
    if (!draft || draft.id == null) return;
    if (window.confirm(t('Delete zone "{{name}}"?', { name: draft.name }))) deleteMutation.mutate(draft.id);
  };

  return {
    monitorId,
    ignored,
    frame,
    zones,
    zonesLoading: zonesQ.isLoading,
    presets,
    selectedId,
    select,
    startNewZone: () => select('new'),
    cancel,
    draft,
    setDraft,
    setPoints,
    undo,
    canUndo: undoStack.length > 0,
    selectedPoint,
    selectPoint: (index) => setPicked({ for: selectedId, index }),
    dirty,
    reset,
    resetCount,
    refresh: () => {
      reset();
      void zonesQ.refetch();
    },
    enabled,
    zonePx,
    zonePct,
    selfIntersecting,
    setNum,
    setAreaPercent,
    setAreaPixels,
    setAlarmChannel,
    setAlarmHex,
    preset,
    choosePreset,
    applyPreset: () => applyPreset(),
    savePreset,
    canDeletePreset,
    removePreset,
    presetBusy: savePresetMutation.isPending || deletePresetMutation.isPending,
    errors,
    save,
    saving: saveMutation.isPending,
    remove,
    removing: deleteMutation.isPending,
  };
}
