import { useTranslation } from 'react-i18next';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';

import { AppShell } from '@/skins/AppShell';
import { Modal } from '@/components/common/Modal';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryState } from '@/components/common/QueryState';
import { cannotEditReason } from '@/features/auth/cannotEdit';
import { usePerms } from '@/features/auth/usePerms';
import { STORAGE_SCHEMES, STORAGE_TYPES, useStoragePage } from '@/features/storage/useStoragePage';
import { humanFilesize } from '@/lib/format';
import { storageDiskSpaceText } from '@/features/storage/storageUsage';
import { useOptionsTabs } from '@/features/settings/useOptionsTabs';
import { useSiteTitle } from '@/features/settings/useSiteTitle';
import { OptionsRail } from '../components/settings/OptionsRail';
import {
  ClassicButton, ClassicSearch, ClassicTable, ClassicToolbar, classicLink, classicTd, classicTh,
} from '../components/settings/primitives';

const input = 'w-full px-2 py-1 text-sm bg-panel border border-border-subtle rounded text-text-primary focus:outline-none focus:border-cyan/50';

/** Options → Storage — classic skin: the legacy storage table. */
export default function ClassicSettingsStoragePage() {
  const { t } = useTranslation();
  const st = useStoragePage();
  const tabs = useOptionsTabs();
  const { can } = usePerms();
  useSiteTitle(t('Storage'));

  if (!st.isAuthenticated) return null;
  const { formData, editingStorage, deleteTarget } = st;
  const canEdit = can('system', 'Edit');
  const viewOnly = (label: string) => (canEdit ? undefined : cannotEditReason(t, label, t('System')));

  return (
    <AppShell title={t('Storage')}>
      <main className="flex-1 p-4 overflow-auto bg-zinc-50">
        <div className="max-w-screen-2xl mx-auto space-y-4">
          <h1 className="text-xl text-zinc-800 font-semibold">{t('Options')}</h1>
          <div className="flex items-start gap-4">
            <OptionsRail tabs={tabs} active="storage" />
            <div className="flex-1 min-w-0 space-y-3">
              <ClassicToolbar end={<ClassicSearch value={st.searchQuery} onChange={st.setSearchQuery} placeholder={t('Search')} />}>
                {/* _options_storage.php:9-10: shown to everyone, disabled without System edit. */}
                <ClassicButton tone="primary" onClick={st.openCreate} disabledReason={viewOnly(t('Add New Storage'))}>{t('Add New Storage')}</ClassicButton>{' '}
                <ClassicButton tone="danger" onClick={st.deleteMarked} disabled={!st.canDeleteMarked} disabledReason={viewOnly(t('Delete'))}>{t('Delete')}</ClassicButton>
              </ClassicToolbar>
              {st.listError && (
                <p role="alert" className="text-xs text-red-700">{t('Update failed: {{message}}', { message: st.listError })}</p>
              )}
              <QueryState
                isLoading={st.isLoading}
                isError={st.isError}
                error={st.error}
                onRetry={st.refetch}
                empty={st.rows.length === 0}
                emptyMessage={t('No matching records found')}
              >
                <ClassicTable>
                  <thead>
                    <tr>
                      <th className={classicTh}>{t('Id')}</th>
                      <th className={classicTh}>{t('Name')}</th>
                      <th className={classicTh}>{t('Path')}</th>
                      <th className={classicTh}>{t('Type')}</th>
                      <th className={classicTh}>{t('Scheme')}</th>
                      <th className={classicTh}>{t('Server')}</th>
                      <th className={classicTh}>{t('Disk Space')}</th>
                      <th className={classicTh}>{t('Free')}</th>
                      <th className={classicTh}>{t('Events')}</th>
                      <th className={classicTh}>{t('Mark')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {st.rows.map(({ storage, serverName, usage, eventCount }) => (
                      <tr key={storage.id}>
                        <td className={clsx(classicTd, 'font-mono text-xs')}>{storage.id}</td>
                        <td className={classicTd}>
                          {canEdit ? (
                            <button type="button" onClick={() => st.openEdit(storage)} className={classicLink}>
                              {storage.name}
                            </button>
                          ) : storage.name}
                        </td>
                        <td className={clsx(classicTd, 'font-mono text-xs')}>{storage.path}</td>
                        <td className={clsx(classicTd, 'text-xs')}>{storage.type}</td>
                        <td className={clsx(classicTd, 'text-xs')}>{storage.scheme || '\u2014'}</td>
                        {/* `$Storage->Server()->Name()`: blank for an area on no server,
                            and for an id that names no server. */}
                        <td className={clsx(classicTd, 'text-xs')} data-testid="storage-server">
                          {serverName ?? ''}
                        </td>
                        {/* `_options_storage.php:47-52`: "64% 152.63GB of 235.67GB". */}
                        <td className={clsx(classicTd, 'text-xs whitespace-nowrap')} data-testid="storage-disk-space">
                          {storageDiskSpaceText(usage, t)}
                        </td>
                        {/* `_options_storage.php:54-58` (#8221): blank without a total. */}
                        <td className={clsx(classicTd, 'text-xs whitespace-nowrap')} data-testid="storage-free">
                          {usage.freeBytes == null ? '' : humanFilesize(usage.freeBytes)}
                        </td>
                        <td className={clsx(classicTd, 'text-xs')}>
                          <Link to="/events" search={{ storage: storage.id }} className={classicLink}>
                            {eventCount == null
                              ? t('Events')
                              : t('{{count}} using {{size}}', { count: eventCount, size: humanFilesize(storage.disk_space ?? 0) })}
                          </Link>
                        </td>
                        <td className={classicTd}>
                          <input
                            type="checkbox"
                            checked={st.marked.has(storage.id)}
                            onChange={() => st.toggleMark(storage.id)}
                            disabled={!canEdit || st.isProtected(storage) || (eventCount ?? 0) > 0}
                            // `_options_storage.php:68`: the events reason comes first.
                            title={
                              (eventCount ?? 0) > 0
                                ? t("Can't delete as long as there are events stored here.")
                                : st.isProtected(storage)
                                  ? t('The Default storage area cannot be deleted')
                                  : undefined
                            }
                            aria-label={t('Mark {{name}}', { name: storage.name })}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </ClassicTable>
              </QueryState>
              {st.totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-zinc-600">
                  <span>{t('Page {{page}} of {{total}} ({{count}} total)', { page: st.page, total: st.totalPages, count: st.total })}</span>
                  <span className="flex items-center gap-2">
                    <ClassicButton onClick={st.prevPage} disabled={st.page === 1}>{t('Prev')}</ClassicButton>
                    <ClassicButton onClick={st.nextPage} disabled={st.page === st.totalPages}>{t('Next')}</ClassicButton>
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <Modal
        isOpen={st.modalOpen}
        onClose={st.closeModal}
        title={t('Storage - {{name}}', { name: editingStorage ? editingStorage.name : t('New Storage') })}
      >
        {/* Legacy `ajax/modals/storage.php`, row for row: Name, Path, Url,
            Server, Type, Scheme, then Do Deletes and Enabled as Yes/No radios. */}
        <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center text-sm">
          <label htmlFor="cst-name" className="text-end font-semibold text-zinc-800">{t('Name')}</label>
          <input id="cst-name" value={formData.name} onChange={(e) => st.setField('name', e.target.value)} className={input} placeholder={t('Storage name')} />
          <label htmlFor="cst-path" className="text-end font-semibold text-zinc-800">{t('Path')}</label>
          <input id="cst-path" value={formData.path} onChange={(e) => st.setField('path', e.target.value)} className={clsx(input, 'font-mono')} placeholder="/var/cache/zoneminder/events" />
          <label htmlFor="cst-url" className="text-end font-semibold text-zinc-800">{t('Url')}</label>
          <input id="cst-url" value={formData.url} onChange={(e) => st.setField('url', e.target.value)} className={clsx(input, 'font-mono')} />
          <label htmlFor="cst-server" className="text-end font-semibold text-zinc-800">{t('Server')}</label>
          <select
            id="cst-server"
            value={formData.server_id ?? ''}
            onChange={(e) => st.setField('server_id', e.target.value === '' ? null : Number(e.target.value))}
            className={input}
          >
            <option value="">{t('Remote / No Specific Server')}</option>
            {st.servers.map((srv) => <option key={srv.id} value={srv.id}>{srv.name}</option>)}
          </select>
          <label htmlFor="cst-type" className="text-end font-semibold text-zinc-800">{t('Type')}</label>
          <select id="cst-type" value={formData.type} onChange={(e) => st.setField('type', e.target.value)} className={input}>
            {STORAGE_TYPES.map((type) => <option key={type} value={type}>{type === 'local' ? t('Local') : type}</option>)}
          </select>
          <label htmlFor="cst-scheme" className="text-end font-semibold text-zinc-800">{t('Scheme')}</label>
          <select id="cst-scheme" value={formData.scheme} onChange={(e) => st.setField('scheme', e.target.value)} className={input}>
            {STORAGE_SCHEMES.map((scheme) => <option key={scheme} value={scheme}>{scheme}</option>)}
          </select>
          {/* Only `CreateStorageRequest` carries DoDelete, so an edit shows the
              stored value and says why it is fixed rather than pretending to save it. */}
          <span id="cst-dodelete" className="text-end font-semibold text-zinc-800">{t('Do Deletes')}</span>
          <span className="justify-self-start">
            <YesNoRadios
              name="cst-dodelete"
              labelledBy="cst-dodelete"
              value={formData.do_delete}
              onChange={(v) => { if (v !== formData.do_delete) st.toggleFormDoDelete(); }}
            />
          </span>
          <span id="cst-enabled" className="text-end font-semibold text-zinc-800">{t('Enabled')}</span>
          <YesNoRadios
            name="cst-enabled"
            labelledBy="cst-enabled"
            value={formData.enabled}
            onChange={(v) => { if (v !== formData.enabled) st.toggleFormEnabled(); }}
          />
        </div>
        {st.saveError && <p role="alert" className="mt-2 text-xs text-red-700">{t('Save failed: {{message}}', { message: st.saveError })}</p>}
        <div className="flex items-center justify-end gap-2 pt-4">
          <ClassicButton tone="primary" onClick={st.submitForm} disabled={st.submitDisabled}>{t('Save')}</ClassicButton>
          <ClassicButton onClick={st.closeModal}>{t('Cancel')}</ClassicButton>
        </div>
      </Modal>

      {deleteTarget && st.deleteBlocked ? (
        <Modal isOpen onClose={st.clearDeleteTarget} title={t('Delete Storage')}>
          <p className="text-sm text-text-secondary">
            {t('"{{name}}" still holds {{count}} event. Move or delete those events before removing the storage area.', {
              name: deleteTarget.name, count: st.deleteUsage.count ?? 0,
            })}
          </p>
          <div className="flex justify-end pt-6">
            <button type="button" onClick={st.clearDeleteTarget} className="px-3 py-1.5 text-xs rounded border border-border-subtle text-text-muted hover:bg-surface">{t('OK')}</button>
          </div>
        </Modal>
      ) : (
        <ConfirmDialog
          isOpen={!!deleteTarget}
          onClose={st.clearDeleteTarget}
          onConfirm={st.confirmDelete}
          title={t('Delete Storage')}
          message={
            st.deleteUsage.loading
              ? t('Counting events on "{{name}}"…', { name: deleteTarget?.name })
              : st.deleteUsage.error
                ? t('Could not count events on "{{name}}" ({{message}}). Delete anyway? This cannot be undone.', { name: deleteTarget?.name, message: st.deleteUsage.error })
                : t('No events reference "{{name}}". Delete it? This cannot be undone.', { name: deleteTarget?.name })
          }
          confirmText={t('Delete')}
          variant="danger"
          isLoading={st.isDeleting || st.deleteUsage.loading}
        />
      )}
    </AppShell>
  );
}

/** Legacy's Yes / No radio pair (`ajax/modals/storage.php:85-97`). */
function YesNoRadios({ name, labelledBy, value, onChange, disabled }: {
  name: string;
  labelledBy: string;
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <span role="radiogroup" aria-labelledby={labelledBy} className="inline-flex items-center gap-3 justify-self-start">
      {[1, 0].map((v) => (
        <label key={v} className="inline-flex items-center gap-1">
          <input type="radio" name={name} checked={value === v} disabled={disabled} onChange={() => onChange(v)} />
          {v === 1 ? t('Yes') : t('No')}
        </label>
      ))}
    </span>
  );
}
