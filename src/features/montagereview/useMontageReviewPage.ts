import { reviewWallMonitors } from '@/features/monitors/wallMonitors';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAllMonitors } from '@/api/monitors';
import { useAuthStore } from '@/stores/auth';
import { getEvents } from '@/api/events';
import { listTags, type Tag } from '@/api/tags';
import { fitRange, type EventSpan } from './fitRange';
import { DEFAULT_REVIEW_FILTERS, eventEndMs, type ReviewEventFilters } from './useReviewEvents';
import { reviewFiltersFromStrip, reviewFiltersToStrip } from './sharedFilters';
import { useDisplayRate } from './useDisplayRate';
import { useEveryCellRecording } from './useWindowEvents';
import { useRouteSearch, searchInt, searchString } from '@/features/monitors/useRouteSearch';
import { useGroupSearchParam } from '@/features/monitors/useGroupSearchParam';
import { monitorIdsToSearch, type EventsSearchParams } from '@/features/events/eventsSearch';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { useEventsStripStore } from '@/stores/eventsStrip';
import { applyMontageSort, useMontageSort } from './useMontageSort';
import { useMontageStore, useReviewRangeStore, type StoredReviewRange } from '@/stores/montage';
import { useNoteTypeOptions, type NoteTypeOption } from '@/features/events/noteTypes';
import { useReviewClock, type ReviewClock } from './useReviewClock';
import type { Monitor } from '@/types';

export type ReviewRangePreset = '1h' | '8h' | '24h' | 'all' | 'live' | 'custom';

export interface ReviewRangePresetOption {
  value: ReviewRangePreset;
  label: string;
  icon: 'cal' | 'live';
}

/** Range presets with labels in the active language — use this to render. */
export function useReviewRangePresets(): ReviewRangePresetOption[] {
  const { t } = useTranslation();
  return useMemo(() => [
    { value: '1h',  label: t('1 hour'),     icon: 'cal' },
    { value: '8h',  label: t('8 hours'),    icon: 'cal' },
    { value: '24h', label: t('24 hours'),   icon: 'cal' },
    { value: 'all', label: t('All events'), icon: 'cal' },
    { value: 'live', label: t('Live'),      icon: 'live' },
  ], [t]);
}

/**
 * English-only snapshot of the presets (values + order). Kept for callers
 * that only need the ids; anything rendering a label should call
 * `useReviewRangePresets()`.
 */
export const REVIEW_RANGE_PRESETS: ReviewRangePresetOption[] = [
  { value: '1h',  label: '1 hour',     icon: 'cal' },
  { value: '8h',  label: '8 hours',    icon: 'cal' },
  { value: '24h', label: '24 hours',   icon: 'cal' },
  { value: 'all', label: 'All events', icon: 'cal' },
  { value: 'live', label: 'Live',      icon: 'live' },
];

/**
 * Legacy's Notes select (`Filter::simple_widget`): the event types ZoneMinder
 * offers for a LIKE match against an event's notes. The same list as the
 * events list's, labels included.
 */
export function useReviewNotesOptions(): NoteTypeOption[] {
  return useNoteTypeOptions();
}

/**
 * Legacy's speed slider (`montagereview.php:254`): 13 steps, `0` meaning
 * paused — the playhead then moves only by scrubbing. Browsers cap
 * `playbackRate` near 16, so the last two steps run the clock faster than
 * any cell can play and the cells step by seeking (`playbackRateFor`).
 */
export const REVIEW_SPEEDS = [0, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 20, 50];

/** Slider position of a speed; the nearest step for anything off-list. */
export function reviewSpeedIndex(speed: number): number {
  let best = 0;
  for (let i = 1; i < REVIEW_SPEEDS.length; i++) {
    if (Math.abs(REVIEW_SPEEDS[i] - speed) < Math.abs(REVIEW_SPEEDS[best] - speed)) best = i;
  }
  return best;
}

export function presetToRange(preset: ReviewRangePreset, now: Date): { start: Date; end: Date } {
  const ms = (h: number) => h * 60 * 60 * 1000;
  switch (preset) {
    case '1h':  return { start: new Date(now.getTime() - ms(1)),    end: now };
    case '8h':  return { start: new Date(now.getTime() - ms(8)),    end: now };
    case '24h': return { start: new Date(now.getTime() - ms(24)),   end: now };
    case 'all': return { start: new Date(now.getTime() - ms(24 * 30)), end: now }; // last 30 days as "all"
    case 'live': return { start: now, end: new Date(now.getTime() + ms(1)) };
    case 'custom': return { start: new Date(now.getTime() - ms(1)), end: now };
  }
}

/** Columns for a review grid of `count` cells. */
export function reviewGridColumns(count: number): number {
  if (count <= 1) return 1;
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

/**
 * Legacy `minTime` / `maxTime` (`YYYY-MM-DD HH:MM:SS`, server-local) or ISO.
 * Returns null for anything unparsable.
 */
export function parseLegacyTime(value: string | undefined): Date | null {
  if (!value) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(value) ? value.replace(' ', 'T') : value;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * `Date` → value for `<input type="datetime-local" step="1">`: local wall
 * clock, to the second like legacy's datetimepicker.
 */
export function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** A stored window, if it is still a usable one. */
export function parseStoredRange(range: StoredReviewRange | null): { start: Date; end: Date } | null {
  if (!range) return null;
  const start = new Date(range.start);
  const end = new Date(range.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || !(end > start)) return null;
  return { start, end };
}

/**
 * Legacy `&z<id>=1.4`: per-monitor zoom scales carried on the URL
 * (`montagereview.php`). Keys that are not `z<positive int>` are ignored.
 */
export function parseZoomParams(search: Record<string, unknown>): Record<number, number> {
  const out: Record<number, number> = {};
  for (const [key, raw] of Object.entries(search)) {
    const m = /^z(\d+)$/.exec(key);
    if (!m) continue;
    const scale = Number(raw);
    if (!Number.isFinite(scale) || scale <= 0) continue;
    out[Number(m[1])] = scale;
  }
  return out;
}

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Legacy `changeFilters` (`montagereview.js:1218-1290`): editing one of the
 * Date Time bounds keeps the window ordered and at most 24 h wide, moving the
 * other bound to fit. Legacy puts an inverted Start an hour before End and
 * collapses an inverted End onto Start; a zero-width window shows nothing, so
 * here End drags Start to an hour before it instead.
 */
export function editRangeBound(
  which: 'start' | 'end', value: Date, start: Date, end: Date,
): { start: Date; end: Date } {
  const v = value.getTime();
  if (which === 'start') {
    const e = end.getTime();
    if (v >= e) return { start: value, end: new Date(v + HOUR_MS) };
    if (e - v > DAY_MS) return { start: value, end: new Date(v + DAY_MS) };
    return { start: value, end };
  }
  const st = start.getTime();
  if (st >= v) return { start: new Date(v - HOUR_MS), end: value };
  if (v - st > DAY_MS) return { start: new Date(v - DAY_MS), end: value };
  return { start, end: value };
}

/** Slide the window by `fraction` of its width (negative = earlier). */
export function panRange(start: Date, end: Date, fraction: number): { start: Date; end: Date } {
  const span = end.getTime() - start.getTime();
  const delta = span * fraction;
  return { start: new Date(start.getTime() + delta), end: new Date(end.getTime() + delta) };
}

/**
 * Legacy `click_zoomin` / `click_zoomout`: scale the window by `factor`
 * (in: < 1, out: > 1) and centre it on `around`, the playhead. As legacy's
 * `clicknav` does, the end never passes `now`; the start stays put, so a
 * window near the present comes out shorter.
 */
export function zoomRange(
  start: Date, end: Date, factor: number, around: Date, now: Date = new Date(),
): { start: Date; end: Date } {
  const half = ((end.getTime() - start.getTime()) * factor) / 2;
  const a = around.getTime();
  const s = a - half;
  const e = Math.min(a + half, Math.max(now.getTime(), end.getTime()));
  // Never collapse below one minute.
  if (e - s < 60_000) return { start, end };
  return { start: new Date(s), end: new Date(e) };
}

/**
 * A search value as text. The router JSON-parses search values, so legacy's
 * `&speed=2` can arrive as the number 2.
 */
function searchText(search: Record<string, unknown>, key: string): string | undefined {
  const v = search[key];
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : undefined;
  return searchString(search, key);
}

export interface MontageReviewPageState {
  isAuthenticated: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  preset: ReviewRangePreset;
  setPreset: (preset: ReviewRangePreset) => void;
  /** Legacy Date Time >= / <= inputs; switches the preset to `custom`. */
  setCustomRange: (start: Date, end: Date) => void;
  /** One Date Time bound edited; the other follows legacy's 24 h cap. */
  setRangeBound: (which: 'start' | 'end', value: Date) => void;
  pan: (fraction: number) => void;
  zoom: (factor: number) => void;
  /** Legacy "Fit": shrink the window onto the events that exist. */
  fitToEvents: () => void;
  isFittingEvents: boolean;
  /** Set when Fit found nothing to fit; cleared on the next range change. */
  fitEventsEmpty: boolean;
  isLive: boolean;
  /**
   * Legacy's Live / History button: into live view, or back out of it onto
   * the window last reviewed (else the last hour).
   */
  toggleLive: () => void;
  clock: ReviewClock;
  /**
   * Legacy `#fps`: how often the wall refreshes, per second. Null ("evaluating
   * fps") until enough rounds with a picture in every cell have been measured.
   */
  displayRate: number | null;
  /** Legacy scale slider 0.1–1.0 (cell size relative to the camera). */
  scale: number;
  setScale: (s: number) => void;
  /**
   * Legacy Fit (`montagereview.js` `setFit`): pack the cells into what is
   * left of the viewport instead of sizing them from the Scale slider.
   */
  fit: boolean;
  setFit: (fit: boolean) => void;
  /** Per-monitor zoom scale (legacy `&z<id>=`); 1 unless zoomed. */
  monitorZoom: Record<number, number>;
  /** Multiply one monitor's zoom (legacy corner click: 1.15 / 1÷1.15). */
  zoomMonitor: (monitorId: number, factor: number) => void;
  /** Every monitor, for the filter bar. */
  allMonitors: Monitor[];
  setFilteredMonitors: (monitors: Monitor[]) => void;
  /** Filter-bar survivors that get a review cell (`reviewWallMonitors`) — the chip row. */
  enabled: Monitor[];
  selectedIds: Set<number>;
  /** Enabled monitors whose chip is on — the grid. */
  selectedMonitors: Monitor[];
  toggleMonitor: (id: number) => void;
  /** Legacy Archived / Tags / Notes event filters. */
  filters: ReviewEventFilters;
  setFilters: (patch: Partial<ReviewEventFilters>) => void;
  /** Tags to choose from, for the Tags select. */
  tags: Tag[];
  /**
   * Legacy Events button (`click_events`, #8248): the events list framed by
   * the reviewed window and the monitors on screen. Null while live or with
   * no monitor on screen, where legacy shows no button.
   */
  eventsSearch: Pick<EventsSearchParams, 'monitor_id' | 'start' | 'end'> | null;
}

/**
 * Earlier versions kept the review's filters to themselves in `zm-montage`.
 * Move a stored set into the shared store once, so it is not lost.
 */
function adoptStoredReviewFilters(): void {
  const { reviewFilters, setReviewFilters } = useMontageStore.getState();
  const own = reviewFiltersToStrip(reviewFilters);
  if (Object.values(own).every((v) => v === undefined)) return;
  setReviewFilters(DEFAULT_REVIEW_FILTERS);
  const { terms, save } = useEventsStripStore.getState();
  save({ ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined)), ...terms });
}

export interface MontageReviewPageOptions {
  /** Start the clock on open, as legacy does; see the option on `useReviewClock`. */
  autoplay?: boolean;
}

export function useMontageReviewPage({ autoplay = false }: MontageReviewPageOptions = {}): MontageReviewPageState {
  const { isAuthenticated } = useAuthStore();
  const qc = useQueryClient();
  const search = useRouteSearch();
  // Legacy `&GroupId=`: the console's group links open the review on that group.
  useGroupSearchParam();
  const urlMonitorId = searchInt(search, 'monitor_id');
  const urlMin = parseLegacyTime(searchString(search, 'min_time'));
  const urlMax = parseLegacyTime(searchString(search, 'max_time'));
  const hasUrlRange = !!(urlMin && urlMax && urlMax > urlMin);
  // Legacy `&current=`: where the playhead starts. On its own it also picks
  // the window — half an hour each side (`montagereview.php:97-101`).
  const urlCurrent = parseLegacyTime(searchString(search, 'current'));
  const urlLive = searchText(search, 'live');
  // Legacy's shared date cookies: the window this session last looked at.
  const setStoredRange = useReviewRangeStore((st) => st.setRange);
  const [storedRange] = useState(() => parseStoredRange(useReviewRangeStore.getState().range));

  const [preset, setPresetState] = useState<ReviewRangePreset>(
    urlLive != null && urlLive !== '0'
      ? 'live'
      : hasUrlRange || urlCurrent || storedRange ? 'custom' : '1h',
  );
  // A URL monitor preselects just that monitor; otherwise all once loaded.
  const [selectedIds, setSelectedIds] = useState<Set<number>>(
    () => new Set(urlMonitorId != null ? [urlMonitorId] : []),
  );
  // Legacy `&scale=` (0.1–1.0; anything above 1.1 falls back to 1).
  const [scale, setScale] = useState(() => {
    const raw = Number(searchText(search, 'scale'));
    return Number.isFinite(raw) && raw >= 0.1 && raw <= 1 ? raw : 1;
  });
  // Legacy `&z<id>=`: per-monitor zoom, stepped ±15 % by a corner click.
  const [monitorZoom, setMonitorZoom] = useState<Record<number, number>>(() => parseZoomParams(search));
  const zoomMonitor = (monitorId: number, factor: number) =>
    setMonitorZoom((prev) => {
      const next = Math.min(8, Math.max(0.25, (prev[monitorId] ?? 1) * factor));
      return { ...prev, [monitorId]: next };
    });
  // Legacy carries fit mode on the URL (`&fit=0|1`). It holds for this visit
  // only (`montagereview.php` starts every page fitted); the Fit button is
  // what changes the remembered preference.
  const { reviewFit: storedFit, setReviewFit } = useMontageStore();
  const [urlFit, setUrlFit] = useState<boolean | null>(() => {
    const raw = search.fit;
    if (raw == null || raw === '') return null;
    return raw === '1' || raw === 1 || raw === true || raw === 'true';
  });
  const fit = urlFit ?? storedFit;
  const setFit = (next: boolean) => {
    setUrlFit(null);
    setReviewFit(next);
  };
  // Legacy `&speed=`: the slider's opening position, ahead of the cookie.
  const setStoredSpeed = useMontageStore((st) => st.setReviewSpeed);
  useEffect(() => {
    const raw = Number(searchText(search, 'speed'));
    if (Number.isFinite(raw) && raw >= 0) setStoredSpeed(raw);
    // URL values are read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Legacy keeps Archived / Tags / Notes in cookies it shares with the events
  // list (refs #4976), so both pages read one store.
  useState(adoptStoredReviewFilters);
  const stripTerms = useEventsStripStore((st) => st.terms);
  const filters = useMemo(() => reviewFiltersFromStrip(stripTerms), [stripTerms]);
  const setFilters = (patch: Partial<ReviewEventFilters>) => {
    const { terms, save } = useEventsStripStore.getState();
    save({ ...terms, ...reviewFiltersToStrip({ ...reviewFiltersFromStrip(terms), ...patch }) });
  };
  const isLive = preset === 'live';

  // Initial range, in legacy's order (`montagereview.php:97-116`): the URL's,
  // a window around `current`, the stored one, else the last hour.
  const initialRange = useMemo(
    () => (hasUrlRange
      ? { start: urlMin!, end: urlMax! }
      : urlCurrent
        ? { start: new Date(urlCurrent.getTime() - 1800_000), end: new Date(urlCurrent.getTime() + 1800_000) }
        : storedRange ?? presetToRange('1h', new Date())),
    // URL values are read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  // Live has no playhead to move: a page opened on `?live=1` must not run
  // the clock unseen, or it reaches the window's end and zeroes the stored
  // speed. History resumes the motion when live is left.
  const clock = useReviewClock(initialRange.start, initialRange.end, { autoplay: autoplay && preset !== 'live' });

  // `&current=` places the playhead once the clock exists.
  useEffect(() => {
    if (urlCurrent) clock.setCurrentTime(urlCurrent);
    // URL values are read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Legacy writes the window back to its date cookies on every load and
  // navigation, so the next visit opens where this one left off. Live mode
  // has no window to keep.
  const rangeStartMs = clock.rangeStart.getTime();
  const rangeEndMs = clock.rangeEnd.getTime();
  useEffect(() => {
    if (isLive) return;
    setStoredRange({ start: new Date(rangeStartMs).toISOString(), end: new Date(rangeEndMs).toISOString() });
  }, [isLive, rangeStartMs, rangeEndMs, setStoredRange]);

  // Both in one call: a separate `setCurrentTime` would clamp the playhead
  // against the range it is replacing.
  const applyRange = (start: Date, end: Date) => clock.setRange(start, end, start);

  // Anything that moves the window drops a fit still waiting for its events,
  // so a late answer cannot replace a window picked after it.
  const windowPick = useRef(0);
  const pickWindow = () => {
    windowPick.current += 1;
    setIsFittingEvents(false);
  };

  const setPreset = (next: ReviewRangePreset) => {
    // All Events covers every recorded event, and which those are takes a
    // request per monitor: the window on screen stays until they are in.
    if (next === 'all' && selectedMonitors.length > 0) {
      fitToEvents('all', true);
      return;
    }
    pickWindow();
    showPreset(next);
  };

  const showPreset = (next: ReviewRangePreset) => {
    setPresetState(next);
    if (next === 'custom') return;
    const range = presetToRange(next, new Date());
    if (next === 'live') {
      applyRange(range.start, range.end);
      clock.pause();
      return;
    }
    // Legacy `clicknav` carries `&current=` when the playhead lies inside
    // the new window, and starts at the window's start otherwise.
    const at = clock.currentTime.getTime();
    const keep = !isLive && at >= range.start.getTime() && at <= range.end.getTime();
    clock.setRange(range.start, range.end, keep ? clock.currentTime : range.start);
    // Leaving live for history picks the motion back up, as toggleLive does.
    if (isLive && autoplay) clock.play();
  };

  const toggleLive = () => {
    if (!isLive) {
      setPreset('live');
      return;
    }
    // The stored window is the last one reviewed: live never writes it.
    const back = parseStoredRange(useReviewRangeStore.getState().range);
    if (!back) {
      setPreset('1h');
      if (autoplay) clock.play();
      return;
    }
    pickWindow();
    setPresetState('custom');
    applyRange(back.start, back.end);
    if (autoplay) clock.play();
  };

  const setCustomRange = (start: Date, end: Date) => {
    if (!(end > start)) return;
    pickWindow();
    setPresetState('custom');
    applyRange(start, end);
  };

  const setRangeBound = (which: 'start' | 'end', value: Date) => {
    if (Number.isNaN(value.getTime())) return;
    const r = editRangeBound(which, value, clock.rangeStart, clock.rangeEnd);
    setCustomRange(r.start, r.end);
  };

  const pan = (fraction: number) => {
    const r = panRange(clock.rangeStart, clock.rangeEnd, fraction);
    pickWindow();
    setPresetState('custom');
    clock.setRange(r.start, r.end);
  };
  const zoom = (factor: number) => {
    const r = zoomRange(clock.rangeStart, clock.rangeEnd, factor, clock.currentTime);
    pickWindow();
    setPresetState('custom');
    clock.setRange(r.start, r.end);
  };

  // Fit. The tracks fetch their own events per monitor, so rather than hold a
  // second copy here we ask the API for each selected monitor's first and
  // last event — two tiny requests per monitor, and only when Fit is clicked.
  const [isFittingEvents, setIsFittingEvents] = useState(false);
  const [fitEventsEmpty, setFitEmpty] = useState(false);
  /**
   * `as` is the preset the fitted window shows under; `force` lets All
   * Events start a fit even while an earlier one is still running. When
   * there is nothing to fit, All Events shows the last 30 days.
   */
  const fitToEvents = (as: ReviewRangePreset = 'custom', force = false) => {
    if ((isFittingEvents && !force) || selectedMonitors.length === 0) return;
    windowPick.current += 1;
    const pick = windowPick.current;
    const nothingToFit = () => {
      if (pick !== windowPick.current) return;
      setFitEmpty(true);
      if (as === 'all') showPreset('all');
    };
    setIsFittingEvents(true);
    setFitEmpty(false);
    const edge = (monitorId: number, direction: 'asc' | 'desc') =>
      qc.fetchQuery({
        queryKey: ['reviewEdge', monitorId, direction],
        queryFn: () => getEvents({ monitor_id: monitorId, page: 1, page_size: 1, sort: 'start_time', direction }),
        staleTime: 30_000,
      });
    void Promise.all(
      selectedMonitors.flatMap((m) => [edge(m.id, 'asc'), edge(m.id, 'desc')]),
    )
      .then((pages) => {
        const nowMs = Date.now();
        const spans: EventSpan[] = [];
        for (const page of pages) {
          for (const event of page.items ?? []) {
            const startMs = Date.parse(event.start_date_time ?? '');
            const endMs = eventEndMs(event, nowMs);
            if (!Number.isNaN(startMs) && endMs != null) spans.push({ startMs, endMs });
          }
        }
        if (pick !== windowPick.current) return;
        const range = fitRange(spans);
        if (!range) {
          nothingToFit();
          return;
        }
        setPresetState(as);
        applyRange(range.start, range.end);
        if (isLive && autoplay) clock.play();
      })
      .catch(nothingToFit)
      .finally(() => { if (pick === windowPick.current) setIsFittingEvents(false); });
  };

  // Every live monitor; `reviewWallMonitors` decides which get a cell.
  const monitorsQ = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
  });
  const allMonitors: Monitor[] = monitorsQ.data ?? [];

  const tagsQ = useQuery({
    queryKey: ['tags'],
    queryFn: () => listTags({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
    staleTime: 60_000,
  });

  // Shared <MonitorFilterBar/> output. Layered on top of the per-monitor
  // chip toggles further down — so the chip row only offers monitors that
  // survive the filter bar's group/source/etc. selections.
  const [filteredMonitors, setFilteredMonitors] = useState<Monitor[] | null>(null);
  // Legacy orders the wall by the `MontageSort<groupIds>` user preference.
  const groupIds = useMonitorFilterStore((st) => st.groupIds);
  const sortValue = useMontageSort(groupIds);
  // Legacy montagereview.php: every monitor the filter returns except
  // WebSite ones, whatever its Capturing; deleted ones on a Status Deleted pick.
  const enabled = applyMontageSort(reviewWallMonitors(allMonitors, filteredMonitors), sortValue);

  // Default selection: every monitor that comes into play is selected the
  // first time it appears, unless the URL named one. Seeded during render so
  // the first paint already shows the full wall; a chip cleared by hand stays
  // cleared because its monitor has been seen. A monitor that first appears
  // later (a deleted one picked by Status Deleted) joins selected, as legacy
  // gives it a cell.
  const [seenIds, setSeenIds] = useState<ReadonlySet<number>>(() => new Set());
  const fresh = enabled.filter((m) => !seenIds.has(m.id)).map((m) => m.id);
  if (fresh.length > 0) {
    setSeenIds(new Set([...seenIds, ...fresh]));
    if (urlMonitorId == null) setSelectedIds((prev) => new Set([...prev, ...fresh]));
  }

  const selectedMonitors = enabled.filter((m) => selectedIds.has(m.id));

  const everyCellHasPicture = useEveryCellRecording(
    selectedMonitors, clock.rangeStart, clock.rangeEnd, filters, clock.currentTime, clock.isPlaying && !isLive,
  );
  const displayRate = useDisplayRate(clock.currentTime, everyCellHasPicture);

  const toggleMonitor = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return {
    isAuthenticated,
    isLoading: monitorsQ.isLoading,
    isError: monitorsQ.isError,
    error: monitorsQ.error,
    refetch: () => { void monitorsQ.refetch(); },
    preset,
    setPreset,
    setCustomRange,
    setRangeBound,
    pan,
    zoom,
    fitToEvents: () => fitToEvents(),
    isFittingEvents,
    fitEventsEmpty,
    isLive,
    toggleLive,
    clock,
    displayRate,
    scale,
    setScale,
    fit,
    setFit,
    monitorZoom,
    zoomMonitor,
    allMonitors,
    setFilteredMonitors,
    enabled,
    selectedIds,
    selectedMonitors,
    toggleMonitor,
    filters,
    setFilters,
    tags: tagsQ.data?.items ?? [],
    eventsSearch: isLive || selectedMonitors.length === 0
      ? null
      : {
          monitor_id: monitorIdsToSearch(selectedMonitors.map((m) => m.id)),
          // The list's date boxes hold the viewer's wall clock, as this
          // page's own Date Time inputs do.
          start: toLocalInputValue(clock.rangeStart),
          end: toLocalInputValue(clock.rangeEnd),
        },
  };
}
