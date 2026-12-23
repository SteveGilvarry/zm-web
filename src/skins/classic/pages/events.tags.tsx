import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, RefreshCw, Save, Trash2 } from 'lucide-react';

import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { TAG_NAME_MAX, useEventTagsPage } from '@/features/events/useEventTagsPage';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import {
  ClassicButton, ClassicPageTitle, ClassicTable, ClassicTbody, ClassicTd, ClassicTh, ClassicThead,
} from '../components/events/primitives';
import { classicInput } from '../components/events/styles';

/**
 * Legacy `?view=tags`, classic skin (`views/tags.php`): heading, Back and
 * Refresh, then Name / Events / buttons. A refusal is an `alert`, as there.
 */
export default function ClassicEventTagsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Manage Tags'));
  const s = useEventTagsPage((message) => alert(message));
  const canGoBack = useCanGoBack();

  if (!s.isAuthenticated) return null;

  return (
    <AppShell title={t('Manage Tags')}>
      <main className="flex-1 overflow-auto bg-white text-zinc-900 px-4 py-2 space-y-3">
        <ClassicPageTitle>{t('Manage Tags')}</ClassicPageTitle>
        <div className="flex items-center gap-1.5">
          <ClassicButton onClick={() => window.history.back()} disabled={!canGoBack} title={t('Back')} aria-label={t('Back')}>
            <ArrowLeft size={14} className="rtl:-scale-x-100" />
          </ClassicButton>
          <ClassicButton onClick={s.refetch} title={t('Refresh')} aria-label={t('Refresh')}>
            <RefreshCw size={14} />
          </ClassicButton>
        </div>
        <QueryState isLoading={s.isLoading} isError={!!s.error} error={s.error} onRetry={s.refetch}>
          <ClassicTable>
            <ClassicThead>
              <tr>
                <ClassicTh>{t('Name')}</ClassicTh>
                <ClassicTh>{t('Events')}</ClassicTh>
                <ClassicTh><span className="sr-only">{t('Actions')}</span></ClassicTh>
              </tr>
            </ClassicThead>
            <ClassicTbody>
              {s.tags.map((tag) => {
                const count = tag.event_count ?? 0;
                return (
                  <tr key={tag.id}>
                    <ClassicTd>
                      {s.canEdit ? (
                        <input
                          type="text"
                          maxLength={TAG_NAME_MAX}
                          value={s.nameOf(tag)}
                          onChange={(e) => s.setName(tag, e.target.value)}
                          aria-label={t('Name of tag {{name}}', { name: tag.name })}
                          className={`${classicInput} w-full`}
                        />
                      ) : tag.name}
                    </ClassicTd>
                    <ClassicTd>
                      {count > 0 ? (
                        <Link
                          to="/events"
                          search={{ tag: tag.id }}
                          aria-label={t('{{count}} events tagged {{name}}', { count, name: tag.name })}
                          className="text-[#337ab7] underline"
                        >
                          {count}
                        </Link>
                      ) : count}
                    </ClassicTd>
                    <ClassicTd>
                      {s.canEdit && (
                        <span className="inline-flex gap-1.5">
                          <ClassicButton onClick={() => s.save(tag)} disabled={s.pending} title={t('Save')} aria-label={t('Save tag {{name}}', { name: tag.name })}>
                            <Save size={14} />
                          </ClassicButton>
                          {/* Only a tag on no event can be deleted. */}
                          {s.canDelete(tag) && (
                            <ClassicButton tone="danger" onClick={() => s.remove(tag)} disabled={s.pending} title={t('Delete')} aria-label={t('Delete tag {{name}}', { name: tag.name })}>
                              <Trash2 size={14} />
                            </ClassicButton>
                          )}
                        </span>
                      )}
                    </ClassicTd>
                  </tr>
                );
              })}
            </ClassicTbody>
          </ClassicTable>
        </QueryState>
      </main>
    </AppShell>
  );
}
