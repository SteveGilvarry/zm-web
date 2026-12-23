import { useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, PlusCircle, RefreshCw, Upload } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { QueryState } from '@/components/common/QueryState';
import { usePerms } from '@/features/auth/usePerms';
import { useAddMonitors, type AddMonitorSortKey } from '@/features/console/useAddMonitors';
import type { MonitorCreatePayload } from '@/api/monitors-crud';
import type { Monitor } from '@/types';
import {
  ClassicButton, ClassicIconButton, ClassicPage, ClassicTable, ClassicTd, ClassicTh,
  ClassicThead, ClassicToolbar, classicButtonClass, classicInputClass,
} from '.';

interface ClassicAddMonitorsProps {
  /** Every monitor on the box, to tell a camera that is already added. */
  monitors: Monitor[];
  /** Kept mounted, with its results, under the editor it opened. */
  hidden: boolean;
  onAdd: (prefill?: Partial<MonitorCreatePayload>) => void;
  onBack: () => void;
}

/**
 * Legacy `?view=add_monitors`, which Scan Network opens: the streams found on
 * the network, one row each with Add or Edit, and Import CSV. zm-api reports
 * neither the MAC address nor a thumbnail, so those two columns are left out.
 */
export function ClassicAddMonitors({ monitors, hidden, onAdd, onBack }: ClassicAddMonitorsProps) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const canCreate = can('monitors', 'Create');
  const page = useAddMonitors(monitors);
  const [importOpen, setImportOpen] = useState(false);
  const [login, setLogin] = useState({ ip: '', username: '', password: '' });
  // What the last scan used: legacy scans again on `change`, so leaving a
  // field as it was does not.
  const scanned = useRef(login);
  const scan = () => { scanned.current = login; page.scan(login); };
  const scanIfChanged = () => {
    const last = scanned.current;
    if (last.ip !== login.ip || last.username !== login.username || last.password !== login.password) scan();
  };

  const loginInput = (key: keyof typeof login, label: string, type = 'text') => (
    <input
      type={type}
      value={login[key]}
      onChange={(e) => setLogin((s) => ({ ...s, [key]: e.target.value }))}
      onBlur={scanIfChanged}
      onKeyDown={(e) => { if (e.key === 'Enter') scanIfChanged(); }}
      placeholder={label}
      aria-label={label}
      autoComplete={type === 'password' ? 'new-password' : 'off'}
      className={clsx(classicInputClass, 'w-44 py-1')}
    />
  );
  const th = (key: AddMonitorSortKey, label: string, numeric = false) => (
    <ClassicTh numeric={numeric} onSort={() => page.toggleSort(key)} sortActive={page.sortKey === key} sortDir={page.sortDir}>
      {label}
    </ClassicTh>
  );

  return (
    <ClassicPage hidden={hidden}>
      <ClassicToolbar
        label={t('Add Monitors')}
        end={
          <>
            <input
              type="search"
              value={page.search}
              onChange={(e) => page.setSearch(e.target.value)}
              placeholder={t('Search')}
              aria-label={t('Search')}
              className={clsx(classicInputClass, 'w-44 py-1')}
            />
            <ClassicIconButton aria-label={t('Refresh')} onClick={scan} disabled={page.isLoading}>
              <RefreshCw size={14} aria-hidden />
            </ClassicIconButton>
          </>
        }
      >
        <ClassicIconButton aria-label={t('Back')} title={t('Back')} onClick={onBack}>
          <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
        </ClassicIconButton>
        <select
          value={page.manufacturer}
          onChange={(e) => page.setManufacturer(e.target.value)}
          aria-label={t('Manufacturer')}
          className={clsx(classicInputClass, 'py-1')}
        >
          <option value="">{t('All Manufacturers')}</option>
          {page.manufacturers.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        {loginInput('ip', t('Camera IP Address'))}
        {loginInput('username', t('Camera Username'))}
        {loginInput('password', t('Camera Password'), 'password')}
        {canCreate && (
          <>
            <ClassicButton tone="primary" icon={<PlusCircle size={14} />} onClick={() => onAdd()} title={t('Add New Monitor')}>
              {t('Add')}
            </ClassicButton>
            <ClassicButton tone="primary" icon={<Upload size={14} />} onClick={() => setImportOpen(true)}>
              {t('Import CSV')}
            </ClassicButton>
          </>
        )}
      </ClassicToolbar>

      {page.hasGroups && (
        <p role="status" className="mb-2 text-sm text-zinc-700">
          {t('Groups in the file are not applied. Choose them when you add each monitor.')}
        </p>
      )}

      <QueryState
        isLoading={page.isLoading}
        isError={page.error != null}
        error={page.error}
        onRetry={scan}
        empty={page.rows.length === 0}
        emptyMessage={t('No matching records found')}
      >
        <ClassicTable aria-label={t('Add Monitors')}>
          <ClassicThead>
            <tr>
              {th('name', t('Name'))}
              {th('ip', t('IP Address'))}
              {th('url', t('URL'))}
              {th('manufacturer', t('Manufacturer'))}
              {th('model', t('Model'))}
              {th('width', t('Width'), true)}
              {th('height', t('Height'), true)}
              {th('codec', t('Codec'))}
              {th('monitor', t('Monitor'))}
              <ClassicTh>{`${t('Add')} / ${t('Edit')}`}</ClassicTh>
            </tr>
          </ClassicThead>
          <tbody>
            {page.rows.map((r) => (
              <tr key={r.key}>
                <ClassicTd>{r.name}</ClassicTd>
                <ClassicTd>{r.ip}</ClassicTd>
                <ClassicTd className="break-all">
                  {r.url || (r.error && (
                    <span className="text-[#a94442]">{t('Could not read this camera: {{reason}}', { reason: r.error })}</span>
                  ))}
                </ClassicTd>
                <ClassicTd>{r.manufacturer}</ClassicTd>
                <ClassicTd>{r.model}</ClassicTd>
                <ClassicTd numeric>{r.width}</ClassicTd>
                <ClassicTd numeric>{r.height}</ClassicTd>
                <ClassicTd>{r.codec}</ClassicTd>
                <ClassicTd>{r.monitor?.name}</ClassicTd>
                <ClassicTd>
                  {r.monitor ? (
                    <Link
                      to="/monitors/$monitorId"
                      params={{ monitorId: String(r.monitor.id) }}
                      search={{ edit: true }}
                      aria-label={t('Edit {{name}}', { name: r.monitor.name })}
                      className={classicButtonClass('default')}
                    >
                      {t('Edit')}
                    </Link>
                  ) : r.prefill && canCreate && (
                    <ClassicButton onClick={() => onAdd(r.prefill!)} aria-label={t('Add {{name}}', { name: r.name || r.url })}>
                      {t('Add')}
                    </ClassicButton>
                  )}
                </ClassicTd>
              </tr>
            ))}
          </tbody>
        </ClassicTable>
      </QueryState>

      <ImportCsvModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={(file) => { void page.importFile(file).then(() => setImportOpen(false)); }}
      />
    </ClassicPage>
  );
}

/** Legacy's "Import Monitors FROM CSV" modal (ajax/modals/add_monitors_import.php). */
function ImportCsvModal({ isOpen, onClose, onImport }: {
  isOpen: boolean;
  onClose: () => void;
  onImport: (file: File) => void;
}) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [missing, setMissing] = useState(false);
  const close = () => { setFile(null); setMissing(false); onClose(); };
  return (
    <Modal isOpen={isOpen} onClose={close} title={t('Import Monitors FROM CSV')}>
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!file) { setMissing(true); return; }
          onImport(file);
          setFile(null);
        }}
      >
        <fieldset>
          <legend className="text-base">{t('Import CSV Spreadsheet')}</legend>
          <p>{t('Spreadsheet should have the following format:')}</p>
          <table className="mt-1 border border-zinc-300 [&_td]:border [&_td]:border-zinc-300 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-zinc-300 [&_th]:px-2 [&_th]:py-1">
            <thead>
              <tr>
                <th scope="col">{t('Name')}</th>
                <th scope="col">{t('URL')}</th>
                <th scope="col">{t('Group')}</th>
              </tr>
            </thead>
            <tbody>
              <tr title={t('Example Data')}>
                <td>Example Name Driveway</td>
                <td className="break-all">http://192.168.1.0/?action=stream</td>
                <td>MN1</td>
              </tr>
            </tbody>
          </table>
        </fieldset>
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label={t('CSV file')}
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); setMissing(false); }}
        />
        {missing && <p role="alert" className="text-[#a94442]">{t('No file was uploaded.')}</p>}
        <div className="flex justify-end gap-2">
          <ClassicButton type="submit" tone="primary">{t('Import')}</ClassicButton>
          <ClassicButton onClick={close}>{t('Cancel')}</ClassicButton>
        </div>
      </form>
    </Modal>
  );
}
