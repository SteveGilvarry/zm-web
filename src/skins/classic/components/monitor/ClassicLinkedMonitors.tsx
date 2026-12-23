import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getMonitors } from '@/api/monitors';
import type { FieldValue } from '@/features/monitors/editor/fields';
import { addLink, bracketOptions, linkParts, setLinkPart } from '@/features/monitors/editor/linkExpression';

/**
 * Legacy Linked Monitors (`monitor.php:1232`, `MonitorLinkExpression.js`):
 * the expression box, the same expression as a row of selects (link,
 * and/or, brackets once there are three links) and "Add MonitorLink".
 *
 * Legacy's monitor page never fills its zone list, so it offers only
 * "<name> : All Zones"; a zone link typed or stored as `3:4` is kept as an
 * option of its own, as `setSelectValue` does.
 */
export function ClassicLinkedMonitors({ selfId, label, value, onChange, inputClass }: {
  selfId: number | null;
  label: string;
  value: FieldValue;
  onChange: (v: FieldValue) => void;
  inputClass: string;
}) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['monitors', { page_size: 500 }],
    queryFn: () => getMonitors({ page: 1, page_size: 500 }),
    staleTime: 60_000,
  });
  const expr = value == null ? '' : String(value);
  const set = (next: string) => onChange(next.trim() === '' ? null : next);
  const parts = linkParts(expr);
  const links = (q.data?.items ?? [])
    .filter((m) => m.id !== selfId)
    .map((m) => ({ value: String(m.id), label: t('{{name}} : All Zones', { name: m.name }) }));
  const name = (what: string, i: number) => t('Link part {{n}}: {{what}}', { n: i + 1, what });

  return (
    <div>
      <input type="text" maxLength={255} aria-label={label} value={expr} onChange={(e) => set(e.target.value)} className={inputClass} />
      <div className="flex flex-wrap">
        {parts.map((part, i) => {
          const change = (e: { target: { value: string } }) => set(setLinkPart(parts, i, e.target.value));
          if (part.kind === 'link') {
            return (
              <select key={i} className={inputClass} value={part.value} onChange={change} aria-label={name(t('monitor'), i)}>
                {links.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                {!links.some((l) => l.value === part.value) && <option value={part.value}>{part.value}</option>}
              </select>
            );
          }
          if (part.kind === 'op') {
            return (
              <select key={i} className={inputClass} value={part.value === '&' ? '&' : '|'} onChange={change} aria-label={name(t('operator'), i)}>
                <option value="|">{t('or')}</option>
                <option value="&">{t('and')}</option>
              </select>
            );
          }
          return (
            <select key={i} className={inputClass} value={part.value} onChange={change} aria-label={name(t('bracket'), i)}>
              {bracketOptions(part, parts).map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          );
        })}
      </div>
      <select className={inputClass} value="" onChange={(e) => { if (e.target.value) set(addLink(expr, e.target.value)); }} aria-label={t('Add MonitorLink')}>
        <option value="">{t('Add MonitorLink')}</option>
        {links.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
      </select>
    </div>
  );
}
