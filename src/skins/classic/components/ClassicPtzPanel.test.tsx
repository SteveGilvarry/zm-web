import { describe, expect, it, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import type { UserClaims } from '@/types';
import type { PtzCapabilities } from '@/api/ptz';

const ptzMock = {
  move: vi.fn(), stopMove: vi.fn(), zoom: vi.fn(), stopZoom: vi.fn(),
  focus: vi.fn(), stopFocus: vi.fn(), iris: vi.fn(), stopIris: vi.fn(),
  home: vi.fn(), gotoPreset: vi.fn(), setPreset: vi.fn(), power: vi.fn(),
  getLightStatus: vi.fn(), light: vi.fn(), indicatorLight: vi.fn(),
  playAudio: vi.fn(), stopAudio: vi.fn(), audioVolume: vi.fn(),
};
vi.mock('@/api/ptz', () => ({ ptz: ptzMock }));

const { ClassicPtzPanel } = await import('./ClassicPtzPanel');

const perms = (monitors: 'Edit' | 'View') => ({
  iat: 0, exp: 0, user: 'u',
  perms: {
    stream: 'View', events: 'View', control: 'View', monitors,
    groups: 'View', devices: 'View', snapshots: 'View', system: 'View',
  },
}) as unknown as UserClaims;

const server = setupServer();
let presetRows: unknown[] = [];
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});
beforeEach(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user: perms('Edit'), isAuthenticated: true });
  Object.values(ptzMock).forEach((m) => { m.mockReset(); m.mockResolvedValue({}); });
  presetRows = [];
  server.use(http.get('/api/v3/control_presets', () => HttpResponse.json({
    items: presetRows, total: presetRows.length, per_page: 100, current_page: 1, last_page: 1,
  })));
});

const axisOff = {
  can: false, can_abs: false, can_rel: false, can_con: false, can_auto: false,
  range: { min: null, max: null }, speed: { min: null, max: null }, step: { min: null, max: null },
};

/** The fixture's Pelco-D set: continuous pan/tilt, zoom, focus, iris, wake/sleep, presets. */
function caps(over: Partial<PtzCapabilities> = {}): PtzCapabilities {
  return {
    control_id: 1, name: 'Pelco-D', protocol: 'PelcoD',
    pan_tilt: {
      can_move: true, can_pan: true, can_tilt: true, can_move_diag: true,
      can_move_abs: false, can_move_con: true, can_move_rel: false, can_move_map: false,
      pan_range: { min: null, max: null }, pan_speed: { min: null, max: null },
      pan_step: { min: null, max: null }, pan_turbo: {},
      tilt_range: { min: null, max: null }, tilt_speed: { min: null, max: null },
      tilt_step: { min: null, max: null }, tilt_turbo: {},
    },
    zoom: { ...axisOff, can: true, can_con: true },
    focus: { ...axisOff, can: true, can_con: true, can_auto: true },
    iris: { ...axisOff, can: true, can_rel: true, can_auto: true },
    gain: axisOff, white_balance: axisOff,
    presets: { has_presets: true, num_presets: 4, can_set_presets: true, has_home_preset: true },
    power: { can_wake: true, can_sleep: true, can_reset: false, can_reboot: false },
    scan: { can_auto_scan: false, num_scan_paths: 0 },
    ...over,
  } as PtzCapabilities;
}

const mount = (c: PtzCapabilities = caps()) => renderWithProviders(<ClassicPtzPanel monitorId={72} capabilities={c} />);

/** A 100 px square button; `x`/`y` are where the press lands inside it. */
function press(el: HTMLElement, x = 50, y = 50) {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
  fireEvent.pointerDown(el, { pointerId: 1, clientX: x, clientY: y });
}

describe('ClassicPtzPanel: Pan/Tilt (row 45)', () => {
  it('draws the pad under a Pan/Tilt label', () => {
    mount();
    const pad = screen.getByRole('group', { name: 'Pan/Tilt' });
    expect(within(pad).getAllByRole('button')).toHaveLength(9);
    expect(screen.getByText('Pan/Tilt')).toBeInTheDocument();
  });

  it('centre button sends stop on a continuous control', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole('button', { name: 'Stop moving' }));
    expect(ptzMock.stopMove).toHaveBeenCalledWith(72);
    expect(ptzMock.home).not.toHaveBeenCalled();
  });

  it('centre button goes home on a relative control with a home preset', async () => {
    const user = userEvent.setup();
    mount(caps({ pan_tilt: { ...caps().pan_tilt, can_move_con: false, can_move_rel: true } }));
    await user.click(screen.getByRole('button', { name: 'Center' }));
    expect(ptzMock.home).toHaveBeenCalledWith(72);
  });

  it('centre is inert when there is neither', () => {
    mount(caps({
      pan_tilt: { ...caps().pan_tilt, can_move_con: false, can_move_rel: true },
      presets: { has_presets: false, num_presets: 0, can_set_presets: false, has_home_preset: false },
    }));
    expect(screen.queryByRole('button', { name: 'Center' })).toBeNull();
  });

  it('takes the speed from where the arrow is pressed, as controlCmd does', () => {
    mount();
    const right = screen.getByRole('button', { name: 'Move right' });
    press(right, 80, 10);
    expect(ptzMock.move).toHaveBeenLastCalledWith(72, 'right', { pan_speed: 80 });
    fireEvent.pointerUp(right, { pointerId: 1 });

    const upLeft = screen.getByRole('button', { name: 'Move up-left' });
    press(upLeft, 10, 30);
    // xtell -1 / ytell -1: the far corner is the fast end.
    expect(ptzMock.move).toHaveBeenLastCalledWith(72, 'up-left', { pan_speed: 90, tilt_speed: 70 });
  });

  it('stops once on release, on leaving the button and on unmount', () => {
    const { unmount } = mount();
    const up = screen.getByRole('button', { name: 'Move up' });
    press(up);
    fireEvent.pointerUp(up, { pointerId: 1 });
    fireEvent.pointerLeave(up, { pointerId: 1 });
    expect(ptzMock.stopMove).toHaveBeenCalledTimes(1);

    press(up);
    fireEvent.pointerLeave(up, { pointerId: 1 });
    expect(ptzMock.stopMove).toHaveBeenCalledTimes(2);

    press(up);
    unmount();
    expect(ptzMock.stopMove).toHaveBeenCalledTimes(3);
  });

  it('sends a timed step and no stop on a camera that cannot move continuously', () => {
    mount(caps({ pan_tilt: { ...caps().pan_tilt, can_move_con: false, can_move_rel: true } }));
    const down = screen.getByRole('button', { name: 'Move down' });
    press(down, 50, 25);
    expect(ptzMock.move).toHaveBeenCalledWith(72, 'down', { tilt_speed: 25, duration_ms: 300 });
    fireEvent.pointerUp(down, { pointerId: 1 });
    expect(ptzMock.stopMove).not.toHaveBeenCalled();
  });

  it('hides the arrows the camera cannot drive', () => {
    mount(caps({ pan_tilt: { ...caps().pan_tilt, can_move_diag: false } }));
    expect(screen.getByRole('button', { name: 'Move up-left' })).toHaveClass('invisible');
    expect(screen.getByRole('button', { name: 'Move up' })).not.toHaveClass('invisible');
  });
});

describe('ClassicPtzPanel: lens columns', () => {
  it('zoom Tele and Wide hold and the centre stops', async () => {
    mount();
    const tele = screen.getByRole('button', { name: 'Tele' });
    press(tele, 50, 20);
    expect(ptzMock.zoom).toHaveBeenCalledWith(72, 'in', { speed: 80 });
    fireEvent.pointerUp(tele, { pointerId: 1 });
    expect(ptzMock.stopZoom).toHaveBeenCalledTimes(1);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Zoom' }));
    expect(ptzMock.stopZoom).toHaveBeenCalledTimes(2);
    press(screen.getByRole('button', { name: 'Wide' }), 50, 50);
    expect(ptzMock.zoom).toHaveBeenLastCalledWith(72, 'out', { speed: 50 });
  });

  it('focus Near / Far / Auto and iris Open / Close / Auto', async () => {
    const user = userEvent.setup();
    mount();
    press(screen.getByRole('button', { name: 'Near' }));
    expect(ptzMock.focus).toHaveBeenCalledWith(72, 'near', { speed: 50 });
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Near' }), { pointerId: 1 });
    expect(ptzMock.stopFocus).toHaveBeenCalledWith(72);
    await user.click(screen.getByRole('button', { name: 'Auto focus' }));
    expect(ptzMock.focus).toHaveBeenLastCalledWith(72, 'auto');

    press(screen.getByRole('button', { name: 'Open' }));
    expect(ptzMock.iris).toHaveBeenCalledWith(72, 'open');
    // A relative iris has no stop.
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Open' }), { pointerId: 1 });
    expect(ptzMock.stopIris).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Auto iris' }));
    expect(ptzMock.iris).toHaveBeenLastCalledWith(72, 'auto');
  });

  it('a non-continuous zoom sends a timed step', () => {
    mount(caps({ zoom: { ...axisOff, can: true, can_rel: true } }));
    press(screen.getByRole('button', { name: 'Wide' }), 50, 90);
    expect(ptzMock.zoom).toHaveBeenCalledWith(72, 'out', { speed: 90, duration_ms: 300 });
  });

  it('shows a failed command in the panel', async () => {
    ptzMock.stopMove.mockRejectedValue(new Error('camera unreachable'));
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Stop moving' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Stop: camera unreachable');
  });
});

describe('ClassicPtzPanel: Control group (row 53)', () => {
  it('heads the power buttons "Control" and sends each', async () => {
    const user = userEvent.setup();
    mount();
    const group = screen.getByRole('group', { name: 'Control' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Wake', 'Sleep']);
    await user.click(within(group).getByRole('button', { name: 'Wake' }));
    expect(ptzMock.power).toHaveBeenCalledWith(72, 'wake');
    expect(screen.queryByText('Power')).toBeNull();
  });
});

describe('ClassicPtzPanel: presets and Set Preset (row 56)', () => {
  it('goes to a preset and home', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole('button', { name: '3' }));
    expect(ptzMock.gotoPreset).toHaveBeenCalledWith(72, 3);
    await user.click(screen.getByRole('button', { name: 'Home' }));
    expect(ptzMock.home).toHaveBeenCalledWith(72);
  });

  it('Set opens a Set Preset modal with the slot, its label, Save and Cancel', async () => {
    presetRows = [{ monitor_id: 72, preset: 2, label: 'Gate' }];
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('title', 'Gate'));
    await user.click(screen.getByRole('button', { name: 'Set' }));
    const dialog = screen.getByRole('dialog', { name: 'Set Preset' });
    const slot = within(dialog).getByRole('combobox');
    expect(within(slot).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Preset 1', 'Preset 2 (Gate)', 'Preset 3', 'Preset 4']);
    const label = within(dialog).getByLabelText('New Label');
    expect(label).toHaveValue('');
    await user.selectOptions(slot, '2');
    expect(label).toHaveValue('Gate');
    await user.clear(label);
    await user.type(label, 'Drive');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(ptzMock.setPreset).toHaveBeenCalledWith(72, 2, 'Drive');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Cancel closes without saving', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole('button', { name: 'Set' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(ptzMock.setPreset).not.toHaveBeenCalled();
  });

  it('no Set without Monitors edit or a control that can set presets', () => {
    useAuthStore.setState({ user: perms('View') });
    const { unmount } = mount();
    expect(screen.queryByRole('button', { name: 'Set' })).toBeNull();
    unmount();
    useAuthStore.setState({ user: perms('Edit') });
    mount(caps({ presets: { has_presets: true, num_presets: 4, can_set_presets: false, has_home_preset: false } }));
    expect(screen.queryByRole('button', { name: 'Set' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Home' })).toBeNull();
  });
});

describe('ClassicPtzPanel: light and audio', () => {
  it('toggles the light from the camera\'s state and asks again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      ptzMock.getLightStatus.mockResolvedValue({ light: 'on', indicator_light: 'off' });
      mount(caps({ light: { can_light: true, can_indicator_light: true } }));
      const light = screen.getByRole('button', { name: 'Light' });
      await waitFor(() => expect(light).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(light);
      expect(ptzMock.light).toHaveBeenCalledWith(72, 'off');
      fireEvent.click(screen.getByRole('button', { name: 'Indicator' }));
      expect(ptzMock.indicatorLight).toHaveBeenCalledWith(72, 'on');
      await act(() => vi.advanceTimersByTimeAsync(900));
      // Two clicks inside 800 ms share one re-check.
      expect(ptzMock.getLightStatus).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('numbers the sounds and offers stop and volume', async () => {
    const user = userEvent.setup();
    mount(caps({ audio: { can_play: true, can_volume: true, min_file: 1, max_file: 2 } }));
    const sounds = screen.getByRole('group', { name: 'Sounds' });
    await user.click(within(sounds).getByRole('button', { name: 'Play sound 2' }));
    expect(ptzMock.playAudio).toHaveBeenCalledWith(72, 2);
    await user.click(screen.getByRole('button', { name: 'Stop Audio' }));
    expect(ptzMock.stopAudio).toHaveBeenCalledWith(72);
    await user.click(screen.getByRole('button', { name: 'Volume up' }));
    expect(ptzMock.audioVolume).toHaveBeenCalledWith(72, 'up');
    await user.click(screen.getByRole('button', { name: 'Volume down' }));
    expect(ptzMock.audioVolume).toHaveBeenCalledWith(72, 'down');
  });
});
