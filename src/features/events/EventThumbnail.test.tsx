import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, act } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { EventThumbnail } from './EventThumbnail';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const thumb = (id: number) => screen.getByRole('img', { name: `Thumbnail for event ${id}` });
const hover = (id: number) => {
  fireEvent.mouseEnter(thumb(id));
  act(() => { vi.advanceTimersByTime(260); });
};

describe('EventThumbnail', () => {
  it('opens a large popup that plays the event a quarter of a second after the pointer arrives', () => {
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
    renderWithProviders(<EventThumbnail eventId={12} token="tok" width={48} animate />);

    fireEvent.mouseEnter(thumb(12));
    // Legacy waits 250 ms before the overlay (skin.js:1414).
    act(() => { vi.advanceTimersByTime(240); });
    expect(screen.queryByTestId('event-thumb-popup-12')).toBeNull();

    act(() => { vi.advanceTimersByTime(20); });
    const video = screen.getByTestId('event-thumb-video-12');
    expect(video).toHaveAttribute('src', expect.stringContaining('/events/12/stream/video.mp4'));
    // 60% of the window wide; the thumbnail keeps its place in the row.
    expect(video.parentElement).toHaveStyle({ width: '600px', height: '338px' });
    expect(thumb(12)).toHaveStyle({ width: '48px' });

    // A tall video is held to 70% of the window's height instead.
    Object.defineProperties(video, { videoWidth: { value: 720 }, videoHeight: { value: 1280 } });
    fireEvent.loadedMetadata(video);
    expect(video.parentElement).toHaveStyle({ width: '315px', height: '560px' });

    fireEvent.mouseLeave(thumb(12));
    expect(screen.queryByTestId('event-thumb-popup-12')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('gives a still turned a quarter a frame on its side', () => {
    vi.stubGlobal('innerWidth', 1000);
    vi.stubGlobal('innerHeight', 800);
    renderWithProviders(<EventThumbnail eventId={7} width={48} animate style={{ transform: 'rotate(90deg)' }} />);
    hover(7);
    const still = screen.getByTestId('event-thumb-popup-7').querySelector('img')!;
    // 16:9 turned is 9:16, held to 70% of the window's height.
    expect(still.parentElement).toHaveStyle({ width: '315px', height: '560px' });
    // Unturned, the still has the frame's sides swapped and shares its centre.
    expect(still).toHaveStyle({ width: '560px', height: '315px', left: '-122.5px', top: '122.5px' });
    vi.unstubAllGlobals();
  });

  it('runs a clock from the event start under the video', () => {
    renderWithProviders(<EventThumbnail eventId={12} width={48} animate startTime={new Date(2026, 7, 21, 14, 10, 0).toISOString()} />);
    hover(12);
    const popup = screen.getByTestId('event-thumb-popup-12');
    expect(popup).toHaveTextContent('10:00');
    const video = screen.getByTestId('event-thumb-video-12');
    Object.defineProperty(video, 'currentTime', { value: 7.4 });
    fireEvent.timeUpdate(video);
    expect(popup).toHaveTextContent('10:07');
  });

  it('stays a still image when ZM_WEB_ANIMATE_THUMBS is off', () => {
    renderWithProviders(<EventThumbnail eventId={12} width={48} />);
    hover(12);
    expect(screen.queryByTestId('event-thumb-popup-12')).toBeNull();
  });

  it('shows the still at full size when the event has no video', () => {
    renderWithProviders(<EventThumbnail eventId={3} width={48} animate />);
    hover(3);
    fireEvent.error(screen.getByTestId('event-thumb-video-3'));
    expect(screen.queryByTestId('event-thumb-video-3')).toBeNull();
    expect(screen.getByTestId('event-thumb-popup-3').querySelector('img')).toHaveAttribute('src', expect.stringContaining('/events/3/thumbnail'));
  });
});
