import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import { useToast } from '@/components/common/toastStore';
import { listReports, createReport, deleteReport, type Report } from '@/api/reports';
import { listFilters } from '@/api/filters';
import { downloadRows, exportStamp, type ExportFormat } from '@/lib/tableExport';
import { toLocalDatetime, toApiDateTime} from './datetime';

export interface ReportsListPageState {
  isAuthenticated: boolean;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => void;
  reports: Report[];
  filters: Array<{ id: number; name: string }>;
  filterLookup: Map<number, string>;
  showCreate: boolean;
  toggleCreate: () => void;
  /** Called by the create form once the backend accepts the new report. */
  onCreated: () => void;
  remove: (id: number) => void;
  /** Marked rows (legacy's checkbox column), for Delete on the toolbar. */
  selectedIds: Set<number>;
  toggleSelected: (id: number) => void;
  toggleAll: () => void;
  /** Delete every marked report, then clear the marks. */
  removeSelected: () => void;
  isDeleting: boolean;
  /** The table's search box (legacy bootstrap-table `data-search`): Id or Name. */
  search: string;
  setSearch: (v: string) => void;
  /** Reports the search leaves, in list order. */
  filteredReports: Report[];
  /** The page of `filteredReports` on screen, for a paged table. */
  pageRows: Report[];
  page: number;
  setPage: (p: number) => void;
  pageSize: number;
  setPageSize: (n: number) => void;
  totalPages: number;
  /** bootstrap-table's pagination switch: off puts every row on one page. */
  paginated: boolean;
  togglePagination: () => void;
  /** Write the rows on screen, with the columns given, to a file. */
  exportTable: (format: ExportFormat, columns: readonly ReportColumn[], cells: ReportCells) => void;
}

export type ReportColumn = 'id' | 'name' | 'filter' | 'range' | 'start' | 'end' | 'interval';
/** What each column of a skin's table shows, which is what legacy's export writes. */
export type ReportCells = Partial<Record<ReportColumn, (r: Report) => string | number>>;

/** Export headers: English, so a file reads the same whatever the UI language. */
const EXPORT_LABEL: Record<ReportColumn, string> = {
  id: 'Id', name: 'Name', filter: 'Filter', range: 'Range', start: 'Starting', end: 'Ending', interval: 'Interval',
};

/** Legacy `reports.php` `data-page-list`; {@link REPORTS_ALL_PAGE_SIZE} is "All". */
export const REPORTS_ALL_PAGE_SIZE = 1_000_000;
export const REPORTS_PAGE_SIZES = [10, 25, 50, 100, 200, REPORTS_ALL_PAGE_SIZE] as const;

/**
 * Saved-report table + create toggle for the Reports list page. `paginated`
 * is where the pagination switch starts.
 */
export function useReportsListPage({ paginated: startPaginated = true } = {}): ReportsListPageState {
  const { isAuthenticated } = useAuthStore();
  const qc = useQueryClient();
  const toast = useToast();

  const reportsQ = useQuery({
    queryKey: ['reports'],
    queryFn: () => listReports({ page: 1, page_size: 1000 }),
    enabled: isAuthenticated,
  });
  const filtersQ = useQuery({
    queryKey: ['filters'],
    queryFn: () => listFilters({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
  });
  const reports = reportsQ.data?.items ?? [];
  const filters = filtersQ.data?.items ?? [];
  const filterLookup = new Map(filters.map((f) => [f.id, f.name]));

  const [showCreate, setShowCreate] = useState(false);

  const [search, setSearchState] = useState('');
  const [page, setPageState] = useState(1);
  const [pageSize, setPageSizeState] = useState(10);
  const q = search.trim().toLowerCase();
  const filteredReports = q
    ? reports.filter((r) => String(r.id) === q || (r.name ?? '').toLowerCase().includes(q))
    : reports;
  const [paginated, setPaginated] = useState(startPaginated);
  const totalPages = Math.max(1, Math.ceil(filteredReports.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = paginated
    ? filteredReports.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    : filteredReports;

  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  // Marks on rows that are gone (deleted elsewhere, refetched) do not count.
  const selectedIds = new Set(reports.filter((r) => selected.has(r.id)).map((r) => r.id));

  const deleteMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      for (const id of ids) await deleteReport(id);
    },
    onSuccess: (_d, ids) => {
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      qc.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err) => {
      qc.invalidateQueries({ queryKey: ['reports'] });
      toast.apiError(err);
    },
  });

  return {
    isAuthenticated,
    isLoading: reportsQ.isLoading,
    isError: reportsQ.isError,
    error: (reportsQ.error as Error | null) ?? null,
    refetch: () => { reportsQ.refetch(); },
    reports,
    filters,
    filterLookup,
    showCreate,
    toggleCreate: () => setShowCreate((v) => !v),
    onCreated: () => {
      qc.invalidateQueries({ queryKey: ['reports'] });
      setShowCreate(false);
    },
    remove: (id: number) => deleteMutation.mutate([id]),
    selectedIds,
    toggleSelected: (id: number) => setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    }),
    toggleAll: () => setSelected(
      selectedIds.size === reports.length ? new Set() : new Set(reports.map((r) => r.id)),
    ),
    removeSelected: () => {
      if (selectedIds.size > 0) deleteMutation.mutate([...selectedIds]);
    },
    isDeleting: deleteMutation.isPending,
    search,
    setSearch: (v: string) => {
      setSearchState(v);
      setPageState(1);
    },
    filteredReports,
    pageRows,
    page: currentPage,
    setPage: (n: number) => setPageState(Math.max(1, n)),
    pageSize,
    setPageSize: (n: number) => {
      setPageSizeState(n);
      setPageState(1);
    },
    totalPages,
    paginated,
    togglePagination: () => setPaginated((v) => !v),
    exportTable: (format, columns, cells) => downloadRows(
      pageRows.map((r) => Object.fromEntries(columns.map((c) => [c, cells[c]?.(r) ?? '']))),
      columns.map((key) => ({ key, label: EXPORT_LABEL[key] })),
      format,
      `zm-reports-${exportStamp()}`,
      'Reports',
    ),
  };
}

export interface CreateReportFormState {
  name: string;
  setName: (v: string) => void;
  start: string;
  setStart: (v: string) => void;
  end: string;
  setEnd: (v: string) => void;
  filterId: number | '';
  setFilterId: (v: number | '') => void;
  interval: number | '';
  setInterval: (v: number | '') => void;
  submit: (e: FormEvent) => void;
  pending: boolean;
}

/** Draft state + POST for the "New report" form. Defaults to the last 7 days. */
export function useCreateReportForm(onCreated: () => void): CreateReportFormState {
  const toast = useToast();
  const [name, setName] = useState('');
  const [start, setStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return toLocalDatetime(d);
  });
  const [end, setEnd] = useState(() => toLocalDatetime(new Date()));
  const [filterId, setFilterId] = useState<number | ''>('');
  const [interval, setInterval] = useState<number | ''>('');

  const create = useMutation({
    mutationFn: () =>
      createReport({
        name: name.trim() || null,
        start_date_time: toApiDateTime(start),
        end_date_time: toApiDateTime(end),
        filter_id: filterId === '' ? null : filterId,
        interval: interval === '' ? null : interval,
      }),
    onSuccess: onCreated,
    onError: toast.apiError,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return {
    name, setName,
    start, setStart,
    end, setEnd,
    filterId, setFilterId,
    interval, setInterval,
    submit,
    pending: create.isPending,
  };
}
