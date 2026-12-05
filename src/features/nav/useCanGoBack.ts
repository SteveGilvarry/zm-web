import { useCanGoBack as useRouterCanGoBack } from '@tanstack/react-router';

/**
 * Whether the classic Back button has anywhere to go.
 *
 * Legacy greys `#backBtn` on `!document.referrer.length` (`views/js/watch.js`,
 * `views/js/event.js`, `views/js/monitor.js`). Every legacy view is a full
 * page load, so the referrer is the page you came from. In an SPA it is not:
 * in-app navigation leaves `document.referrer` at whatever loaded the tab,
 * which for a bookmark or a typed URL is the empty string.
 *
 * So Back is live when the router has an entry of ours behind this one (its
 * history index is above 0), or when the load itself had a referrer, which is
 * legacy's own rule. `history.length` is deliberately not used: it counts
 * entries from other sites and `about:blank`, so a typed URL in a used tab
 * looked like it had somewhere to go and Back left the app.
 */
export function useCanGoBack(): boolean {
  const routerCanGoBack = useRouterCanGoBack();
  return routerCanGoBack || (typeof document !== 'undefined' && document.referrer.length > 0);
}
