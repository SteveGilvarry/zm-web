import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/common/Modal';
import type { Obstacle } from './notes';
import { obstacleText } from './obstacleText';
import { GROUPS, type PluginInfo } from './plugins';

/** Every kind of stage the server's zm-next offers, by what it is for. Those that can't work here come last, with the reason. */
export function AddStageDialog({ isOpen, onClose, infos, obstacles, onAdd }: {
  isOpen: boolean;
  onClose: () => void;
  infos: ReadonlyMap<string, PluginInfo>;
  obstacles: (info: PluginInfo) => Obstacle[];
  onAdd: (kind: string) => void;
}) {
  const { t } = useTranslation();
  const titles: Record<string, string> = {
    detect: t('Detect'), track: t('Track'), understand: t('Understand'), output: t('Send out'), motion: t('Motion'), video: t('Video'), other: t('Other'),
  };
  const offered = [...infos.values()].filter((i) => i.offered);
  const usable = offered.filter((i) => obstacles(i).length === 0);
  const others = offered.filter((i) => obstacles(i).length > 0);
  const groups = [...new Set<string>([...GROUPS, ...usable.map((i) => i.group)])]
    .map((g) => ({ g, items: usable.filter((i) => i.group === g) }))
    .filter(({ items }) => items.length > 0);
  const heading = 'text-sm font-medium text-fg-muted pb-1 border-b border-border-subtle';
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Add a stage')} size="wide">
      <div className="space-y-4 max-h-[70vh] overflow-y-auto">
        {groups.map(({ g, items }) => (
          <section key={g} aria-label={titles[g] ?? g}>
            <h3 className={heading}>{titles[g] ?? g}</h3>
            <ul>
              {items.map((i) => (
                <li key={i.kind}>
                  <button type="button" onClick={() => onAdd(i.kind)} className="w-full text-start px-2 py-2 rounded hover:bg-surface-2">
                    <span className="block text-sm text-fg">{t(i.label)}</span>
                    {i.summary && <span className="block text-sm text-fg-muted">{t(i.summary)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {others.length > 0 && (
          <section aria-label={t("Can't be used on this server")}>
            <h3 className={heading}>{t("Can't be used on this server")}</h3>
            <ul>
              {others.map((i) => (
                <li key={i.kind} className="px-2 py-2">
                  <span className="block text-sm text-fg-muted">{t(i.label)}</span>
                  {obstacles(i).map((o) => <span key={o} className="block text-sm text-fg-muted">{obstacleText(o, t)}</span>)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
