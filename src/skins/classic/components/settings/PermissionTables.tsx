import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';

import { permLevelLabel } from '@/features/roles/roleFields';
import type { usePermissionTables } from '@/features/users/usePermissionTables';
import { ClassicTable, classicTd, classicTh } from './primitives';

type Tables = ReturnType<typeof usePermissionTables>;

export const classicFieldset = 'border border-[#dee2e6] px-3 pb-3';
export const classicLegend = 'px-1 text-base';
/** A label cell and its value cell in a form fieldset. */
export const classicRowTh = 'w-1/3 px-2 py-1.5 text-start font-semibold text-sm border-t border-[#dee2e6] align-middle';
export const classicRowTd = 'px-2 py-1.5 border-t border-[#dee2e6]';

/** `html_radio(..., $inve, ...)`: inline Bootstrap form-checks, the label after the input. */
function LevelRadios({ name, label, value, levels, disabled, onChange }: {
  name: string;
  label: string;
  value: string;
  levels: readonly string[];
  disabled: boolean;
  onChange: (level: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-x-3">
      {levels.map((lv) => (
        <div key={lv} className="inline-flex items-center">
          <label htmlFor={`${name}${lv}`} className="inline-flex items-center gap-1">
            <input
              id={`${name}${lv}`}
              type="radio"
              name={name}
              value={lv}
              checked={value === lv}
              disabled={disabled}
              onChange={() => onChange(lv)}
            />
            {lv === 'Inherit' ? t('Inherit') : permLevelLabel(t, lv)}
          </label>
        </div>
      ))}
    </div>
  );
}

function useNotice(p: Tables): string | null {
  const { t } = useTranslation();
  return p.isLoading ? t('Loading…') : p.isError ? t('Could not load permissions.') : null;
}

/** `#GroupPermissions` of `role.php` and `user.php`: only for someone who can edit groups. */
export function ClassicGroupPermissions({ tables: p }: { tables: Tables }) {
  const { t } = useTranslation();
  const notice = useNotice(p);
  const maxDepth = p.groupRows.reduce((m, g) => Math.max(m, g.depth), 0);
  if (!p.showGroups) return null;
  return (
    <fieldset className={classicFieldset}>
      <legend className={classicLegend}>{t('Groups Permissions')}</legend>
      <ClassicTable>
        <thead>
          <tr>
            <th className={classicTh} colSpan={maxDepth + 1}>{t('Name')}</th>
            <th className={classicTh}>{t('Monitors')}</th>
            <th className={classicTh}>{t('Permission')}</th>
          </tr>
        </thead>
        <tbody>
          {notice ? (
            <tr><td colSpan={maxDepth + 3} className={clsx(classicTd, 'text-zinc-500')}>{notice}</td></tr>
          ) : p.groupRows.map((g) => (
            <tr key={g.id}>
              {Array.from({ length: g.depth }, (_, i) => <td key={i} className={classicTd}>&nbsp;</td>)}
              <td className={classicTd} colSpan={maxDepth - g.depth + 1}>{`${g.id} ${g.name}`}</td>
              <td className={classicTd}><small className="text-zinc-500">{g.monitorNames}</small></td>
              <td className={classicTd}>
                <LevelRadios
                  name={`group_permission[${g.id}]`}
                  label={`${g.id} ${g.name}`}
                  value={g.value}
                  levels={p.levels}
                  disabled={p.isError}
                  onChange={(lv) => p.setGroupLevel(g.id, lv)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </ClassicTable>
    </fieldset>
  );
}

/** `#MonitorPermissions`. `user.php` adds the Effective Permission column, `role.php` has none. */
export function ClassicMonitorPermissions({ tables: p, effectiveLevel }: {
  tables: Tables;
  effectiveLevel?: (monitorId: number) => string | null;
}) {
  const { t } = useTranslation();
  const notice = useNotice(p);
  const columns = effectiveLevel ? 4 : 3;
  return (
    <fieldset className={classicFieldset}>
      <legend className={classicLegend}>{t('Monitor Permissions')}</legend>
      <ClassicTable>
        <thead>
          <tr>
            <th className={classicTh}>{t('Id')}</th>
            <th className={classicTh}>{t('Name')}</th>
            <th className={classicTh}>{t('Permission')}</th>
            {effectiveLevel && <th className={classicTh}>{t('Effective Permission')}</th>}
          </tr>
        </thead>
        <tbody>
          {notice ? (
            <tr><td colSpan={columns} className={clsx(classicTd, 'text-zinc-500')}>{notice}</td></tr>
          ) : p.monitorRows.map((m) => (
            <tr key={m.id}>
              <td className={classicTd}>{m.id}</td>
              <td className={classicTd}>{m.name}</td>
              <td className={classicTd}>
                <LevelRadios
                  name={`monitor_permission[${m.id}]`}
                  label={m.name}
                  value={m.value}
                  levels={p.levels}
                  disabled={p.isError}
                  onChange={(lv) => p.setMonitorLevel(m.id, lv)}
                />
              </td>
              {effectiveLevel && <td className={classicTd}>{permLevelLabel(t, effectiveLevel(m.id) ?? '—')}</td>}
            </tr>
          ))}
        </tbody>
      </ClassicTable>
    </fieldset>
  );
}
