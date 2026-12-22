import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { MobileAppQr } from './MobileAppQr';

// The SVG carries the text it encoded, so the test reads the payload back
// from the image instead of decoding a QR.
vi.mock('qrcode', () => ({
  toString: vi.fn(async (text: string) => `<svg data-text="${text.replace(/"/g, '&quot;')}"></svg>`),
}));

vi.mock('@/features/config/useZmConfig', () => ({
  useZmConfig: (name: string, fallback: unknown) => (name === 'ZM_WEB_TITLE' ? 'Back Yard' : fallback),
}));

function payloadOf(img: HTMLImageElement): Record<string, string> {
  const svg = decodeURIComponent(img.src.replace('data:image/svg+xml;utf8,', ''));
  const text = /data-text="([^"]*)"/.exec(svg)![1].replace(/&quot;/g, '"');
  return JSON.parse(text);
}

function setup() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <MobileAppQr username="steve" />
    </QueryClientProvider>,
  );
}

describe('MobileAppQr', () => {
  it('renders the profile QR for the user, named after ZM_WEB_TITLE', async () => {
    setup();
    const img = await screen.findByRole('img', { name: /scan this qr code with the zmng app/i });
    expect(payloadOf(img as HTMLImageElement)).toEqual({
      n: 'Back Yard',
      p: window.location.origin,
      u: 'steve',
    });
    expect(screen.getByText('zmNg Mobile App QR Code')).toBeInTheDocument();
  });

  it('puts a typed password in the code and nowhere else', async () => {
    const user = userEvent.setup();
    setup();
    const input = screen.getByLabelText('Password');
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).not.toHaveAttribute('name');

    await user.type(input, 's3cret');
    const qr = await screen.findByRole('img');
    await waitFor(() => expect(payloadOf(qr as HTMLImageElement).pw).toBe('s3cret'));
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(stored).not.toContain('s3cret');

    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');

    await user.clear(input);
    await waitFor(() => expect(payloadOf(qr as HTMLImageElement)).not.toHaveProperty('pw'));
  });
});
