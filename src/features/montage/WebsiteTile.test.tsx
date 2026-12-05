/**
 * WebSite monitors: legacy embeds the configured URL instead of a stream
 * (`Monitor::getStreamHTML` → `getWebSiteUrl`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { Monitor } from '@/types';
import { WebsiteTile } from './WebsiteTile';
import { isWebsiteMonitor } from './websiteMonitor';

const monitor = (): Monitor => ({
  id: 9, name: 'Weather', type: 'WebSite', path: 'https://example.test/wx',
  width: 1920, height: 1080, orientation: 'ROTATE_0',
} as unknown as Monitor);

describe('isWebsiteMonitor', () => {
  it('is true only for the WebSite type', () => {
    expect(isWebsiteMonitor({ type: 'WebSite' })).toBe(true);
    expect(isWebsiteMonitor({ type: 'Ffmpeg' })).toBe(false);
  });
});

describe('WebsiteTile', () => {
  it('embeds the monitor path in a titled iframe', () => {
    renderWithProviders(<WebsiteTile monitor={monitor()} />);
    const frame = screen.getByTestId('website-tile-9');
    expect(frame).toHaveAttribute('src', 'https://example.test/wx');
    expect(frame).toHaveAttribute('title', 'Weather');
    expect(frame.tagName).toBe('IFRAME');
  });

  it('says so when no site is configured', () => {
    renderWithProviders(<WebsiteTile monitor={{ ...monitor(), path: '' } as Monitor} />);
    expect(screen.queryByTestId('website-tile-9')).toBeNull();
    expect(screen.getByText('No web site configured for this monitor.')).toBeInTheDocument();
  });
});

describe('WebsiteTile reload', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('reloads the page on the monitor Refresh interval (legacy reloadWebSite)', () => {
    vi.useFakeTimers();
    renderWithProviders(<WebsiteTile monitor={{ ...monitor(), refresh: 30 } as Monitor} />);
    const first = screen.getByTestId('website-tile-9');
    act(() => { vi.advanceTimersByTime(30_000); });
    const second = screen.getByTestId('website-tile-9');
    // A new iframe element loads the page again.
    expect(second).not.toBe(first);
    expect(second).toHaveAttribute('src', 'https://example.test/wx');
  });

  it('does not reload while paused', () => {
    vi.useFakeTimers();
    renderWithProviders(<WebsiteTile monitor={{ ...monitor(), refresh: 30 } as Monitor} paused />);
    const first = screen.getByTestId('website-tile-9');
    act(() => { vi.advanceTimersByTime(90_000); });
    expect(screen.getByTestId('website-tile-9')).toBe(first);
  });
});
