import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';

import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { QueryState } from '@/components/common/QueryState';
import { Select } from '@/components/common/Select';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { useMonitorsEditPage } from '@/features/monitors/useMonitorsEditPage';
import type { PagePropsMap } from '@/skins/types';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/**
 * Edit with several monitors checked: which monitors, one select per
 * setting, Save. A setting the monitors disagree on reads Unchanged until
 * the operator picks a value.
 */
export default function MonitorsEditPage({ monitorIds }: PagePropsMap['monitors.edit']) {
  const { t } = useTranslation();
  const e = useMonitorsEditPage(monitorIds, { returnTo: '/monitors' });
  useDocumentTitle(t('Edit monitors'));

  if (!e.isAuthenticated) return null;

  return (
    <AppShell title={t('Edit monitors')}>
      <main className="flex-1 p-6 overflow-auto">
        <RequirePerm feature="monitors" level="Edit" fallback="message">
          <QueryState
            isLoading={e.isLoading}
            isError={e.isError}
            error={e.error}
            onRetry={e.refetch}
            empty={e.monitors.length === 0}
            emptyMessage={t('None of these monitors exist any more.')}
          >
            <form
              className="mx-auto w-full max-w-3xl space-y-6"
              onSubmit={(ev) => {
                ev.preventDefault();
                e.save();
              }}
            >
              <section className="space-y-2">
                <h2 className="text-sm font-medium text-fg">
                  {t('Save updates {{count}} monitor', { count: e.monitors.length })}
                </h2>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {e.monitors.map((m) => (
                    <li key={m.id}>
                      <Link
                        to="/monitors/$monitorId"
                        params={{ monitorId: String(m.id) }}
                        search={{ edit: true }}
                        className="text-fg hover:text-accent hover:underline"
                      >
                        <span className="font-mono text-fg-dim">{m.id}</span> {m.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>

              <div className="grid gap-4 sm:grid-cols-2">
                {e.fields.map((f) => (
                  <Select key={f.key} label={f.label} hint={f.help} value={f.value} onChange={(ev) => e.setField(f.key, ev.target.value)}>
                    {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                ))}
              </div>

              {e.failures.length > 0 && (
                <div role="alert" className="rounded border border-danger/30 bg-danger/10 p-2 text-sm text-danger">
                  <p>{t('These monitors were not updated:')}</p>
                  <ul className="list-disc ps-5">
                    {e.failures.map((f) => <li key={f.id}>{`${f.id} ${f.name}: ${f.reason}`}</li>)}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-end gap-3">
                <Button onClick={e.cancel} disabled={e.isSaving}>{t('Cancel')}</Button>
                <Button type="submit" variant="primary" disabled={e.isSaving}>
                  {e.isSaving && <Loader2 size={14} className="animate-spin" aria-hidden />}
                  {t('Save')}
                </Button>
              </div>
            </form>
          </QueryState>
        </RequirePerm>
      </main>
    </AppShell>
  );
}
