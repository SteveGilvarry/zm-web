/**
 * Legacy console `SCAN NETWORK`. The discovery dialog is code-split, so the
 * button must survive the async import and only mount the wizard once the
 * operator asks for it. Each skin draws its own trigger.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import { ScanNetworkButton } from './ScanNetworkButton';

const server = setupServer();
let configReads = 0;
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); configReads = 0; });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function mount() {
  // ZM_PATH_ARP is a build setting in zm.conf, never a Config row, so the
  // button must not wait on the config table for it.
  server.use(http.get('/api/v3/configs', () => {
    configReads += 1;
    return HttpResponse.json({ items: [], total: 0, per_page: 1000, current_page: 1, last_page: 1 });
  }));
  return renderWithProviders(
    <ScanNetworkButton trigger={(open) => <button type="button" onClick={open}>Scan Network</button>} />,
  );
}

describe('ScanNetworkButton', () => {
  it('renders the trigger at once, with no config read, and mounts nothing until clicked', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Scan Network' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(configReads).toBe(0);
  });

  it('opens the discovery wizard on click and closes it again', async () => {
    const user = userEvent.setup();
    mount();

    await user.click(screen.getByRole('button', { name: 'Scan Network' }));
    // Lazy chunk: the dialog appears once the dynamic import resolves.
    const dialog = await screen.findByRole('dialog', { name: 'Scan network for cameras' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Opening the wizard alone probes nothing: the operator drives the scan.
    expect(screen.getByRole('button', { name: 'Scan' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Scan Network' })).toBeInTheDocument();
  });
});
