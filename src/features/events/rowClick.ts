import type { MouseEvent } from 'react';

/** What inside a row keeps its own click: legacy's control list (events.js:375). */
const ROW_CONTROLS = 'a, button, input, select, textarea, label';

function onControl(ev: MouseEvent): boolean {
  return !!(ev.target as HTMLElement | null)?.closest?.(ROW_CONTROLS);
}

/**
 * A list row's mouse handlers: a click on the row itself toggles its
 * selection (bootstrap-table's `data-click-to-select`), and a double-click
 * opens the event (legacy `dbl-click-row`, #8197). The second click of a
 * double-click is skipped, so the row is selected once rather than selected
 * and unselected, which would flash the bulk bar. Clicks on a link or a
 * control in the row are left to that control.
 */
export function rowClickHandlers(onToggle: () => void, onOpen?: () => void) {
  return {
    onClick: (ev: MouseEvent) => {
      if (onControl(ev)) return;
      if (onOpen && ev.detail > 1) return;
      onToggle();
    },
    onDoubleClick: onOpen
      ? (ev: MouseEvent) => {
        if (onControl(ev)) return;
        onOpen();
      }
      : undefined,
  };
}
