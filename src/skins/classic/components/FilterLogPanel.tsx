import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Columns3, Maximize2, RefreshCw, RefreshCwOff, Trash2 } from 'lucide-react';
import { clsx } from 'clsx';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { LOG_LEVEL, type LogEntry, type LogSortField } from '@/api/logs';
import { usePerms } from '@/features/auth/usePerms';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { useFilterLog } from '@/features/filters/useFilterLog';
import { LOG_LEVEL_CODES, type LogLevelCode } from '@/features/logs/levels';
import { LogMessage } from '@/features/logs/LogMessage';
import { useLogState } from '@/features/logs/useLogState';
import { LOGS_PAGE_SIZE_OPTIONS, LOGS_SEARCH_DEBOUNCE_MS, useLogTimeFormat } from '@/features/logs/useLogsPage';
import { downloadRows, exportStamp, type ExportFormat } from '@/lib/tableExport';
import { ClassicChosen } from './Chosen';
import { ClassicExportMenu } from './ExportMenu';
import {
  ClassicButton, ClassicFilterField, ClassicPager, ClassicTable, ClassicTd, ClassicTh, ClassicThead, ClassicToolbar,
} from './events/primitives';
import { classicInput } from './events/styles';

/** Legacy row classes (`logpanel.js` post-body, `skin.css:1921-1934`). */
function levelBand(level: number): string {
  if (level <= LOG_LEVEL.FATAL) return 'bg-[#ffcccc] font-bold';
  if (level === LOG_LEVEL.ERROR) return 'bg-[#ffcccc]';
  if (level === LOG_LEVEL.WARNING) return 'bg-[#ffe4b5]';
  if (level >= LOG_LEVEL.DEBUG) return 'bg-white text-[#666666] italic';
  return 'bg-white';
}

const STATE_CLASS = { ok: 'text-[#28a745]', alert: 'text-[#ffc107]', alarm: 'text-[#dc3545]' } as const;

/** Columns in legacy's order (`logpanel.php:243-252`), with the `sort_by` each header sends. */
const COLUMNS = ['datetime', 'component', 'server', 'pid', 'level', 'message', 'file', 'line'] as const;
type Column = (typeof COLUMNS)[number];
const SORT_FIELD: Partial<Record<Column, LogSortField>> = {
  datetime: 'time', component: 'component', pid: 'pid', level: 'code', message: 'message', file: 'file', line: 'line',
};
/** Export headers: English, so a file reads the same whatever the UI language. */
const EXPORT_LABEL: Record<Column, string> = {
  datetime: 'Date/Time', component: 'Component', server: 'Server', pid: 'PID',
  level: 'Level', message: 'Message', file: 'File', line: 'Line',
};

/**
 * Legacy's "Filter log" fieldset under the filter form (filter.php:394-412):
 * the shared log panel (`includes/logpanel.php`) locked to this filter's
 * `zmfilter_<Id>` component, ten rows a page, for System viewers only. Being
 * locked, it has no Component or Monitor filter, no Available count, no Back
 * or Refresh page buttons, and its Component column starts hidden.
 */
export function ClassicFilterLogPanel({ filterId }: { filterId: number }) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const canView = can('system', 'View');
  const canEdit = can('system', 'Edit');
  const s = useFilterLog(filterId, { enabled: canView, autoRefresh: true });
  const logState = useLogState(canView);
  const formatLogTime = useLogTimeFormat();
  const { formatDateTime } = useDateTimeFormat();
  const [confirmClear, setConfirmClear] = useState(false);
  const [hidden, setHidden] = useState<Column[]>(['component']);
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [searchDraft, setSearchDraft] = useState('');
  const tableRef = useRef<HTMLDivElement>(null);
  const [updated, setUpdated] = useState(() => ({ fetching: s.isFetching, at: new Date() }));
  if (updated.fetching !== s.isFetching) {
    setUpdated({ fetching: s.isFetching, at: s.isFetching ? updated.at : new Date() });
  }

  // bootstrap-table searches as you type, after a pause.
  const { view, setView } = s;
  const commitSearch = useRef(setView);
  useEffect(() => { commitSearch.current = setView; });
  useEffect(() => {
    if (searchDraft === view.search) return;
    const id = window.setTimeout(() => commitSearch.current({ search: searchDraft }), LOGS_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [searchDraft, view.search]);

  if (!canView) return null;

  const label: Record<Column, string> = {
    datetime: t('Date/Time'), component: t('Component'), server: t('Server'), pid: t('PID'),
    level: t('Level'), message: t('Message'), file: t('File'), line: t('Line'),
  };
  const available = COLUMNS.filter((c) => c !== 'server' || s.servers.length > 0);
  const columns = available.filter((c) => !hidden.includes(c));
  const cell = (row: LogEntry, c: Column): string | number => {
    switch (c) {
      case 'datetime': return formatLogTime(row.time_key);
      case 'server': return s.servers.find((sv) => sv.id === row.server_id)?.name ?? row.server_id ?? '';
      case 'level': return row.code;
      default: return row[c] ?? '';
    }
  };
  const exportTable = (format: ExportFormat) => downloadRows(
    s.logs.map((row) => Object.fromEntries(columns.map((c) => [c, cell(row, c)]))),
    columns.map((c) => ({ key: c, label: EXPORT_LABEL[c] })),
    format,
    `zm-filter-${filterId}-log-${exportStamp()}`,
    'Logs',
  );

  const first = s.logs.length === 0 ? 0 : (s.page - 1) * view.pageSize + 1;
  const last = s.logs.length === 0 ? 0 : first + s.logs.length - 1;
  const stateLabel = logState === 'alarm' ? t('alarm') : logState === 'alert' ? t('alert') : t('ok');
  const status = s.selected.size > 0 ? t('stopped') : s.isFetching ? t('in process') : null;
  // A panel locked to one component always clears "filtered" rows (`logPanelClearText`).
  const clearLabel = s.selected.size > 0 ? t('Clear Logs') : t('Clear Filtered Logs');

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void tableRef.current?.requestFullscreen?.();
  };
  // `data-click-to-select`: a click on the row ticks it, links aside.
  const onRowClick = (e: MouseEvent, id: number) => {
    if (!(e.target as HTMLElement).closest('a, input, button')) s.toggleSelected(id);
  };

  return (
    <fieldset id="FilterLog" className="mx-4 my-3 min-w-0 border border-[#dee2e6] px-3 pb-3" data-testid="filter-log">
      <legend className="px-1 text-base">{t('Filter log')}</legend>
      <p className="text-center text-sm text-zinc-800" data-visual-mask>
        {t('State')}: <span className={STATE_CLASS[logState]}>{stateLabel}</span>{' - '}
        {t('Total: {{total}} - Displaying: {{first}} to {{last}} - Updated: {{time}}', {
          total: s.total, first, last, time: formatDateTime(updated.at),
        })}
        {status && ` [${status}]`}
      </p>
      <ClassicToolbar
        className="my-2"
        end={(
          <>
            <input
              type="search"
              value={searchDraft}
              placeholder={t('Search')}
              aria-label={t('Search the filter log')}
              onChange={(e) => setSearchDraft(e.target.value)}
              className={clsx(classicInput, 'w-48')}
            />
            <ClassicButton tone="primary" onClick={s.refetch} aria-label={t('Refresh filter log')} title={t('Refresh')}>
              <RefreshCw size={14} className={clsx(s.isFetching && 'animate-spin')} aria-hidden />
            </ClassicButton>
            <ClassicButton
              tone="primary"
              onClick={s.toggleAutoRefresh}
              aria-pressed={s.autoRefresh}
              aria-label={t('Auto refresh')}
              title={s.autoRefresh ? t('Auto refresh every {{count}} second', { count: s.refreshSeconds }) : t('Auto refresh off')}
            >
              {s.autoRefresh ? <RefreshCw size={14} aria-hidden /> : <RefreshCwOff size={14} aria-hidden />}
            </ClassicButton>
            <ClassicButton tone="primary" onClick={toggleFullscreen} aria-label={t('Toggle fullscreen')} title={t('Toggle fullscreen')}>
              <Maximize2 size={14} aria-hidden />
            </ClassicButton>
            <div className="relative">
              <ClassicButton
                tone="primary"
                onClick={() => setShowColumnMenu((v) => !v)}
                aria-label={t('Columns')}
                aria-expanded={showColumnMenu}
                title={t('Columns')}
              >
                <Columns3 size={14} aria-hidden />
              </ClassicButton>
              {showColumnMenu && (
                <>
                  <div className="fixed inset-0 z-10" aria-hidden onClick={() => setShowColumnMenu(false)} />
                  <div role="group" aria-label={t('Columns')} className="absolute end-0 top-full z-20 mt-1 min-w-40 border border-[#ced4da] bg-white py-1 shadow">
                    {available.map((c) => (
                      <label key={c} className="flex cursor-pointer items-center gap-2 px-3 py-1 text-sm text-zinc-800 hover:bg-zinc-100">
                        <input
                          type="checkbox"
                          checked={!hidden.includes(c)}
                          disabled={!hidden.includes(c) && columns.length === 1}
                          onChange={() => setHidden((h) => (h.includes(c) ? h.filter((x) => x !== c) : [...h, c]))}
                        />
                        {label[c]}
                      </label>
                    ))}
                  </div>
                </>
              )}
            </div>
            <ClassicExportMenu onExport={exportTable} disabled={s.logs.length === 0} />
          </>
        )}
      >
        {canEdit && (
          <ClassicButton
            tone="danger"
            onClick={() => setConfirmClear(true)}
            disabled={s.total === 0 || s.clearPending}
            title={clearLabel}
          >
            <Trash2 size={14} aria-hidden /> {clearLabel}
          </ClassicButton>
        )}
        {s.servers.length > 0 && (
          <ClassicFilterField label={t('Server')} htmlFor="filter-log-server">
            <ClassicChosen
              mode="single"
              id="filter-log-server"
              label={t('Server')}
              options={[{ value: '', label: t('All') }, ...s.servers.map((sv) => ({ value: String(sv.id), label: sv.name }))]}
              value={view.serverId == null ? '' : String(view.serverId)}
              onChange={(v) => setView({ serverId: v ? Number(v) : undefined })}
              className="w-32"
            />
          </ClassicFilterField>
        )}
        <ClassicFilterField label={t('Level')} htmlFor="filter-log-level">
          <ClassicChosen
            id="filter-log-level"
            label={t('Level')}
            placeholder={t('All')}
            options={LOG_LEVEL_CODES.map((code) => ({ value: code, label: code }))}
            value={view.levels}
            onChange={(next) => setView({ levels: next as LogLevelCode[] })}
            className="w-24"
          />
        </ClassicFilterField>
        <ClassicFilterField label={t('Start Date/Time')} htmlFor="filter-log-start">
          <input id="filter-log-start" type="datetime-local" value={view.start} onChange={(e) => setView({ start: e.target.value })} className={classicInput} />
        </ClassicFilterField>
        <ClassicFilterField label={t('End Date/Time')} htmlFor="filter-log-end">
          <input id="filter-log-end" type="datetime-local" value={view.end} onChange={(e) => setView({ end: e.target.value })} className={classicInput} />
        </ClassicFilterField>
      </ClassicToolbar>
      {s.error && <p role="alert" className="text-xs text-[#a94442] mb-2">{s.error.message}</p>}
      <div ref={tableRef} className="overflow-auto bg-white">
        <ClassicTable testId="filter-log-table">
          <ClassicThead>
            <tr>
              {canEdit && (
                <th className="w-8 border-b border-[#dee2e6] px-2 py-1.5">
                  <input
                    type="checkbox"
                    aria-label={t('Select all')}
                    checked={s.logs.length > 0 && s.selected.size === s.logs.length}
                    onChange={(e) => s.setAllSelected(e.target.checked)}
                  />
                </th>
              )}
              {columns.map((c) => {
                const field = SORT_FIELD[c];
                return (
                  <ClassicTh
                    key={c}
                    sortable={field !== undefined}
                    active={field !== undefined && field === view.sortBy}
                    dir={view.sort}
                    onSort={field ? () => s.toggleSort(field) : undefined}
                    numeric={c === 'line'}
                    className={c === 'message' ? 'w-full' : undefined}
                  >
                    {label[c]}
                  </ClassicTh>
                );
              })}
            </tr>
          </ClassicThead>
          {/* Plain tbody: the striped ClassicTbody would paint over the level bands. */}
          <tbody>
            {s.logs.length === 0 && (
              <tr>
                <ClassicTd colSpan={columns.length + (canEdit ? 1 : 0)} center className="py-4 text-zinc-600">
                  {s.isLoading ? t('Loading…') : t('No matching records found')}
                </ClassicTd>
              </tr>
            )}
            {s.logs.map((row) => (
              <tr
                key={row.id}
                className={clsx(levelBand(row.level), canEdit && 'cursor-pointer')}
                onClick={canEdit ? (e) => onRowClick(e, row.id) : undefined}
              >
                {canEdit && (
                  <ClassicTd>
                    <input
                      type="checkbox"
                      checked={s.selected.has(row.id)}
                      onChange={() => s.toggleSelected(row.id)}
                      aria-label={t('Select log {{id}}', { id: row.id })}
                    />
                  </ClassicTd>
                )}
                {columns.map((c) => (
                  <ClassicTd key={c} numeric={c === 'line'} className={c === 'message' ? 'break-words' : 'whitespace-nowrap'}>
                    {c === 'message' ? <LogMessage message={row.message} /> : cell(row, c)}
                  </ClassicTd>
                ))}
              </tr>
            ))}
          </tbody>
        </ClassicTable>
      </div>
      <ClassicPager
        page={s.page}
        pageSize={view.pageSize}
        total={s.total}
        totalPages={s.lastPage}
        pageSizeOptions={LOGS_PAGE_SIZE_OPTIONS}
        onPage={s.setPage}
        onPageSize={(pageSize) => setView({ pageSize })}
        shown={s.logs.length}
      />
      <ConfirmDialog
        isOpen={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => { setConfirmClear(false); s.clear(); }}
        title={t('Clear Logs Confirmation')}
        message={s.selected.size > 0
          ? t('Are you sure you wish to delete the selected log entries?')
          : t('No rows are selected, so this will delete every log entry matching the current filter. Are you sure?')}
        confirmText={clearLabel}
        variant="danger"
      />
    </fieldset>
  );
}
