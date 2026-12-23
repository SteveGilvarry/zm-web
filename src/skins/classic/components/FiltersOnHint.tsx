import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { classicLinkClass } from './Table';

interface ClassicFiltersOnHintProps {
  /** Filters set but out of sight; nothing is drawn at 0. */
  count: number;
  onShow: () => void;
  /** `dark` on the blue-grey header band. */
  tone?: 'light' | 'dark';
  className?: string;
}

/**
 * "2 filters on", drawn where a page has folded its monitor filters away.
 * They outlast the session, so without it a camera left out of the page
 * looks like a camera that is missing. Pressing it opens the filters.
 */
export function ClassicFiltersOnHint({ count, onShow, tone = 'light', className }: ClassicFiltersOnHintProps) {
  const { t } = useTranslation();
  if (count === 0) return null;
  return (
    <button
      type="button"
      onClick={onShow}
      className={clsx(tone === 'dark' ? 'text-white underline' : classicLinkClass, 'text-sm', className)}
    >
      {t('{{count}} filter on', { count })}
    </button>
  );
}
