/**
 * A daemon component (`zmc_m4`) links to its monitor, as legacy's log table
 * does (`ajax/log.php:491-499`, #8223): to Watch with Stream permission,
 * else to the editor with Monitors Edit, else plain text.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import type { PermFeature, PermLevel } from '@/types';

import { LogComponent } from './LogMessage';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search }: {
    children: ReactNode; to: string; params: Record<string, string>; search?: Record<string, unknown>;
  }) => (
    <a href={to.replace('$monitorId', params.monitorId) + (search?.edit ? '?edit=true' : '')}>{children}</a>
  ),
}));

let granted: Partial<Record<PermFeature, PermLevel>> = {};
const RANK: Record<PermLevel, number> = { None: 0, View: 1, Edit: 2, Create: 3 };
vi.mock('@/features/auth/usePerms', () => ({
  usePerms: () => ({
    can: (f: PermFeature, l: PermLevel) => RANK[granted[f] ?? 'None'] >= RANK[l],
  }),
}));

beforeEach(() => {
  granted = { monitors: 'View', stream: 'View' };
});

describe('LogComponent', () => {
  it('links a capture daemon to the monitor it belongs to', () => {
    render(<LogComponent component="zmc_m4" />);
    expect(screen.getByRole('link', { name: 'zmc_m4' })).toHaveAttribute('href', '/monitors/4');
  });

  it('links zma, zms and zmtrack daemons too', () => {
    render(<><LogComponent component="zma_m2" /><LogComponent component="zms_m3" /><LogComponent component="zmtrack_m9" /></>);
    expect(screen.getByRole('link', { name: 'zma_m2' })).toHaveAttribute('href', '/monitors/2');
    expect(screen.getByRole('link', { name: 'zms_m3' })).toHaveAttribute('href', '/monitors/3');
    expect(screen.getByRole('link', { name: 'zmtrack_m9' })).toHaveAttribute('href', '/monitors/9');
  });

  it('leaves other components as plain text', () => {
    render(<LogComponent component="web_php" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('web_php')).toBeInTheDocument();
  });

  it('links to the monitor editor when the user may edit monitors but not stream', () => {
    granted = { monitors: 'Edit', stream: 'None' };
    render(<LogComponent component="zmc_m4" />);
    expect(screen.getByRole('link', { name: 'zmc_m4' })).toHaveAttribute('href', '/monitors/4?edit=true');
  });

  it('is plain text without permission to view the monitor', () => {
    granted = { monitors: 'None', stream: 'View' };
    render(<LogComponent component="zmc_m4" />);
    expect(screen.queryByRole('link')).toBeNull();
    granted = { monitors: 'View', stream: 'None' };
    render(<LogComponent component="zma_m5" />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
