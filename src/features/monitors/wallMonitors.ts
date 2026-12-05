import { isDeleted, type Monitor } from '@/types';

/**
 * The monitors a filter selection puts in play, in list order: the live list
 * (`GET /monitors`, which never carries soft-deleted rows) narrowed to the
 * survivors, then any soft-deleted survivor. Deleted rows only reach
 * `filtered` through the filter row's Status `Deleted` pick, as in legacy's
 * `monitorStatusFilterSql()` (`_monitor_filters.php`). `filtered === null`
 * means the filter has not reported yet: every live monitor.
 */
function inPlay(all: readonly Monitor[], filtered: readonly Monitor[] | null): Monitor[] {
  if (filtered === null) return [...all];
  const ids = new Set(filtered.map((m) => m.id));
  const live = new Set(all.map((m) => m.id));
  return [
    ...all.filter((m) => ids.has(m.id)),
    ...filtered.filter((m) => isDeleted(m) && !live.has(m.id)),
  ];
}

/**
 * Montage and Cycle. Legacy `montage.php` and `cycle.php` take the filter's
 * monitors and skip every one whose Capturing is None, deleted or not. A
 * soft-deleted monitor is Capturing None in practice, so it never tiles.
 */
export function liveWallMonitors(all: readonly Monitor[], filtered: readonly Monitor[] | null): Monitor[] {
  return inPlay(all, filtered).filter((m) => m.capturing !== 'None');
}

/**
 * Montage Review. Legacy `montagereview.php` gives a cell to every monitor
 * the filter returns except WebSite monitors. Capturing does not matter:
 * a monitor that stopped capturing still has recordings to play. Deleted
 * monitors get a cell only when the filter asks for them (Status `Deleted`).
 */
export function reviewWallMonitors(all: readonly Monitor[], filtered: readonly Monitor[] | null): Monitor[] {
  return inPlay(all, filtered).filter((m) => m.type !== 'WebSite');
}
