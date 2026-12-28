import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/common/Modal';
import { GROUPS, type PluginInfo } from './plugins';

/** Every kind of stage the server's zm-next offers, by what it is for. */
export function AddStageDialog({ isOpen, onClose, infos, onAdd }: {
  isOpen: boolean;
  onClose: () => void;
  infos: ReadonlyMap<string, PluginInfo>;
  onAdd: (kind: string) => void;
}) {
  const { t } = useTranslation();
  const titles: Record<string, string> = {
    detect: t('Detect'), track: t('Track'), understand: t('Understand'), output: t('Send out'), motion: t('Motion'), video: t('Video'), other: t('Other'),
  };
  const offered = [...infos.values()].filter((i) => i.offered);
  const groups = [...new Set<string>([...GROUPS, ...offered.map((i) => i.group)])]
    .map((g) => ({ g, items: offered.filter((i) => i.group === g) }))
    .filter(({ items }) => items.length > 0);
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Add a stage')} size="wide">
      <div className="space-y-4 max-h-[70vh] overflow-y-auto">
        {groups.map(({ g, items }) => (
          <section key={g} aria-label={titles[g] ?? g}>
            <h3 className="text-label font-medium text-fg-muted pb-1 border-b border-border-subtle">{titles[g] ?? g}</h3>
            <ul>
              {items.map((i) => (
                <li key={i.kind}>
                  <button type="button" onClick={() => onAdd(i.kind)} className="w-full text-start px-2 py-2 rounded hover:bg-surface-2">
                    <span className="block text-sm text-fg">{t(i.label)}</span>
                    {i.summary && <span className="block text-xs text-fg-dim">{t(i.summary)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
