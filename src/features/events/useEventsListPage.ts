import { useMirroredState } from '@/hooks/useMirroredState';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  getEvents,
  legacySortFieldToApi,
  type EventSortField,
  type EventsPage,
  type SortDirection,
} from '@/api/events';
import {
  getFilter, parseFilterQuery, previewFilter, type FilterAstExpr, type FilterTerm,
} from '@/api/filters';
import { listGroupMonitors, listGroups, type Group, type GroupMonitor } from '@/api/groups';
import { getAllMonitors } from '@/api/monitors';
import { getStorageList } from '@/api/storage';
import { listTags, type Tag } from '@/api/tags';
import { useAuthStore } from '@/stores/auth';
import { useEventPlaybackStore } from '@/stores/eventPlayback';
import { useEventsColumnsStore, EVENTS_COLUMNS, type EventsColumnKey } from '@/stores/eventsColumns';
import { pickStripTerms, useEventsStripStore, type EventsStripTerms } from '@/stores/eventsStrip';
import { useZmConfig } from '@/features/config/useZmConfig';
import { useServerTimeZoneStatus } from '@/features/config/useDateTimeFormat';
import { sumEventDurations, sumEventDiskSpace } from '@/features/events/duration';
import { downloadRows, exportStamp, type ExportFormat } from '@/lib/tableExport';
import { toLocalDatetime } from '@/features/reports/datetime';
import i18next from '@/i18n';
import type { Monitor, ZmEvent } from '@/types';
import { eventsExportTable, type EventsExportCells } from './eventsCsv';
import {
  groupIdsFromSearch,
  groupIdsToSearch,
  monitorIdsFromSearch,
  monitorIdsToSearch,
  notesFromSearch,
  notesToSearch,
  parseTermsParam,
  stripFromTerms,
  tagsFromSearch,
  tagsToSearch,
  termsFromEventsSearch,
  type EventNavSearch,
  type EventsSearchParams,
  type EventsStripValues,
} from './eventsSearch';
import { pickTags, resolveTagRule, tagPicksToApi, type TagPick } from './tagFilter';
import { previewReasons, termsToPreviewQuery } from './termsPreview';

/**
 * Lower bound for the default "last hour" start-time filter. Pulled into a
 * helper so tests / time-mocked code paths can reason about it directly.
 * Returns a full ISO timestamp (`YYYY-MM-DDTHH:MM:SSZ`). The backend's
 * `start_time` query strict-parses — the short form (no seconds / no Z)
 * is rejected with a JSON parse error, which silently returns 0 events
 * (see BACKEND-TICKETS.md / e2e events.spec.ts regression).
 */
export function defaultStartTimeLowerBound(now: Date = new Date()): string {
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  return toApiTimestamp(oneHourAgo);
}

function toApiTimestamp(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Normalises a date/time input to the full ISO timestamp the backend's
 * strict parser wants. Accepts what the two input types emit:
 *  - `YYYY-MM-DD` (`<input type="date">`) → local midnight that day;
 *  - `YYYY-MM-DDTHH:MM[:SS]` (`<input type="datetime-local">`) → that local
 *    wall-clock time.
 * Both are interpreted in the browser's zone — the operator typed a local
 * time, not a UTC one. A value that already carries `Z` or an offset passes
 * through unchanged.
 */
export function dateInputToStartTime(value: string): string {
  if (!value) return '';
  if (/(Z|[+-]\d{2}:\d{2})$/.test(value)) return value;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00` : value);
  return Number.isNaN(d.getTime()) ? '' : toApiTimestamp(d);
}

/** The inverse: an ISO lower bound as the `datetime-local` input value. */
export function startTimeToDateInput(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : toLocalDatetime(d);
}

export type ArchivedFilter = 'all' | 'archived' | 'unarchived';

/** The "All" entry of the page-size list, `page_size=0` in the URL. */
export const EVENTS_ALL_PAGE_SIZE = 0;

/**
 * Page sizes offered in the selector: legacy's bootstrap-table list
 * (`data-page-list="[5, 10, 25, 50, 100, 200, 500, 1000, All]"` in
 * `events.php`).
 */
export const EVENTS_PAGE_SIZE_OPTIONS: readonly number[] = [5, 10, 25, 50, 100, 200, 500, 1000, EVENTS_ALL_PAGE_SIZE];

/**
 * "All" is read in pages of 1000, at most this many. Past that the page
 * would hold more rows than a browser draws; the list says it stopped.
 */
export const EVENTS_ALL_MAX_PAGES = 10;

/** Every page of a listing as one, up to `EVENTS_ALL_MAX_PAGES`; `signal` stops it between pages. */
export async function fetchAllEventPages(
  fetchPage: (page: number, pageSize: number) => Promise<EventsPage>,
  signal?: AbortSignal,
): Promise<EventsPage> {
  const first = await fetchPage(1, EVENTS_PAGE_SIZE_MAX);
  const items = [...first.items];
  for (let page = 2; page <= Math.min(first.last_page, EVENTS_ALL_MAX_PAGES); page++) {
    signal?.throwIfAborted();
    items.push(...(await fetchPage(page, EVENTS_PAGE_SIZE_MAX)).items);
  }
  return { ...first, items, per_page: items.length, current_page: 1, last_page: 1 };
}

/** zm-api's hard cap on `page_size`; anything larger comes back as a 400. */
export const EVENTS_PAGE_SIZE_MAX = 1000;

/** Keep a page size (from the selector or a hand-edited URL) inside the cap. */
export function clampPageSize(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return EVENTS_PAGE_SIZE_MAX;
  return Math.min(Math.floor(n), EVENTS_PAGE_SIZE_MAX);
}

/** Keys that mean "the operator asked for a specific set" (no last-hour default). */
const FILTER_KEYS: (keyof EventsSearchParams)[] = [
  'monitor_id', 'group', 'storage', 'cause', 'archived', 'start', 'end', 'notes', 'tag', 'q', 'terms', 'filter_id',
];

export interface EventsListPageState {
  isAuthenticated: boolean;
  accessToken: string | null;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  refetch: () => void;

  /** The events on this page, exactly as the server filtered them. */
  events: ZmEvent[];
  /** Alias of `events.length`, kept for the pager's "showing N" readout. */
  pageRowCount: number;
  total: number;
  monitors: Monitor[];
  monitorLookup: Record<number, string>;
  groups: Group[];
  storageLookup: Record<number, string>;
  storageName: (storageId: number) => string;
  tags: Tag[];
  /**
   * Distinct causes seen on this page, for the Cause box's datalist. The
   * API has no "distinct causes" endpoint and the box is a substring match,
   * so this is a suggestion list, not the set of legal values.
   */
  causes: string[];
  /**
   * Σ duration / Σ disk for the footer. `scope` says what was summed: the
   * whole result (`/events?totals=true`, as legacy's `footerData` does) or,
   * on the `/filters/preview` path that has no totals, the visible page.
   */
  totals: { duration: number; disk: number; scope: 'all' | 'page' };

  searchQuery: string;
  setSearchQuery: (v: string) => void;
  /**
   * Event types picked in the Notes box (legacy's fixed multi-select);
   * empty means "any note".
   */
  notesFilter: string[];
  setNotesFilter: (values: string[]) => void;
  /** Selected monitor ids; empty means every monitor (legacy's multi-select). */
  monitorFilter: number[];
  setMonitorFilter: (ids: number[]) => void;
  /** Selected group ids; empty means every group (legacy's multi-select). */
  groupFilter: number[];
  setGroupFilter: (ids: number[]) => void;
  /** Substring match on Cause, sent as the API's `cause` param. */
  causeFilter: string;
  setCauseFilter: (v: string) => void;
  /**
   * Tags box picks — ids, `none` (No Tag) or `any` (Any Tag); empty means
   * no tag condition. The setter keeps a sentinel on its own (`pickTags`).
   */
  tagFilter: TagPick[];
  setTagFilter: (picks: TagPick[]) => void;
  archivedFilter: ArchivedFilter;
  setArchivedFilter: (v: ArchivedFilter) => void;
  /** Full ISO lower bound, or '' for no date filter. */
  dateFilter: string;
  /** `dateFilter` as a `datetime-local` input value (local wall clock). */
  dateInputValue: string;
  /** Takes the raw `<input type="datetime-local">` (or `date`) value. */
  setDateInput: (v: string) => void;
  /** Upper bound (`datetime-local` value) — legacy "Start Date/Time <=". */
  endInputValue: string;
  setEndInput: (v: string) => void;
  showDefaultHourHint: boolean;
  clearDefaultDateFilter: () => void;
  /** Drop every filter (legacy "reset filters" icon). */
  resetFilters: () => void;

  /** Server-side sort (one of the backend's eight `EventSortField`s). */
  sortField: EventSortField;
  sortDir: SortDirection;
  /** Header click: same field flips direction, new field sorts ascending. */
  toggleSort: (field: EventSortField) => void;
  setSortDir: (dir: SortDirection) => void;

  page: number;
  pageSize: number;
  /** Selector options: the standard list plus whatever the config says. `EVENTS_ALL_PAGE_SIZE` is "All". */
  pageSizeOptions: number[];
  setPageSize: (n: number) => void;
  totalPages: number;
  setPage: (n: number) => void;
  prevPage: () => void;
  nextPage: () => void;

  /** `ZM_WEB_LIST_THUMBS` / `ZM_WEB_LIST_THUMB_WIDTH`. */
  showThumbs: boolean;
  thumbWidth: number;

  selectedIds: Set<number>;
  toggleSelected: (id: number) => void;
  setSelected: (ids: number[], selected: boolean) => void;
  clearSelection: () => void;

  /** The active filters as ZoneMinder terms (for the "Filter" button). */
  filterTerms: FilterTerm[];
  /** Search params for `/filters`: the saved filter on show, or a new one seeded with the terms. */
  filterLinkSearch: { terms?: string; id?: number };
  /**
   * Search params every link to an event carries, so Prev / Next on the
   * detail page walk this list in this order (legacy `filterQuery` +
   * `sortQuery`).
   */
  detailSearch: EventNavSearch;
  /** Open an event with this list's context (a row's double-click). */
  openEvent: (id: number) => void;
  /** Download the visible page; `cells` writes times and sizes as the skin's table shows them. */
  exportTable: (format: ExportFormat, cells?: EventsExportCells) => void;

  /**
   * Set when the list was opened with a term list or a saved filter (the
   * filter editor's List Matches, legacy `?view=events&filter…`). The strip
   * does not apply then; the page shows these terms instead.
   */
  termsMode: EventsTermsMode | null;
  /** False while the pager is switched off and the list shows every row (bootstrap-table's switch). */
  paginated: boolean;
  togglePagination: () => void;
  /** "All" stopped at `EVENTS_ALL_MAX_PAGES` with events left over. */
  allTruncated: boolean;
  /** Leave the term list and go back to the strip. */
  clearTerms: () => void;
  /**
   * Search params for `/timeline`: this list's filters with the seeded last
   * hour resolved, minus paging (legacy's Timeline button carries
   * `filterQuery`).
   */
  timelineSearch: Partial<EventsSearchParams>;
}

export interface EventsTermsMode {
  /**
   * The filter strip holds exactly these terms and the list runs on it. The
   * first edit replaces them with the strip's own values.
   */
  inStrip: boolean;
  terms: FilterTerm[];
  /** The saved filter the terms came from, if any. */
  filterId?: number;
  filterName?: string;
  /** Why the terms could not be listed here (empty when they could). */
  reasons: string[];
  /** Still fetching the saved filter. */
  loading: boolean;
}

/**
 * Build the preview AST for a group-wide page (the events endpoint takes one
 * monitor id). `/filters/preview` evaluates the same substring filters the
 * events endpoint does, so the group path narrows server-side too. It has no
 * tag field, hence `eventIds`: the caller resolves the tag to its events and
 * passes them as an `id in (…)` rule.
 */
export function groupEventsAst(opts: {
  /** Omitted (or empty) means every monitor the user can see. */
  monitorIds?: number[];
  archived?: boolean;
  startTime?: string;
  /** Upper bound on the *start* time — legacy's `StartDateTime <=` term. */
  startBefore?: string;
  name?: string;
  /**
   * The search box. `/filters/preview` has no free-text field, so it becomes
   * an any-of over the text columns (and the id, for a number) — close to
   * what `/events?q=` matches, short of its time, score and size columns.
   */
  q?: string;
  cause?: string;
  /** One substring, or several ORed together (legacy's Notes multi-select). */
  notes?: string | string[];
  eventIds?: number[];
  storageId?: number;
  /** Further rules ANDed in (the resolved tag condition). */
  extra?: FilterAstExpr[];
  sort: EventSortField;
  dir: SortDirection;
}): { where: FilterAstExpr; sort: { field: EventSortField; dir: SortDirection } } {
  const rules: FilterAstExpr[] = [];
  if (opts.monitorIds && opts.monitorIds.length > 0) {
    rules.push({ field: 'monitor_id', op: 'in', value: opts.monitorIds });
  }
  if (opts.archived !== undefined) rules.push({ field: 'archived', op: 'eq', value: opts.archived ? 1 : 0 });
  if (opts.startTime) rules.push({ field: 'start_time', op: 'gte', value: opts.startTime });
  if (opts.startBefore) rules.push({ field: 'start_time', op: 'lte', value: opts.startBefore });
  if (opts.name) rules.push({ field: 'name', op: 'like', value: `%${opts.name}%` });
  if (opts.q) rules.push(searchRule(opts.q));
  if (opts.cause) rules.push({ field: 'cause', op: 'like', value: `%${opts.cause}%` });
  const notes = typeof opts.notes === 'string' ? [opts.notes] : opts.notes ?? [];
  if (notes.length === 1) rules.push({ field: 'notes', op: 'like', value: `%${notes[0]}%` });
  else if (notes.length > 1) {
    // Legacy ORs one `Notes LIKE %type%` per picked event type.
    rules.push({
      match: 'any',
      rules: notes.map((n) => ({ field: 'notes' as const, op: 'like' as const, value: `%${n}%` })),
    });
  }
  if (opts.eventIds) rules.push({ field: 'id', op: 'in', value: opts.eventIds });
  if (opts.storageId != null) rules.push({ field: 'storage_id', op: 'eq', value: opts.storageId });
  if (opts.extra) rules.push(...opts.extra);
  return { where: { match: 'all', rules }, sort: { field: opts.sort, dir: opts.dir } };
}

/** The search box as a preview rule: any text column contains it, or the id is it. */
export function searchRule(q: string): FilterAstExpr {
  const like = `%${q}%`;
  const rules: FilterAstExpr[] = [
    { field: 'name', op: 'like', value: like },
    { field: 'cause', op: 'like', value: like },
    { field: 'notes', op: 'like', value: like },
    { field: 'monitor_name', op: 'like', value: like },
  ];
  if (/^\d+$/.test(q)) rules.unshift({ field: 'id', op: 'eq', value: Number(q) });
  return { match: 'any', rules };
}

/**
 * Data, filters, pagination and selection for the Events list. Skin-agnostic:
 * the modern card list and the classic table both render from this hook.
 * Every filter, the sort and the page live in the URL (`/events?…`) so
 * back/forward and shared links work; page size, default sort and
 * thumbnails follow the `ZM_WEB_*` config rows the legacy UI honours.
 */
export function useEventsListPage(): EventsListPageState {
  const { isAuthenticated, accessToken } = useAuthStore();
  // A term list's dates are wall clocks in ZM_TIMEZONE (else the viewer's).
  const { timeZone: filterTimeZone, settled: zoneSettled } = useServerTimeZoneStatus();
  const urlSearch = useSearch({ from: '/events/' }) as EventsSearchParams;
  const navigate = useNavigate({ from: '/events/' });

  // The strip's remembered terms (legacy's zmFilter_* cookies). They fill a
  // bare /events only: a URL that names any term asks for exactly that set
  // (a deep link, a saved filter), as legacy skips its cookies when the
  // request carries a filter (events.php:56). Read once, on arrival.
  const saveStrip = useEventsStripStore((s) => s.save);
  const clearStrip = useEventsStripStore((s) => s.clear);
  const [restored, setRestored] = useState<EventsStripTerms | null>(() => {
    if (FILTER_KEYS.some((k) => urlSearch[k] !== undefined)) return null;
    const stored = useEventsStripStore.getState().terms;
    return Object.keys(stored).length > 0 ? stored : null;
  });
  // Until the restored terms reach the URL, the first render already lists
  // with them, so the load sends one request and not a bare one first.
  const askedSearch = useMemo(
    () => (restored ? { ...restored, ...urlSearch } : urlSearch),
    [restored, urlSearch],
  );

  // List Matches (`terms`) or a saved filter (`filter_id`, legacy's
  // `?view=events&filter_id=`). Terms the strip can hold are shown in it and
  // listed through it; the rest replace it (see `termsMode`).
  const urlTerms = useMemo(() => parseTermsParam(askedSearch.terms), [askedSearch.terms]);
  const filterId = askedSearch.filter_id;
  const { data: savedFilter, isLoading: savedFilterLoading } = useQuery({
    queryKey: ['filters', filterId],
    queryFn: () => getFilter(filterId as number),
    enabled: isAuthenticated && filterId !== undefined,
  });
  const { termsMode, strip } = useMemo((): { termsMode: EventsTermsMode | null; strip: EventsStripValues | null } => {
    const of = (terms: FilterTerm[], filter?: Pick<EventsTermsMode, 'filterId' | 'filterName'>) => {
      // No conditions is not a strip state: the banner says "every event".
      const fit = terms.length > 0 ? stripFromTerms(terms, filterTimeZone) : null;
      return {
        termsMode: { ...filter, terms, reasons: fit ? [] : previewReasons(terms), loading: false, inStrip: fit !== null },
        strip: fit,
      };
    };
    if (urlTerms) return of(urlTerms);
    if (filterId === undefined) return { termsMode: null, strip: null };
    const base = { terms: [], filterId, inStrip: false };
    if (!savedFilter) return { termsMode: { ...base, reasons: [], loading: savedFilterLoading }, strip: null };
    const parsed = parseFilterQuery(savedFilter.query_json);
    return parsed.ok
      ? of(parsed.query.terms, { filterId, filterName: savedFilter.name })
      : { termsMode: { ...base, filterName: savedFilter.name, reasons: [parsed.reason], loading: false }, strip: null };
  }, [urlTerms, filterId, savedFilter, savedFilterLoading, filterTimeZone]);
  /** The terms the list has to run as they are, because the strip cannot hold them. */
  const rawTerms = termsMode && !termsMode.inStrip ? termsMode : null;
  const search = useMemo((): EventsSearchParams => {
    if (!strip) return askedSearch;
    const out: EventsSearchParams = { ...askedSearch, ...strip };
    delete out.terms;
    delete out.filter_id;
    return out;
  }, [askedSearch, strip]);
  const urlHasTerms = FILTER_KEYS.some((k) => urlSearch[k] !== undefined);
  // The URL caught up; from here on it alone says what is listed.
  if (restored && urlHasTerms) setRestored(null);
  useEffect(() => {
    if (!restored || urlHasTerms) return;
    navigate({
      search: (prev: EventsSearchParams) => ({ ...restored, ...prev }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, urlHasTerms]);

  const configPageSize = useZmConfig('ZM_WEB_EVENTS_PER_PAGE', 25);
  const configSortField = useZmConfig('ZM_WEB_EVENT_SORT_FIELD', 'StartDateTime');
  const configSortOrder = useZmConfig('ZM_WEB_EVENT_SORT_ORDER', 'asc');
  const showThumbs = useZmConfig('ZM_WEB_LIST_THUMBS', true);
  const configThumbWidth = useZmConfig('ZM_WEB_LIST_THUMB_WIDTH', 48);
  const thumbWidth = configThumbWidth > 0 ? configThumbWidth : 48;

  const setSearch = (patch: Partial<EventsSearchParams>) => {
    navigate({
      search: (prev: EventsSearchParams) => {
        // Editing a strip that shows a filter's terms makes them the strip's own.
        const edited = strip && !('terms' in patch) && FILTER_KEYS.some((k) => k in patch);
        const next: Partial<EventsSearchParams> = edited
          ? { ...prev, ...strip, terms: undefined, filter_id: undefined, ...patch }
          : { ...prev, ...patch };
        (Object.keys(next) as (keyof EventsSearchParams)[]).forEach((k) => {
          if (next[k] === undefined || next[k] === '' || next[k] === null) delete next[k];
        });
        return next as EventsSearchParams;
      },
      replace: true,
    });
  };

  // Free-text boxes keep a local draft and commit to the URL shortly after
  // the operator stops typing, so every keystroke does not rewrite history.
  const [searchDraft, setSearchDraft] = useMirroredState(search.q ?? '');
  const [causeDraft, setCauseDraft] = useMirroredState(search.cause ?? '');
  useEffect(() => {
    const id = setTimeout(() => {
      if ((search.q ?? '') !== searchDraft) setSearch({ q: searchDraft || undefined, page: undefined });
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft]);
  useEffect(() => {
    const id = setTimeout(() => {
      if ((search.cause ?? '') !== causeDraft) setSearch({ cause: causeDraft || undefined, page: undefined });
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [causeDraft]);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const toggleSelected = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const setSelected = (ids: number[], selected: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (selected ? next.add(id) : next.delete(id)));
      return next;
    });
  };

  const rawMonitorId = search.monitor_id;
  const monitorFilter = useMemo(() => monitorIdsFromSearch({ monitor_id: rawMonitorId }), [rawMonitorId]);
  const notesFilter = useMemo(() => notesFromSearch({ notes: search.notes }), [search.notes]);
  const rawGroup = search.group;
  const groupFilter = useMemo(() => groupIdsFromSearch({ group: rawGroup }), [rawGroup]);
  // Set by the Storage list's Events link; there is no picker for it.
  const storageFilter = search.storage;
  const causeFilter = search.cause ?? '';
  const rawTag = search.tag;
  const tagFilter = useMemo(() => tagsFromSearch({ tag: rawTag }), [rawTag]);
  const archivedFilter: ArchivedFilter =
    search.archived === true ? 'archived' : search.archived === false ? 'unarchived' : 'all';

  // Default to "last hour" on a plain landing — matches legacy ZM behaviour.
  // A URL that already names a filter on arrival asks for that set, not
  // "that set within the last hour", so it starts unbounded. Filters added
  // afterwards narrow within the hour, as legacy's prefilled term does; the
  // Clear link (or a reset) dismisses the default for this visit.
  // Restored terms are not a deep link: legacy keeps its last-hour default
  // under remembered terms unless a start time was remembered too.
  const [deepLinked] = useState(() => FILTER_KEYS.some((k) => urlSearch[k] !== undefined));
  const [defaultCleared, setDefaultCleared] = useState(false);
  const [defaultLowerBound] = useState(() => defaultStartTimeLowerBound());
  const termsActive = urlTerms !== null || filterId !== undefined;
  // A start time (typed, or remembered) replaces the seeded hour.
  const defaultDateActive = !deepLinked && !defaultCleared && !termsActive && !search.start;
  const dateFilter = search.start
    ? dateInputToStartTime(search.start)
    : defaultDateActive ? defaultLowerBound : '';
  const endFilter = search.end ? dateInputToStartTime(search.end) : '';

  const page = search.page ?? 1;
  const pageSize = search.page_size === EVENTS_ALL_PAGE_SIZE ? EVENTS_ALL_PAGE_SIZE : clampPageSize(search.page_size ?? (configPageSize > 0 ? configPageSize : 25));
  const sortField = search.sort ?? legacySortFieldToApi(configSortField);
  const sortDir = search.dir ?? (configSortOrder.toLowerCase() === 'desc' ? 'desc' : 'asc');

  // Every monitor, for the Monitor box and the name lookup.
  const { data: monitorsData } = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
  });

  const termsHaveGroup = rawTerms?.terms.some((term) => term.attr === 'Group') ?? false;

  // Groups (legacy "Group" filter) — resolved to monitor ids client-side.
  const { data: groupsData } = useQuery({
    queryKey: ['groups'],
    queryFn: () => listGroups({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
  const needGroupMonitors = rawTerms ? termsHaveGroup : groupFilter.length > 0;
  const { data: groupMonitorsData } = useQuery({
    queryKey: ['groups-monitors'],
    queryFn: () => listGroupMonitors({ page: 1, page_size: 1000 }),
    enabled: isAuthenticated && needGroupMonitors,
    staleTime: 60_000,
  });
  const groups = useMemo(() => groupsData?.items ?? [], [groupsData]);
  const groupMonitors: GroupMonitor[] = useMemo(() => groupMonitorsData?.items ?? [], [groupMonitorsData]);
  const groupMonitorIds = useMemo(() => {
    if (groupFilter.length === 0) return null;
    return Array.from(new Set(
      groupMonitors.filter((gm) => groupFilter.includes(gm.group_id)).map((gm) => gm.monitor_id),
    ));
  }, [groupFilter, groupMonitors]);

  // Storage names for the Storage column; id 0 is ZoneMinder's implicit default store.
  const { data: storageData } = useQuery({
    queryKey: ['storage'],
    queryFn: () => getStorageList({ page: 1, page_size: 100 }),
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  });
  const storageLookup = useMemo(() => {
    const out: Record<number, string> = {};
    (storageData?.items ?? []).forEach((s) => { out[s.id] = s.name; });
    return out;
  }, [storageData]);
  const storageName = (id: number) => storageLookup[id] ?? (id === 0 ? i18next.t('Default') : String(id));

  // Fetch tags for filter dropdown
  const { data: tagsData } = useQuery({
    queryKey: ['tags'],
    queryFn: () => listTags({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
  });
  const tags = tagsData?.items ?? [];

  // Every filter is a backend parameter now (zm-api#20), so every one of
  // them is in the query key.
  //
  // The monitor scope is the Monitor box when anything is picked there,
  // else the Group's monitors; `null` is every monitor. One monitor goes
  // through `/events`; several have no list parameter, so they run through
  // `/filters/preview` with `monitor_id in […]` — same paging, sort and
  // ACLs, server-side. Preview has no tag field, so on that path the tag
  // picks are resolved to event ids first (`resolveTagRule`).
  //
  // A term list (List Matches, a saved filter) always runs through preview,
  // with its Group and Tags terms rewritten the same way (`termsPreview`).
  const searchQuery = (search.q ?? '').trim();
  const causeQuery = causeFilter.trim();

  const monitorScope = monitorFilter.length > 0 ? monitorFilter : groupMonitorIds;
  // A group keeps its preview path even with one monitor, as before.
  const monitorNeedsPreview = monitorScope !== null
    && (monitorScope.length !== 1 || monitorFilter.length === 0);
  // `/events` takes one `notes` substring; several event types have to be
  // ORed, which only `/filters/preview` can do (legacy's Notes multi-select).
  // Legacy's second date box is `StartDateTime <=`; `/events` only bounds the
  // *end* time (which drops events still recording), so a start bound goes
  // through preview, which can say `start_time <=`.
  const usePreviewPath = monitorNeedsPreview || notesFilter.length > 1 || endFilter !== '';
  const groupReady = !needGroupMonitors || groupMonitorsData !== undefined;
  const termsReady = !rawTerms || (!rawTerms.loading && rawTerms.reasons.length === 0);
  const termsKey = rawTerms ? `${filterTimeZone ?? ''}|${JSON.stringify(rawTerms.terms)}` : '';

  const { data: eventsData, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: [
      'events', page, pageSize, monitorScope, archivedFilter,
      dateFilter, endFilter, sortField, sortDir,
      searchQuery, causeQuery, notesFilter, tagFilter,
      storageFilter ?? null, termsKey,
    ],
    queryFn: async (ctx): Promise<EventsPage> => {
      const empty: EventsPage = { items: [], total: 0, current_page: 1, per_page: pageSize, last_page: 1 };
      const paged = (fetchPage: (page: number, pageSize: number) => Promise<EventsPage>) => (
        pageSize === EVENTS_ALL_PAGE_SIZE ? fetchAllEventPages(fetchPage, ctx.signal) : fetchPage(page, pageSize));
      if (rawTerms) {
        const res = await termsToPreviewQuery(rawTerms.terms, {
          groupMonitors, sort: sortField, dir: sortDir, timeZone: filterTimeZone,
        });
        // `rawTerms.reasons` already caught what cannot be previewed.
        if (!res.ok) return empty;
        return paged((p, size) => previewFilter(res.ast, { page: p, page_size: size }));
      }
      const archived = archivedFilter === 'all' ? undefined : archivedFilter === 'archived';
      if (usePreviewPath) {
        if (monitorScope !== null && monitorScope.length === 0) return empty;
        const tagRule = await resolveTagRule(tagFilter);
        // `id in ()` matches nothing; `id not in ()` excludes nothing.
        const noIds = tagRule !== null && 'op' in tagRule
          && Array.isArray(tagRule.value) && tagRule.value.length === 0;
        if (noIds && 'op' in tagRule && tagRule.op === 'in') return empty;
        const ast = groupEventsAst({
          monitorIds: monitorScope ?? undefined, archived,
          startTime: dateFilter || undefined, startBefore: endFilter || undefined,
          q: searchQuery || undefined,
          cause: causeQuery || undefined,
          notes: notesFilter,
          extra: tagRule && !noIds ? [tagRule] : undefined,
          storageId: storageFilter,
          sort: sortField, dir: sortDir,
        });
        return paged((p, size) => previewFilter(ast, { page: p, page_size: size }));
      }
      return paged((p, size) => getEvents({
        page: p,
        page_size: size,
        monitor_id: monitorScope?.[0],
        archived,
        storage_id: storageFilter,
        start_time: dateFilter || undefined,
        // Legacy's table search box: free text over every column (zm-api `q`).
        q: searchQuery || undefined,
        cause: causeQuery || undefined,
        notes: notesFilter[0],
        tag_id: tagPicksToApi(tagFilter),
        sort: sortField,
        direction: sortDir,
        // Footer sums over the whole result, as legacy's `footerData` does.
        totals: true,
      }));
    },
    // A term list's dates resolve in the zone, so it waits for it rather
    // than asking once in the viewer's zone and again in the server's.
    enabled: isAuthenticated && groupReady && termsReady && (!termsMode || zoneSettled),
    // No polling: legacy reloads the table on demand and when the page is
    // shown again (`pageshow`, events.js:540) — Refresh, and a fresh fetch
    // whenever the list mounts (coming back from an event, say). A poll
    // would move rows under a pending selection.
    refetchOnMount: 'always',
  });

  const events = useMemo(() => eventsData?.items || [], [eventsData]);
  const totalPages = eventsData?.last_page || 1;
  const monitors = useMemo(() => monitorsData ?? [], [monitorsData]);

  // Tell the event detail page which set Prev/Next should walk: the one
  // monitor this list is filtered to, or every monitor otherwise. (The
  // bulk bar's View button narrows this to the checked ids.)
  const setNavScope = useEventPlaybackStore((s) => s.setNavScope);
  const navMonitorId = monitorFilter.length === 1 ? monitorFilter[0] : null;
  useEffect(() => {
    setNavScope({ monitorId: navMonitorId });
  }, [navMonitorId, setNavScope]);

  // Create monitor lookup
  const monitorLookup = useMemo(() => {
    const lookup: Record<number, string> = {};
    monitors.forEach((m) => {
      lookup[m.id] = m.name;
    });
    return lookup;
  }, [monitors]);

  // Footer totals: the whole result when `/events` summed it (`totals=true`),
  // else — on the preview path, which has no totals — the visible page.
  const totals = useMemo(() => {
    const allLength = eventsData?.total_length_seconds;
    const allDisk = eventsData?.total_disk_space;
    if (allLength != null || allDisk != null) {
      return { duration: allLength ?? 0, disk: allDisk ?? 0, scope: 'all' as const };
    }
    return { duration: sumEventDurations(events), disk: sumEventDiskSpace(events), scope: 'page' as const };
  }, [eventsData, events]);

  // Suggestions for the Cause box: the distinct causes on this page. There
  // is no distinct-values endpoint, and a second query would only widen the
  // list by whatever the next page happens to hold, so the datalist stays a
  // hint over a free-text substring filter rather than a closed set.
  const causes = useMemo(
    () => Array.from(new Set(events.map((e) => e.cause).filter((c): c is string => !!c))).sort(),
    [events],
  );

  const showDefaultHourHint = defaultDateActive;

  const clearDefaultDateFilter = () => {
    setDefaultCleared(true);
    setSearch({ page: undefined });
  };

  // A strip edit is remembered with the rest of the strip as it now stands,
  // as legacy's persistFilterCookies writes every term's cookie on a change
  // (events.js:687). Loading a page writes nothing.
  const setStripSearch = (patch: Partial<EventsSearchParams>) => {
    setSearch(patch);
    saveStrip(pickStripTerms({ ...search, ...patch }));
  };
  // Every filter change resets to page 1, as the old inline handlers did.
  const setMonitorFilter = (ids: number[]) =>
    setStripSearch({ monitor_id: monitorIdsToSearch(ids), page: undefined });
  const setNotesFilter = (values: string[]) =>
    setStripSearch({ notes: notesToSearch(values), page: undefined });
  const setGroupFilter = (ids: number[]) =>
    setStripSearch({ group: groupIdsToSearch(ids), page: undefined });
  const setTagFilter = (picks: TagPick[]) =>
    setStripSearch({ tag: tagsToSearch(pickTags(tagFilter, picks)), page: undefined });
  const setArchivedFilter = (v: ArchivedFilter) =>
    setStripSearch({ archived: v === 'all' ? undefined : v === 'archived', page: undefined });
  const setDateInput = (v: string) => {
    // An explicit clear of the seeded hour is a clear, not "back to default".
    if (!v) setDefaultCleared(true);
    setStripSearch({ start: v || undefined, page: undefined });
  };
  const setEndInput = (v: string) => setStripSearch({ end: v || undefined, page: undefined });
  const resetFilters = () => {
    setDefaultCleared(true);
    clearStrip();
    setSearch({
      monitor_id: undefined, group: undefined, storage: undefined, cause: undefined, archived: undefined,
      start: undefined, end: undefined, notes: undefined, tag: undefined, q: undefined, page: undefined,
      terms: undefined, filter_id: undefined,
    });
  };
  const clearTerms = () => {
    // Back to the strip, unbounded: the operator came here for a filter's
    // matches, not for the last hour.
    setDefaultCleared(true);
    setSearch({ terms: undefined, filter_id: undefined, page: undefined });
  };
  const setPageSize = (n: number) => {
    if (!Number.isFinite(n) || n < 0) return;
    setSearch({ page_size: n === EVENTS_ALL_PAGE_SIZE ? n : clampPageSize(n), page: undefined });
  };
  // bootstrap-table's pagination switch: off shows every row, on goes back
  // to the page size it was switched off from.
  const [pagedSize, setPagedSize] = useState<number | null>(null);
  const paginated = pagedSize === null;
  const togglePagination = () => {
    setPagedSize(paginated ? pageSize : null);
    setPageSize(pagedSize ?? EVENTS_ALL_PAGE_SIZE);
  };
  const toggleSort = (field: EventSortField) => {
    setSearch(
      field === sortField
        ? { sort: field, dir: sortDir === 'asc' ? 'desc' : 'asc', page: undefined }
        : { sort: field, dir: 'asc', page: undefined },
    );
  };
  const setSortDir = (dir: SortDirection) => setSearch({ sort: sortField, dir, page: undefined });
  const setPage = (n: number) => {
    const clamped = Math.min(Math.max(1, n), Math.max(1, totalPages));
    setSearch({ page: clamped === 1 ? undefined : clamped });
  };

  const pageSizeOptions = useMemo(
    () => Array.from(new Set([...EVENTS_PAGE_SIZE_OPTIONS, pageSize]))
      .sort((a, b) => (a || Infinity) - (b || Infinity)),
    [pageSize],
  );

  // The effective filter set (including the seeded last hour) as ZM terms;
  // in terms mode, the terms on show.
  const filterTerms = useMemo(
    () => termsMode?.terms ?? termsFromEventsSearch({
      ...search,
      start: dateFilter ? startTimeToDateInput(dateFilter) : undefined,
    }, filterTimeZone),
    [termsMode, search, dateFilter, filterTimeZone],
  );
  // The Filter button: a saved filter reopens itself, anything else seeds a
  // new filter with these terms.
  const filterLinkSearch = useMemo(
    () => (termsMode?.filterId !== undefined ? { id: termsMode.filterId } : { terms: JSON.stringify(filterTerms) }),
    [termsMode, filterTerms],
  );

  // What every link to an event carries, so Prev / Next over there walk this
  // list in this order (legacy's `filterQuery` + `sortQuery`). The values are
  // the *resolved* ones — the seeded last hour, the config-driven sort and
  // page size included — so the detail page can re-fetch this exact page.
  // Several monitors (or a group) can only be listed through
  // `/filters/preview`, which the detail page cannot page, so the monitor
  // filter only travels when it is a single id. A term list the strip cannot
  // hold does not travel at all, so there Prev / Next fall back to time order.
  const detailSearch = useMemo<EventNavSearch>(() => {
    if (rawTerms) return {};
    const out: EventNavSearch = {
      monitor_id: monitorFilter.length === 1 ? monitorFilter[0] : undefined,
      cause: causeFilter || undefined,
      archived: archivedFilter === 'all' ? undefined : archivedFilter === 'archived',
      start: dateFilter || undefined,
      end: endFilter || undefined,
      notes: notesToSearch(notesFilter),
      tag: tagsToSearch(tagFilter),
      q: search.q || undefined,
      page,
      page_size: pageSize || EVENTS_PAGE_SIZE_MAX,
      sort: sortField,
      dir: sortDir,
    };
    for (const k of Object.keys(out) as (keyof EventNavSearch)[]) {
      if (out[k] === undefined) delete out[k];
    }
    return out;
  }, [
    rawTerms, monitorFilter, causeFilter, archivedFilter, dateFilter, endFilter,
    notesFilter, tagFilter, search.q, page, pageSize, sortField, sortDir,
  ]);

  // Legacy's Timeline button carries `filterQuery`: the same filters, with
  // the seeded hour made explicit. Paging means nothing on a timeline.
  const timelineSearch = useMemo(() => {
    const out: Partial<EventsSearchParams> = { ...search };
    delete out.page;
    delete out.page_size;
    if (!out.start && dateFilter) out.start = startTimeToDateInput(dateFilter);
    return out;
  }, [search, dateFilter]);

  const openEvent = (id: number) => {
    navigate({ to: '/events/$eventId', params: { eventId: String(id) }, search: detailSearch });
  };

  const hidden = useEventsColumnsStore((s) => s.hidden);
  const exportTable = (format: ExportFormat, cells?: EventsExportCells) => {
    const columns: EventsColumnKey[] = EVENTS_COLUMNS.map((c) => c.key).filter((k) => !hidden.includes(k));
    const table = eventsExportTable(events, columns, {
      monitorName: (id) => monitorLookup[id] ?? String(id),
      storageName,
      ...cells,
    });
    downloadRows(table.rows, table.columns, format, `zm-events-${exportStamp()}`, 'Events');
  };

  return {
    isAuthenticated,
    accessToken,
    // Waiting for the zone reads as loading, not as an empty list.
    isLoading: isLoading || (termsMode !== null && !zoneSettled),
    isFetching,
    error: (error as Error | null) ?? null,
    refetch: () => { refetch(); },

    events,
    pageRowCount: events.length,
    total: eventsData?.total || 0,
    monitors,
    monitorLookup,
    groups,
    storageLookup,
    storageName,
    tags,
    causes,
    totals,

    searchQuery: searchDraft,
    setSearchQuery: setSearchDraft,
    notesFilter,
    setNotesFilter,
    monitorFilter,
    setMonitorFilter,
    groupFilter,
    setGroupFilter,
    causeFilter: causeDraft,
    setCauseFilter: setCauseDraft,
    tagFilter,
    setTagFilter,
    archivedFilter,
    setArchivedFilter,
    dateFilter,
    dateInputValue: startTimeToDateInput(dateFilter),
    setDateInput,
    endInputValue: search.end ?? '',
    setEndInput,
    showDefaultHourHint,
    clearDefaultDateFilter,
    resetFilters,

    sortField,
    sortDir,
    toggleSort,
    setSortDir,

    page,
    pageSize,
    pageSizeOptions,
    setPageSize,
    totalPages,
    setPage,
    prevPage: () => setPage(page - 1),
    nextPage: () => setPage(page + 1),

    showThumbs,
    thumbWidth,

    selectedIds,
    toggleSelected,
    setSelected,
    clearSelection: () => setSelectedIds(new Set()),

    filterTerms,
    filterLinkSearch,
    detailSearch,
    openEvent,
    exportTable,

    paginated,
    togglePagination,
    allTruncated: pageSize === EVENTS_ALL_PAGE_SIZE && events.length < (eventsData?.total ?? 0),
    termsMode,
    clearTerms,
    timelineSearch,
  };
}