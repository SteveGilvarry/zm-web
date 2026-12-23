import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, RefreshCw, Save, Trash2 } from 'lucide-react';

import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { useToast } from '@/components/common/toastStore';
import { TAG_NAME_MAX, useEventTagsPage } from '@/features/events/useEventTagsPage';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

const iconBtn = 'p-1.5 rounded text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

/** Manage Tags, modern skin: rename in place, delete what no event uses. */
export default function EventTagsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Manage Tags'));
  const toast = useToast();
  const s = useEventTagsPage(toast.error);

  if (!s.isAuthenticated) return null;

  return (
    <AppShell title={t('Manage Tags')}>
      <main className="flex-1 min-h-0 flex flex-col">
        <div className="flex items-center gap-3 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface">
          <Link to="/events" className="inline-flex items-center gap-1.5 text-xs text-fg-dim hover:text-fg transition-colors">
            <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
            {t('Events')}
          </Link>
          <span className="ms-auto text-xs text-fg-dim">{t('{{count}} total', { count: s.tags.length })}</span>
          <button type="button" onClick={s.refetch} aria-label={t('Refresh')} title={t('Refresh')} className={iconBtn}>
            <RefreshCw className="w-4 h-4" aria-hidden />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-3">
          <QueryState
            isLoading={s.isLoading}
            isError={!!s.error}
            error={s.error}
            onRetry={s.refetch}
            empty={s.tags.length === 0}
            emptyMessage={t('No tags yet. Add one from an event.')}
          >
            <table className="w-full max-w-2xl text-sm text-fg">
              <thead>
                <tr className="border-b border-border-subtle text-xs text-fg-dim">
                  <th className="px-2 py-1.5 text-start font-medium">{t('Name')}</th>
                  <th className="px-2 py-1.5 text-end font-medium">{t('Events')}</th>
                  <th className="px-2 py-1.5"><span className="sr-only">{t('Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {s.tags.map((tag) => {
                  const count = tag.event_count ?? 0;
                  return (
                    <tr key={tag.id} className="border-b border-border-subtle hover:bg-surface-2">
                      <td className="px-2 py-1">
                        {s.canEdit ? (
                          <input
                            type="text"
                            maxLength={TAG_NAME_MAX}
                            value={s.nameOf(tag)}
                            onChange={(e) => s.setName(tag, e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && s.isDirty(tag)) s.save(tag); }}
                            aria-label={t('Name of tag {{name}}', { name: tag.name })}
                            className={clsx(
                              'w-full px-2 py-1 rounded border bg-surface text-fg transition-colors',
                              'focus:outline-none focus:border-accent',
                              s.isDirty(tag) ? 'border-accent/50' : 'border-border-subtle',
                            )}
                          />
                        ) : tag.name}
                      </td>
                      <td className="px-2 py-1 text-end font-mono tabular-nums">
                        {count > 0 ? (
                          <Link
                            to="/events"
                            search={{ tag: tag.id }}
                            aria-label={t('{{count}} events tagged {{name}}', { count, name: tag.name })}
                            className="text-accent hover:underline"
                          >
                            {count}
                          </Link>
                        ) : count}
                      </td>
                      <td className="px-2 py-1 w-24">
                        {s.canEdit && (
                          <span className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => s.save(tag)}
                              disabled={s.pending || !s.isDirty(tag)}
                              title={t('Save')}
                              aria-label={t('Save tag {{name}}', { name: tag.name })}
                              className={iconBtn}
                            >
                              <Save className="w-4 h-4" aria-hidden />
                            </button>
                            {s.canDelete(tag) && (
                              <button
                                type="button"
                                onClick={() => s.remove(tag)}
                                disabled={s.pending}
                                title={t('Delete')}
                                aria-label={t('Delete tag {{name}}', { name: tag.name })}
                                className={clsx(iconBtn, 'hover:text-danger')}
                              >
                                <Trash2 className="w-4 h-4" aria-hidden />
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </QueryState>
        </div>
      </main>
    </AppShell>
  );
}
