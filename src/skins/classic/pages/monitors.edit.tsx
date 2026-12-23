import { Fragment, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { useMonitorsEditPage, type BulkField } from '@/features/monitors/useMonitorsEditPage';
import { useSiteTitle } from '@/features/settings/useSiteTitle';
import type { PagePropsMap } from '@/skins/types';
import { ClassicButton } from '../components/Button';
import { ClassicPage } from '../components/Page';
import { ClassicSelect } from '../components/Select';

function FieldRow({ field, onChange }: { field: BulkField; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5">
        <ClassicSelect label={field.label} value={field.value} options={field.options} onChange={onChange} />
        {field.help && (
          <button
            type="button"
            onClick={() => setHelpOpen((o) => !o)}
            aria-expanded={helpOpen}
            aria-label={t('Help for {{field}}', { field: field.label })}
            className="text-sm text-[#337ab7] hover:underline"
          >
            (?)
          </button>
        )}
      </div>
      {helpOpen && <p className="max-w-2xl text-sm text-zinc-600">{field.help}</p>}
    </div>
  );
}

/**
 * Edit with several monitors ticked, classic skin (`views/monitors.php`):
 * the monitors by name, one select per setting, Save and Cancel.
 */
export default function ClassicMonitorsEditPage({ monitorIds }: PagePropsMap['monitors.edit']) {
  const { t } = useTranslation();
  const e = useMonitorsEditPage(monitorIds, { returnTo: '/' });
  useSiteTitle(t('Monitors'));

  if (!e.isAuthenticated) return null;

  return (
    <AppShell title={t('Monitors')}>
      <ClassicPage>
        <h1 className="mb-2 text-2xl">{t('Monitors')}</h1>
        <RequirePerm feature="monitors" level="Edit" fallback="message">
          <QueryState
            isLoading={e.isLoading}
            isError={e.isError}
            error={e.error}
            onRetry={e.refetch}
            empty={e.monitors.length === 0}
            emptyMessage={t('None of these monitors exist any more.')}
          >
            <p className="text-sm">{t('The following monitors will have these settings updated when you click Save:')}</p>
            <p className="my-3 text-sm">
              {e.monitors.map((m, i) => (
                <Fragment key={m.id}>
                  {i > 0 && ', '}
                  <Link
                    to="/monitors/$monitorId"
                    params={{ monitorId: String(m.id) }}
                    search={{ edit: true }}
                    className="text-[#337ab7] underline"
                  >
                    {`${m.id} ${m.name}`}
                  </Link>
                </Fragment>
              ))}
            </p>
            <form
              className="space-y-3"
              onSubmit={(ev) => {
                ev.preventDefault();
                e.save();
              }}
            >
              {e.fields.map((f) => <FieldRow key={f.key} field={f} onChange={(v) => e.setField(f.key, v)} />)}
              {e.failures.length > 0 && (
                <div role="alert" className="text-sm text-[#a94442]">
                  <p>{t('These monitors were not updated:')}</p>
                  <ul className="list-disc ps-5">
                    {e.failures.map((f) => <li key={f.id}>{`${f.id} ${f.name}: ${f.reason}`}</li>)}
                  </ul>
                </div>
              )}
              <div className="flex gap-2">
                <ClassicButton type="submit" tone="primary" disabled={e.isSaving}>{t('Save')}</ClassicButton>
                <ClassicButton onClick={e.cancel} disabled={e.isSaving}>{t('Cancel')}</ClassicButton>
              </div>
            </form>
          </QueryState>
        </RequirePerm>
      </ClassicPage>
    </AppShell>
  );
}
