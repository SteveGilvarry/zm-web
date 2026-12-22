import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, Columns3, Maximize2, RefreshCw, RefreshCwOff, Search, Trash2,
} from 'lucide-react';
import { ClassicExportMenu } from '@/skins/classic/components/ExportMenu';

import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Modal } from '@/components/common/Modal';
import { usePerms } from '@/features/auth/usePerms';
import { LOG_LEVEL, levelLabel, type LogEntry, type LogSortField } from '@/api/logs';
import { useLegacyLocaleDateTimeFormat } from '@/features/config/useLegacyDateTimeFormat';
import { useLogTimeFormat, useLogsPage } from '@/features/logs/useLogsPage';
import { LOG_LEVEL_CODES, parseLevelCodes, type LogLevelCode } from '@/features/logs/levels';
import { useLogState, type LogState } from '@/features/logs/useLogState';
import { LogComponent, LogMessage } from '@/features/logs/LogMessage';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import {
  ClassicButton, ClassicFilterField, ClassicPager, ClassicTable, ClassicTh, ClassicThead, ClassicToolbar,
} from '@/skins/classic/components/events/primitives';
import { classicInput, classicLink, classicSelect } from '@/skins/classic/components/events/styles';
import { ClassicChosen } from '@/skins/classic/components/Chosen';
import { ClassicDateTimePicker } from '@/skins/classic/components/DateTimePicker';
import { downloadRows, exportStamp, type ExportFormat } from '@/lib/tableExport';

/**
 * Legacy row classes (`logpanel.js` post-body, `skin.css:1921-1934`):
 * FAT/PNC bold on #ffcccc, ERR #ffcccc, WAR #ffe4b5, debug grey italic.
 */
function levelBand(level: number): string {
  if (level <= LOG_LEVEL.FATAL) return 'bg-[#ffcccc] font-bold';
  if (level === LOG_LEVEL.ERROR) return 'bg-[#ffcccc]';
  if (level === LOG_LEVEL.WARNING) return 'bg-[#ffe4b5]';
  if (level >= LOG_LEVEL.DEBUG) return 'bg-white text-[#666666] italic';
  return 'bg-white';
}

/** Bootstrap's `text-success` / `text-warning` / `text-danger` (`logpanel.js:77`). */
const STATE_CLASS: Record<LogState, string> = {
  ok: 'text-[#28a745]',
  alert: 'text-[#ffc107]',
  alarm: 'text-[#dc3545]',
};

/** The table's columns in legacy's order (`logpanel.php:204-216`). */
type ClassicLogColumn = 'datetime' | 'component' | 'server' | 'pid' | 'level' | 'message' | 'file' | 'line';
const CLASSIC_COLUMNS: ClassicLogColumn[] = ['datetime', 'component', 'server', 'pid', 'level', 'message', 'file', 'line'];

/**
 * The `sort` each header sends (`ajax/log.php:119-129`). Level sorts on
 * `Code`, as legacy's does; Server is not sortable.
 */
const SORT_FIELD: Partial<Record<ClassicLogColumn, LogSortField>> = {
  datetime: 'time', component: 'component', pid: 'pid', level: 'code',
  message: 'message', file: 'file', line: 'line',
};

const HIDDEN_PREF_KEY = 'zm-web.logs.classicHiddenColumns';

/** Export headers: English, so a file reads the same whatever the UI language. */
const EXPORT_LABEL: Record<ClassicLogColumn, string> = {
  datetime: 'Date/Time', component: 'Component', server: 'Server', pid: 'PID',
  level: 'Level', message: 'Message', file: 'File', line: 'Line',
};

/** A cell as the table shows it, which is what legacy's export writes. */
function exportCell(
  log: LogEntry,
  c: ClassicLogColumn,
  formatLogTime: (timeKey: string) => string,
  serverLookup: Record<number, string>,
): string | number {
  switch (c) {
    case 'datetime': return formatLogTime(log.time_key);
    case 'component': return log.component;
    case 'server': return (log.server_id != null ? serverLookup[log.server_id] : undefined) ?? log.server_id ?? '';
    case 'pid': return log.pid ?? '';
    case 'level': return log.code || levelLabel(log.level);
    case 'message': return log.message;
    case 'file': return log.file ?? '';
    case 'line': return log.line ?? '';
  }
}

/** bootstrap-table's `data-cookie` column memory, kept per browser. */
function useHiddenColumns(): [ClassicLogColumn[], (c: ClassicLogColumn) => void] {
  const [hidden, setHidden] = useState<ClassicLogColumn[]>(() => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(HIDDEN_PREF_KEY) ?? '[]') as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((c): c is ClassicLogColumn => CLASSIC_COLUMNS.includes(c as ClassicLogColumn))
        : [];
    } catch { return []; }
  });
  useEffect(() => {
    try { window.localStorage.setItem(HIDDEN_PREF_KEY, JSON.stringify(hidden)); } catch { /* ignore */ }
  }, [hidden]);
  const toggle = (c: ClassicLogColumn) =>
    setHidden((h) => (h.includes(c) ? h.filter((x) => x !== c) : [...h, c]));
  return [hidden, toggle];
}

/**
 * Log viewer — classic skin, after `includes/logpanel.php`: the State /
 * Total / Available / Displaying / Updated line, the toolbar (Back,
 * Refresh, Clear Logs, then the Component, Server, Level and date terms),
 * bootstrap-table's search / refresh / auto refresh / fullscreen / columns
 * / export, and a checkbox table sortable on every column. Same data as the
 * modern skin via `useLogsPage`.
 */
export default function ClassicLogsPage() {
  const { t } = useTranslation();
  const canGoBack = useCanGoBack();
  const s = useLogsPage();
  const { can } = usePerms();
  const canEdit = can('system', 'Edit');
  useDocumentTitle(t('Log'));
  const { formatDateTime } = useLegacyLocaleDateTimeFormat();
  const formatLogTime = useLogTimeFormat(formatDateTime);
  const logState = useLogState(s.isAuthenticated);
  const [hidden, toggleHidden] = useHiddenColumns();
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const {
    logs, total, totalUnfiltered, page, pageSize, totalPages, pageSizeOptions, setPageSize,
    componentFilter, components, setComponents, monitorFilter, setMonitorFilter, monitors,
    levels, setLevels, serverFilter,
    startInput, endInput, messageQuery, sort, sortBy, toggleSort, searchDraft, setSearchDraft, setSearch,
    allComponents, servers, showServerFilter, serverLookup, isLoading, isFetching,
  } = s;

  // "Updated:" in the status line — re-stamped when a fetch settles. Derived
  // during render (no effect), the same way the hooks sync draft state.
  const [stamp, setStamp] = useState(() => ({ fetching: isFetching, at: new Date() }));
  if (stamp.fetching !== isFetching) {
    setStamp({ fetching: isFetching, at: isFetching ? stamp.at : new Date() });
  }
  const updatedAt = stamp.at;

  if (!s.isAuthenticated) return null;

  // Server only exists on a multi-server install, as in legacy.
  const columns = CLASSIC_COLUMNS.filter((c) => (c !== 'server' || showServerFilter) && !hidden.includes(c));
  const fmt = (n: number) => n.toLocaleString();
  const exportTable = (format: ExportFormat) => downloadRows(
    logs.map((log) => Object.fromEntries(columns.map((c) => [c, exportCell(log, c, formatLogTime, serverLookup)]))),
    columns.map((c) => ({ key: c, label: EXPORT_LABEL[c] })),
    format,
    `zm-logs-${exportStamp()}`,
    'Logs',
  );
  const stateLabel = logState === 'alarm' ? t('alarm') : logState === 'alert' ? t('alert') : t('ok');
  const first = logs.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = logs.length === 0 ? 0 : first + logs.length - 1;
  // Legacy's bracketed request status after the Updated time.
  const status = s.refreshPaused ? t('stopped') : isFetching ? t('in process') : null;

  // Legacy #4727 (`logpanel.js` `logPanelClearText`): ticked rows clear just
  // those; with none ticked the button clears what the filter shows, or all.
  const clearLabel = s.clearTarget === 'selected'
    ? t('Clear Logs')
    : s.clearTarget === 'filtered' ? t('Clear Filtered Logs') : t('Clear ALL Logs');
  const clearMessage = s.clearTarget === 'selected'
    ? t('Are you sure you wish to delete the selected log entries?')
    : s.clearTarget === 'filtered'
      ? t('No rows are selected, so this will delete every log entry matching the current filter. Are you sure?')
      : t('No rows are selected, so this will delete all log entries. Are you sure?');

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void tableRef.current?.requestFullscreen?.();
  };

  // `data-click-to-select`: a click anywhere on the row ticks it, except on
  // the event links inside the message.
  const onRowClick = (e: MouseEvent, id: number) => {
    if ((e.target as HTMLElement).closest('a, input, button')) return;
    s.toggleSelected(id);
  };

  const columnLabel = (c: ClassicLogColumn): string => {
    switch (c) {
      case 'datetime': return t('Date/Time');
      case 'component': return t('Component');
      case 'server': return t('Server');
      case 'pid': return t('PID');
      case 'level': return t('Level');
      case 'message': return t('Message');
      case 'file': return t('File');
      case 'line': return t('Line');
    }
  };

  return (
    <AppShell title={t('Log')}>
      <main className="flex-1 p-4 overflow-auto bg-zinc-50">
        <div className="max-w-screen-2xl mx-auto space-y-3">
          <p className="text-center text-sm text-zinc-800" data-testid="log-status" data-visual-mask>
            {t('State')}:{' '}
            <span className={STATE_CLASS[logState]} data-testid="log-state">{stateLabel}</span>
            {' - '}
            {totalUnfiltered != null
              ? t('Total: {{total}} - Available: {{available}} - Displaying: {{first}} to {{last}} - Updated: {{time}}', {
                total: fmt(total), available: fmt(totalUnfiltered), first: fmt(first), last: fmt(last),
                time: formatDateTime(updatedAt),
              })
              : t('Total: {{total}} - Displaying: {{first}} to {{last}} - Updated: {{time}}', {
                total: fmt(total), first: fmt(first), last: fmt(last), time: formatDateTime(updatedAt),
              })}
            {status && ` [${status}]`}
          </p>
          {s.clearedMessage !== null && (
            <p role="status" className="text-center text-xs text-[#0c5460] bg-[#d1ecf1] border border-[#bee5eb] px-2 py-1">
              {s.clearedMessage || t('Logs cleared.')}{' '}
              <button type="button" onClick={s.dismissCleared} className="underline">{t('Dismiss')}</button>
            </p>
          )}
          {s.clearError && (
            <p role="alert" className="text-center text-xs text-[#721c24] bg-[#f8d7da] border border-[#f5c6cb] px-2 py-1">
              {s.clearError.message}
            </p>
          )}

          <ClassicToolbar
            end={(
              <>
                <form
                  role="search"
                  aria-label={t('Search messages')}
                  onSubmit={(e) => { e.preventDefault(); s.commitSearchDraft(); }}
                >
                  <input
                    type="search"
                    value={searchDraft}
                    placeholder={t('Search')}
                    aria-label={t('Search messages')}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    onBlur={() => { if (searchDraft !== messageQuery) s.commitSearchDraft(); }}
                    className={clsx(classicInput, 'w-48')}
                  />
                </form>
                {/* bootstrap-table's toolbar extension (`data-advanced-search`). */}
                <ClassicButton
                  tone="primary"
                  onClick={() => setShowAdvanced(true)}
                  aria-label={t('Advanced search')}
                  title={t('Advanced search')}
                >
                  <Search size={14} aria-hidden />
                </ClassicButton>
                <ClassicButton
                  tone="primary"
                  onClick={s.toggleAutoRefresh}
                  aria-pressed={s.autoRefresh}
                  aria-label={t('Auto refresh')}
                  title={s.autoRefresh
                    ? t('Auto refresh every {{count}} second', { count: s.refreshSeconds })
                    : t('Auto refresh off')}
                >
                  {s.autoRefresh
                    ? <RefreshCw size={14} aria-hidden />
                    : <RefreshCwOff size={14} aria-hidden />}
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
                      <div role="menu" aria-label={t('Columns')} className="absolute end-0 top-full mt-1 z-20 min-w-40 py-1 bg-white border border-[#ced4da] shadow">
                        {CLASSIC_COLUMNS.filter((c) => c !== 'server' || showServerFilter).map((c) => (
                          <label key={c} className="flex items-center gap-2 px-3 py-1 text-sm text-zinc-800 hover:bg-zinc-100 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!hidden.includes(c)}
                              // bootstrap-table keeps at least one column on.
                              disabled={!hidden.includes(c) && columns.length === 1}
                              onChange={() => toggleHidden(c)}
                            />
                            {columnLabel(c)}
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </div>
                <ClassicExportMenu onExport={exportTable} disabled={logs.length === 0} />
              </>
            )}
          >
            <ClassicButton onClick={() => window.history.back()} disabled={!canGoBack} aria-label={t('Back')} title={t('Back')}>
              <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
            </ClassicButton>
            <ClassicButton tone="primary" onClick={s.refetch} aria-label={t('Refresh')} title={t('Refresh')}>
              <RefreshCw size={14} className={clsx(isFetching && 'animate-spin')} aria-hidden />
            </ClassicButton>
            {canEdit && (
              <ClassicButton
                tone="danger"
                onClick={s.askClear}
                disabled={s.clearing}
                title={clearLabel}
              >
                <Trash2 size={14} aria-hidden />
                {clearLabel}
              </ClassicButton>
            )}

            <ClassicFilterField label={t('Component')} htmlFor="log-component" className="ms-2">
              {/* Legacy's Component is a multi-select (ajax/log.php:183); `/logs`
                  takes the picks as a comma list (zm-api#186). */}
              <ClassicChosen
                id="log-component"
                label={t('Component')}
                options={allComponents.map((c) => ({ value: c, label: c }))}
                value={components}
                onChange={setComponents}
                placeholder={t('All')}
                className="w-44"
              />
            </ClassicFilterField>

            {/* Legacy #8230 (`logpanel.php:123`): a single select, All plus the monitors by name. */}
            <ClassicFilterField label={t('Monitor')} htmlFor="log-monitor">
              <ClassicChosen
                mode="single"
                id="log-monitor"
                label={t('Monitor')}
                options={[
                  { value: '', label: t('All') },
                  ...monitors.map((m) => ({ value: String(m.id), label: m.name })),
                ]}
                value={monitorFilter != null ? String(monitorFilter) : ''}
                onChange={(v) => setMonitorFilter(v ? Number(v) : undefined)}
                placeholder={t('All')}
                className="w-40"
              />
            </ClassicFilterField>

            {showServerFilter && (
              <ClassicFilterField label={t('Server')} htmlFor="log-server">
                <select
                  id="log-server"
                  value={serverFilter ?? ''}
                  onChange={(e) => setSearch({
                    server_id: e.target.value ? Number(e.target.value) : undefined,
                    page: undefined,
                  })}
                  className={classicSelect}
                >
                  <option value="">{t('All')}</option>
                  {servers.map((sv) => <option key={sv.id} value={sv.id}>{sv.name}</option>)}
                </select>
              </ClassicFilterField>
            )}

            {/* Legacy's Chosen multi-select (placeholder "All"): exact levels, nothing picked = All. */}
            <ClassicFilterField label={t('Level')} htmlFor="log-level">
              <ClassicChosen
                id="log-level"
                label={t('Level')}
                placeholder={t('All')}
                options={LOG_LEVEL_CODES.map((code) => ({ value: code, label: code }))}
                value={levels}
                onChange={(next) => setLevels(next as LogLevelCode[])}
                className="w-24"
              />
            </ClassicFilterField>

            <ClassicFilterField label={t('Start Date/Time')} htmlFor="log-start">
              <ClassicDateTimePicker
                id="log-start"
                label={t('Start Date/Time')}
                value={startInput}
                onChange={(v) => setSearch({ start: v || undefined, page: undefined })}
              />
            </ClassicFilterField>
            <ClassicFilterField label={t('End Date/Time')} htmlFor="log-end">
              <ClassicDateTimePicker
                id="log-end"
                label={t('End Date/Time')}
                value={endInput}
                onChange={(v) => setSearch({ end: v || undefined, page: undefined })}
              />
            </ClassicFilterField>
          </ClassicToolbar>

          <div ref={tableRef} className="bg-white">
            <QueryState
              isLoading={isLoading}
              isError={s.isError}
              error={s.error}
              onRetry={s.refetch}
              empty={logs.length === 0}
              emptyMessage={t('No matching records found')}
            >
              <ClassicTable testId="log-table">
                <ClassicThead>
                  <tr>
                    {canEdit && (
                      <th className="px-2 py-1.5 border-b border-[#dee2e6] w-8">
                        <input
                          type="checkbox"
                          aria-label={t('Select all')}
                          checked={s.allSelected}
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
                          active={field !== undefined && field === sortBy}
                          dir={sort}
                          onSort={field ? () => toggleSort(field) : undefined}
                          numeric={c === 'line'}
                          className={c === 'message' ? 'w-full' : undefined}
                        >
                          {columnLabel(c)}
                        </ClassicTh>
                      );
                    })}
                  </tr>
                </ClassicThead>
                {/* Plain tbody: the striped ClassicTbody would paint over the level bands. */}
                <tbody>
                  {logs.map((log) => (
                    <LogRow
                      key={log.id}
                      log={log}
                      columns={columns}
                      formatLogTime={formatLogTime}
                      serverName={log.server_id != null ? serverLookup[log.server_id] : undefined}
                      selectable={canEdit}
                      selected={s.isSelected(log.id)}
                      onToggle={() => s.toggleSelected(log.id)}
                      onClick={canEdit ? (e) => onRowClick(e, log.id) : undefined}
                    />
                  ))}
                </tbody>
              </ClassicTable>
            </QueryState>
          </div>

          <ConfirmDialog
            isOpen={s.confirmingClear}
            title={t('Clear Logs Confirmation')}
            message={clearMessage}
            confirmText={clearLabel}
            isLoading={s.clearing}
            onConfirm={s.confirmClear}
            onClose={s.cancelClear}
          />

          {showAdvanced && (
            <AdvancedSearch
              component={componentFilter}
              level={levels.join(',')}
              message={messageQuery}
              onComponent={(v) => setComponents(v.split(',').map((c) => c.trim()).filter(Boolean))}
              onLevel={(v) => setLevels(parseLevelCodes(v))}
              onMessage={(v) => setSearch({ q: v.trim() || undefined, page: undefined })}
              onClose={() => setShowAdvanced(false)}
            />
          )}

          <ClassicPager
            page={page}
            pageSize={pageSize}
            total={total}
            totalPages={totalPages}
            pageSizeOptions={pageSizeOptions}
            onPage={(n) => setSearch({ page: n <= 1 ? undefined : n })}
            onPageSize={setPageSize}
            shown={logs.length}
          />
        </div>
      </main>
    </AppShell>
  );
}

const cell = 'px-2 py-1.5 border-b border-[#dee2e6] align-top';

function LogRow({
  log, columns, formatLogTime, serverName, selectable, selected, onToggle, onClick,
}: {
  log: LogEntry;
  columns: ClassicLogColumn[];
  formatLogTime: (timeKey: string) => string;
  serverName: string | undefined;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
  onClick?: (e: MouseEvent) => void;
}) {
  const { t } = useTranslation();
  const td = (c: ClassicLogColumn) => {
    switch (c) {
      case 'datetime': return <td key={c} className={clsx(cell, 'whitespace-nowrap')}>{formatLogTime(log.time_key)}</td>;
      case 'component':
        return (
          <td key={c} className={clsx(cell, 'whitespace-nowrap')}>
            <LogComponent component={log.component} className={classicLink} />
          </td>
        );
      case 'server': return <td key={c} className={clsx(cell, 'whitespace-nowrap')}>{serverName ?? log.server_id ?? ''}</td>;
      case 'pid': return <td key={c} className={clsx(cell, 'whitespace-nowrap tabular-nums')}>{log.pid ?? ''}</td>;
      case 'level':
        return (
          <td key={c} className={clsx(cell, 'whitespace-nowrap')} title={levelLabel(log.level)}>
            {log.code || levelLabel(log.level)}
          </td>
        );
      case 'message':
        return (
          <td key={c} className={clsx(cell, 'whitespace-pre-wrap break-words')}>
            <LogMessage message={log.message} className={classicLink} />
          </td>
        );
      case 'file': return <td key={c} className={clsx(cell, 'whitespace-nowrap')}>{log.file ?? ''}</td>;
      case 'line': return <td key={c} className={clsx(cell, 'whitespace-nowrap text-end tabular-nums')}>{log.line ?? ''}</td>;
    }
  };
  return (
    <tr
      className={clsx(levelBand(log.level), selectable && 'cursor-pointer')}
      data-level={log.level}
      data-testid={`log-row-${log.id}`}
      onClick={onClick}
    >
      {selectable && (
        <td className={cell}>
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            aria-label={t('Select log {{id}}', { id: log.id })}
          />
        </td>
      )}
      {columns.map(td)}
    </tr>
  );
}

type AdvancedField = 'component' | 'level' | 'message';

/**
 * bootstrap-table's Advanced search (`data-advanced-search`, the toolbar
 * extension legacy loads, `logpanel.php:180`): a modal with one text field
 * per searchable column, applied on Enter or on leaving the field, and a
 * Close button. zm-api filters Component, Level and Message; it has no PID,
 * File or Line filter, so those fields are left out rather than ignored.
 */
function AdvancedSearch({
  component, level, message, onComponent, onLevel, onMessage, onClose,
}: {
  component: string;
  level: string;
  message: string;
  onComponent: (v: string) => void;
  onLevel: (v: string) => void;
  onMessage: (v: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Record<AdvancedField, string>>({ component, level, message });
  // What each field last applied, so leaving a field twice sends it once.
  const applied = useRef<Record<AdvancedField, string>>({ component, level, message });
  const apply: Record<AdvancedField, (v: string) => void> = {
    component: onComponent, level: onLevel, message: onMessage,
  };
  const commit = (f: AdvancedField) => {
    if (draft[f] === applied.current[f]) return;
    applied.current[f] = draft[f];
    apply[f](draft[f]);
  };
  const fields: Array<{ key: AdvancedField; label: string }> = [
    { key: 'component', label: t('Component') },
    { key: 'level', label: t('Level') },
    { key: 'message', label: t('Message') },
  ];
  const close = () => {
    fields.forEach((f) => commit(f.key));
    onClose();
  };
  return (
    <Modal isOpen onClose={close} title={t('Advanced search')}>
      <div className="space-y-3">
        {fields.map((f) => (
          <div key={f.key} className="grid grid-cols-3 items-center gap-3">
            <label htmlFor={`log-adv-${f.key}`} className="text-sm text-zinc-800">{f.label}</label>
            <input
              id={`log-adv-${f.key}`}
              type="text"
              value={draft[f.key]}
              placeholder={f.label}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              onBlur={() => commit(f.key)}
              onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') commit(f.key); }}
              className={clsx(classicInput, 'col-span-2')}
            />
          </div>
        ))}
        <div className="flex justify-end pt-2 border-t border-[#dee2e6]">
          <ClassicButton tone="primary" onClick={close}>{t('Close')}</ClassicButton>
        </div>
      </div>
    </Modal>
  );
}
