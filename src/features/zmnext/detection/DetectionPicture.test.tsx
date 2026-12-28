import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { makeMonitor, makeZone } from '@/test/fixtures';
import { DetectionPicture } from './DetectionPicture';

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a> }));
vi.mock('@/hooks/useRefreshingSnapshot', () => ({ useRefreshingSnapshot: () => 'blob:snapshot' }));
vi.mock('@/features/monitors/useViewingFps', () => ({ useViewingFps: () => null }));
const stream = vi.hoisted(() => ({ videoRef: { current: null }, state: 'connected', error: null, hasAudio: false, start: () => {}, stop: () => {}, pause: () => {} }));
vi.mock('@/hooks/useWebRtcStream', () => ({ useWebRtcStream: () => stream }));
vi.mock('@/hooks/useHlsStream', () => ({ useHlsStream: () => stream }));

const boxes = { detection: [{ label: 'person', confidence: 0.91, x: 0.5, y: 0.5, w: 0.1, h: 0.2 }], motion: [] };
const picture = (fields = {}, videoTry = '') => (
  <DetectionPicture monitor={makeMonitor({ id: 1, ...fields })} frame={{ width: 1920, height: 1080 }} zones={[makeZone({ id: 4 })]} boxes={boxes} onZoneClick={() => {}} canEdit videoTry={videoTry} />
);
const show = (fields = {}) => render(picture(fields));

beforeEach(() => { stream.state = 'connected'; });

it('draws what is found over the live picture, whatever the default player', () => {
  show();
  expect(screen.getByTestId('zone-video-webrtc')).toBeInTheDocument();
  expect(screen.getByTestId('detection-box')).toHaveTextContent('person 91%');
  // A tint would hide what the picture is there to show.
  expect(screen.getByTestId('zone-polygon-4')).toHaveAttribute('fill-opacity', '0');
});

it('draws no box over HLS, which plays seconds behind', () => {
  show({ default_player: 'go2rtc_hls' });
  expect(screen.getByTestId('zone-video-hls')).toBeInTheDocument();
  expect(screen.queryByTestId('detection-box')).not.toBeInTheDocument();
});

it('falls back to stills, without boxes, when the video fails, until it is worth another try', () => {
  const { rerender } = show();
  stream.state = 'failed';
  rerender(picture({}, ''));
  expect(screen.getByAltText('Monitor snapshot')).toBeInTheDocument();
  expect(screen.queryByTestId('detection-box')).not.toBeInTheDocument();
  stream.state = 'connected';
  rerender(picture({}, 'again'));
  expect(screen.getByTestId('zone-video-webrtc')).toBeInTheDocument();
});

it('gives the video its own chance after one that failed elsewhere', () => {
  stream.state = 'failed';
  const { rerender } = show();
  expect(screen.getByTestId('zone-video-webrtc')).toBeInTheDocument();
  stream.state = 'connecting';
  rerender(picture());
  stream.state = 'failed';
  rerender(picture());
  expect(screen.queryByTestId('zone-video-webrtc')).not.toBeInTheDocument();
});

it('puts the boxes of a rotated camera in its own frame, over the turned picture', () => {
  render(<DetectionPicture monitor={makeMonitor({ id: 1, width: 1920, height: 1080, orientation: 'ROTATE_90' })} frame={{ width: 1080, height: 1920 }} zones={[]} boxes={boxes} onZoneClick={() => {}} canEdit />);
  expect(screen.getByTestId('zones-picture')).toHaveStyle({ aspectRatio: '1080 / 1920' });
  expect(screen.getByTestId('detection-box')).toBeInTheDocument();
});
