import { useRef, useState } from 'react';
import { List, Maximize2 } from 'lucide-react';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { AppShell } from '@/skins/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryState } from '@/components/common/QueryState';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import {
  REPORTS_ALL_PAGE_SIZE,
  REPORTS_PAGE_SIZES,
  useCreateReportForm,
  useReportsListPage,
  type ReportColumn,
} from '@/features/reports/useReportsListPage';
import { useLegacyLocaleDateTimeFormat } from '@/features/config/useLegacyDateTimeFormat';
import { useHiddenColumns } from '@/hooks/useHiddenColumns';
import { ClassicColumnMenu } from '@/skins/classic/components/ColumnMenu';
import { ClassicExportMenu } from '@/skins/classic/components/ExportMenu';
import {
  ClassicButton, ClassicClearableInput, ClassicPageTitle, ClassicPager, ClassicTable, ClassicTbody, ClassicTd, ClassicTh, ClassicThead, ClassicToolbar,
} from '@/skins/classic/components/events/primitives';
import { classicInput, classicLink, classicSelect } from '@/skins/classic/components/events/styles';

const COLUMNS = ['id', 'name', 'start', 'end', 'interval'] as const satisfies readonly ReportColumn[];

/**
 * Reports list — classic skin, legacy `?view=reports`: Back / Refresh / Add
 * New Report / Delete toolbar, then the bootstrap table (mark, Id, Name,
 * Starting, Ending, Interval) with bootstrap-table's search, pagination
 * switch, fullscreen, columns and export. Interval prints as stored, in seconds.
 * Description is not in `ReportResponse`, so that column is left out.
 * Same data as the modern skin via `useReportsListPage`.
 */
export default function ClassicReportsListPage() {
  const { t } = useTranslation();
  const canGoBack = useCanGoBack();
  useDocumentTitle(t('Reports'));
  const s = useReportsListPage();
  const { formatDateTime } = useLegacyLocaleDateTimeFormat();
  const cols = useHiddenColumns('zm-web.reports.classicHiddenColumns', COLUMNS);
  const tableRef = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);
  const formatStamp = (iso?: string | null) => (iso && formatDateTime(iso)) || '';
  const { reports, filters, showCreate, selectedIds } = s;

  if (!s.isAuthenticated) return null;

  const colLabel = {
    id: t('Id'), name: t('Name'), start: t('Starting'), end: t('Ending'), interval: t('Interval'),
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void tableRef.current?.requestFullscreen?.();
  };

  return (
    <AppShell title={t('Reports')}>
      <main className="flex-1 p-4 overflow-auto bg-zinc-50">
        <div className="max-w-screen-2xl mx-auto space-y-3">
          <ClassicPageTitle>{t('Reports')}</ClassicPageTitle>

          <ClassicToolbar
            end={(
              <>
                <ClassicClearableInput
                  type="search"
                  value={s.search}
                  onChange={s.setSearch}
                  placeholder={t('Search')}
                  ariaLabel={t('Search')}
                  className="w-56"
                />
                <ClassicButton
                  tone="primary"
                  onClick={s.togglePagination}
                  aria-label={s.paginated ? t('Hide pagination') : t('Show pagination')}
                  title={s.paginated ? t('Hide pagination') : t('Show pagination')}
                >
                  <List size={14} aria-hidden />
                </ClassicButton>
                <ClassicButton tone="primary" onClick={toggleFullscreen} aria-label={t('Toggle fullscreen')} title={t('Toggle fullscreen')}>
                  <Maximize2 size={14} aria-hidden />
                </ClassicButton>
                <ClassicColumnMenu
                  columns={COLUMNS.map((key) => ({ key, label: colLabel[key] }))}
                  visible={cols.visible}
                  onToggle={cols.toggle}
                />
                <ClassicExportMenu
                  disabled={s.pageRows.length === 0}
                  onExport={(format) => s.exportTable(format, cols.visible, {
                    id: (r) => r.id,
                    name: (r) => r.name ?? '',
                    start: (r) => formatStamp(r.start_date_time),
                    end: (r) => formatStamp(r.end_date_time),
                    interval: (r) => r.interval ?? '',
                  })}
                />
              </>
            )}
          >
            <ClassicButton onClick={() => window.history.back()} disabled={!canGoBack} aria-label={t('Back')} title={t('Back')}>←</ClassicButton>
            <ClassicButton onClick={s.refetch} aria-label={t('Refresh')} title={t('Refresh')}>⟳</ClassicButton>
            <RequirePerm feature="events" level="Edit">
              <ClassicButton
                onClick={s.toggleCreate}
                aria-expanded={showCreate}
                aria-label={t('Add New Report')}
                title={t('Add New Report')}
              >
                +
              </ClassicButton>
              <ClassicButton
                tone="danger"
                disabled={selectedIds.size === 0 || s.isDeleting}
                onClick={() => setConfirming(true)}
                aria-label={t('Delete')}
                title={t('Delete')}
              >
                {t('Delete')}
              </ClassicButton>
            </RequirePerm>
          </ClassicToolbar>
          {showCreate && (
            <RequirePerm feature="events" level="Edit">
              <CreateReportForm filters={filters} onCreated={s.onCreated} onCancel={s.toggleCreate} />
            </RequirePerm>
          )}

          <div ref={tableRef} className="bg-white overflow-auto">
          <QueryState
            isLoading={s.isLoading}
            isError={s.isError}
            error={s.error}
            onRetry={s.refetch}
            empty={s.filteredReports.length === 0}
            emptyMessage={t('No matching records found')}
          >
            <ClassicTable testId="reports-table">
              <ClassicThead>
                <tr>
                  <ClassicTh center className="w-8">
                    <input
                      type="checkbox"
                      aria-label={t('Select all')}
                      checked={reports.length > 0 && selectedIds.size === reports.length}
                      onChange={s.toggleAll}
                    />
                  </ClassicTh>
                  {cols.visible.map((key) => <ClassicTh key={key}>{colLabel[key]}</ClassicTh>)}
                </tr>
              </ClassicThead>
              <ClassicTbody>
                {s.pageRows.map((r) => (
                  <tr key={r.id} data-testid={`report-row-${r.id}`}>
                    <ClassicTd center>
                      <input
                        type="checkbox"
                        aria-label={t('Mark {{name}}', { name: r.name || `#${r.id}` })}
                        checked={selectedIds.has(r.id)}
                        onChange={() => s.toggleSelected(r.id)}
                      />
                    </ClassicTd>
                    {cols.isVisible('id') && (
                      <ClassicTd>
                        <Link to="/reports/$reportId" params={{ reportId: String(r.id) }} className={classicLink}>
                          {r.id}
                        </Link>
                      </ClassicTd>
                    )}
                    {cols.isVisible('name') && (
                      <ClassicTd>
                        <Link to="/reports/$reportId" params={{ reportId: String(r.id) }} className={classicLink}>
                          {r.name || <span className="italic text-zinc-500">{t('untitled')}</span>}
                        </Link>
                      </ClassicTd>
                    )}
                    {cols.isVisible('start') && <ClassicTd className="whitespace-nowrap">{formatStamp(r.start_date_time)}</ClassicTd>}
                    {cols.isVisible('end') && <ClassicTd className="whitespace-nowrap">{formatStamp(r.end_date_time)}</ClassicTd>}
                    {cols.isVisible('interval') && <ClassicTd className="whitespace-nowrap tabular-nums">{r.interval ?? ''}</ClassicTd>}
                  </tr>
                ))}
              </ClassicTbody>
            </ClassicTable>
            {s.paginated && <ClassicPager
              page={s.page}
              pageSize={s.pageSize === REPORTS_ALL_PAGE_SIZE ? Math.max(s.filteredReports.length, 1) : s.pageSize}
              total={s.filteredReports.length}
              totalPages={s.totalPages}
              pageSizeOptions={REPORTS_PAGE_SIZES}
              pageSizeLabel={(n) => (n === REPORTS_ALL_PAGE_SIZE ? t('All') : String(n))}
              onPage={s.setPage}
              onPageSize={s.setPageSize}
              shown={s.pageRows.length}
            />}
          </QueryState>
          </div>
        </div>
      </main>

      <ConfirmDialog
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          s.removeSelected();
          setConfirming(false);
        }}
        title={t('Delete')}
        message={t('Are you sure you wish to delete the selected reports?')}
        confirmText={t('Delete')}
        variant="danger"
        isLoading={s.isDeleting}
      />
    </AppShell>
  );
}

const labelCell = 'w-44 px-3 py-2 text-end align-middle font-medium text-zinc-800 border-b border-[#dee2e6]';
const valueCell = 'px-3 py-2 align-middle border-b border-[#dee2e6]';

function CreateReportForm({
  filters,
  onCreated,
  onCancel,
}: {
  filters: Array<{ id: number; name: string }>;
  onCreated: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const f = useCreateReportForm(onCreated);

  return (
    <form onSubmit={f.submit} data-testid="report-create-form" className="bg-white border border-[#dee2e6]">
      <table className="w-full text-sm text-zinc-800 border-collapse">
        <tbody>
          <tr>
            <th scope="row" className={labelCell}><label htmlFor="report-name">{t('Name')}</label></th>
            <td className={valueCell}>
              <input
                id="report-name"
                value={f.name}
                onChange={(e) => f.setName(e.target.value)}
                placeholder={t('Weekly motion report')}
                // ZoneMinder's Reports.Name is varchar(30); the API turns anything
                // longer into a 500 rather than a validation error (zm-api #52).
                maxLength={30}
                className={classicInput}
              />
            </td>
          </tr>
          <tr>
            <th scope="row" className={labelCell}><label htmlFor="report-filter">{t('Filter')}</label></th>
            <td className={valueCell}>
              <select
                id="report-filter"
                value={f.filterId}
                onChange={(e) => f.setFilterId(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                className={classicSelect}
              >
                <option value="">{t('select')}</option>
                {filters.map((fl) => <option key={fl.id} value={fl.id}>{fl.name}</option>)}
              </select>
            </td>
          </tr>
          {/* Start / End / Interval are commented out of the legacy form; kept here, lower-key. */}
          <tr className="text-zinc-600">
            <th scope="row" className={labelCell}><label htmlFor="report-start">{t('Start')}</label></th>
            <td className={valueCell}>
              <input
                id="report-start"
                type="datetime-local"
                value={f.start}
                onChange={(e) => f.setStart(e.target.value)}
                className={classicInput}
              />
            </td>
          </tr>
          <tr className="text-zinc-600">
            <th scope="row" className={labelCell}><label htmlFor="report-end">{t('End')}</label></th>
            <td className={valueCell}>
              <input
                id="report-end"
                type="datetime-local"
                value={f.end}
                onChange={(e) => f.setEnd(e.target.value)}
                className={classicInput}
              />
            </td>
          </tr>
          <tr className="text-zinc-600">
            <th scope="row" className={labelCell}><label htmlFor="report-interval">{t('Interval')}</label></th>
            <td className={valueCell}>
              <input
                id="report-interval"
                type="number"
                min={0}
                value={f.interval}
                onChange={(e) => f.setInterval(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                placeholder={t('seconds (blank = one-off)')}
                className={classicInput}
              />
            </td>
          </tr>
        </tbody>
      </table>
      <div className="flex items-center justify-end gap-2 p-2">
        <ClassicButton type="submit" tone="primary" disabled={f.pending}>{t('Save')}</ClassicButton>
        <ClassicButton onClick={onCancel}>{t('Cancel')}</ClassicButton>
      </div>
    </form>
  );
}
