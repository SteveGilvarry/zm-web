/**
 * The classic Back button's enable test. Legacy greys Back when
 * `document.referrer` is empty, which an SPA leaves empty however deep you
 * navigate, so the hook asks the router as well. These run a real memory
 * router so "after a navigation" means an actual router navigation.
 */
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import {
  RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter,
} from '@tanstack/react-router';
import { useCanGoBack } from './useCanGoBack';

function Probe() {
  return createElement('output', { 'aria-label': 'can go back' }, String(useCanGoBack()));
}

function renderAt(path: string) {
  const rootRoute = createRootRoute({ component: Probe });
  const routes = ['/events', '/logs'].map((p) => createRoute({ getParentRoute: () => rootRoute, path: p }));
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(createElement(RouterProvider, { router }));
  return router;
}

const value = async () => (await screen.findByLabelText('can go back')).textContent;

function setReferrer(r: string) {
  Object.defineProperty(document, 'referrer', { value: r, configurable: true });
}

function setHistoryLength(n: number) {
  Object.defineProperty(window.history, 'length', { value: n, configurable: true });
}

afterEach(() => {
  setReferrer('');
  setHistoryLength(1);
});

describe('useCanGoBack', () => {
  it('is false on the first page a tab loads with no referrer', async () => {
    renderAt('/events');
    expect(await value()).toBe('false');
  });

  it('stays false on a direct load even when the tab has other history', async () => {
    // A typed URL in a tab that was on about:blank or another site first:
    // `history.length` counts those entries, but legacy greys Back because
    // the referrer is empty, and Back would leave the app.
    setHistoryLength(2);
    renderAt('/events');
    expect(await value()).toBe('false');
  });

  it('is true after an in-app navigation, where document.referrer stays empty', async () => {
    const router = renderAt('/events');
    expect(await value()).toBe('false');
    await act(() => router.navigate({ to: '/logs' }));
    expect(await value()).toBe('true');
    await act(async () => { router.history.back(); });
    expect(await value()).toBe('false');
  });

  it('is true on a load that has a referrer, as legacy is', async () => {
    setReferrer('http://192.0.2.1/zm/');
    renderAt('/events');
    expect(await value()).toBe('true');
  });
});
