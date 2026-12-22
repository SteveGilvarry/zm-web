/**
 * ZoneEditor — Undo, the arrow keys and the operator's own presets, and that
 * none of them changes the coordinates of a point nobody moved.
 */
import { describe, expect, it, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import { ZoneEditor } from './ZoneEditor';

vi.mock('@/hooks/useRefreshingSnapshot', () => ({ useRefreshingSnapshot: () => null }));

const paged = (items: unknown[]) =>
  HttpResponse.json({ items, total: items.length, per_page: 50, current_page: 1, last_page: 1 });

// Not two decimals each, so a trip through pixels and back would rewrite them.
const THIRDS = '33.333,33.3 66.667,33.3 66.667,66.7 33.333,66.7';
const BASE = {
  id: 7, monitor_id: 1, name: 'Driveway', type: 'Active', num_coords: 4, area: 0,
  check_method: 'AlarmedPixels', alarm_rgb: 16711680, min_pixel_threshold: 25, max_pixel_threshold: null,
  max_alarm_pixels: null, overload_frames: 0, extend_alarm_frames: 0,
};
const PIXEL_ZONE = { ...BASE, units: 'Pixels', coords: '100,100 500,100 500,400 100,400', min_alarm_pixels: 100 };
const PERCENT_ZONE = { ...BASE, units: 'Percent', coords: THIRDS, min_alarm_pixels: 5 };

const PRESETS = [
  { id: 1, name: 'Default', type: 'Active', units: 'Percent', check_method: 'Blobs' },
  { id: 9, name: 'Night', type: 'Active', units: 'Percent', check_method: 'FilteredPixels', min_alarm_pixels: 12 },
];

const server = setupServer();
let saved: Record<string, unknown>[] = [];
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  saved = [];
  server.use(
    http.get('/api/v3/zone-presets', () => paged(PRESETS)),
    http.put('/api/v3/zones/:id', async ({ request }) => {
      saved.push(await request.json() as Record<string, unknown>);
      return HttpResponse.json(PIXEL_ZONE);
    }),
  );
  // Half scale: a client pixel is two frame pixels.
  vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540, toJSON: () => ({}),
  } as DOMRect);
  (Element.prototype as unknown as { setPointerCapture: () => void }).setPointerCapture = () => {};
});
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

async function open(zone: Record<string, unknown> = PIXEL_ZONE) {
  server.use(http.get('/api/v3/monitors/1/zones', () => paged([zone])));
  const user = userEvent.setup();
  renderWithProviders(<ZoneEditor monitorId={1} width={1920} height={1080} />);
  await user.click(await screen.findByText('Driveway'));
  await screen.findByLabelText('Point 1 X');
  return user;
}

const undoButton = () => screen.getByRole('button', { name: 'Undo' });
const handle = (n: number) => screen.getByRole('button', { name: `Point ${n}` });
const pointer = (type: string, x: number, y: number) =>
  fireEvent(window, new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
function drag(n: number, ...to: Array<[number, number]>) {
  fireEvent.pointerDown(handle(n), { pointerId: 1 });
  for (const [x, y] of to) pointer('pointermove', x, y);
  pointer('pointerup', 0, 0);
}
const at = (n: number) => [
  (screen.getByLabelText(`Point ${n} X`) as HTMLInputElement).value,
  (screen.getByLabelText(`Point ${n} Y`) as HTMLInputElement).value,
];
async function saveAndRead(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(saved).toHaveLength(1));
  return saved[0];
}

describe('ZoneEditor — points nobody moved', () => {
  it.each([
    ['percent', PERCENT_ZONE, 'Percent', 5],
    ['pixel', PIXEL_ZONE, 'Pixels', 100],
  ])('renaming a %s zone saves its coords and thresholds unchanged', async (_, zone, units, min) => {
    const user = await open(zone);
    await user.type(screen.getByLabelText('Name'), ' 2');
    expect(await saveAndRead(user)).toMatchObject({
      name: 'Driveway 2', coords: zone.coords, units, min_alarm_pixels: min,
    });
  });

  it('an undone edit saves the original text', async () => {
    const user = await open(PERCENT_ZONE);
    drag(1, [10, 10]);
    await user.click(undoButton());
    expect((await saveAndRead(user)).coords).toBe(THIRDS);
  });

  it('moving one point leaves the other three as they were', async () => {
    const user = await open(PERCENT_ZONE);
    drag(1, [240, 135]);
    expect((await saveAndRead(user)).coords).toBe('25.00,25.00 66.667,33.3 66.667,66.7 33.333,66.7');
  });

  it('visiting the point boxes without typing moves nothing', async () => {
    const user = await open(PERCENT_ZONE);
    for (const n of [1, 2, 3, 4]) {
      await user.click(screen.getByLabelText(`Point ${n} X`));
      await user.click(screen.getByLabelText(`Point ${n} Y`));
    }
    expect(undoButton()).toBeDisabled();
    expect((await saveAndRead(user)).coords).toBe(THIRDS);
  });
});

describe('ZoneEditor — Undo', () => {
  it('takes back a whole drag in one step, then has nothing left', async () => {
    const user = await open();
    expect(undoButton()).toBeDisabled();
    drag(1, [150, 100], [200, 120], [400, 250]);
    expect(at(1)).toEqual(['800', '500']);
    await user.click(undoButton());
    expect(at(1)).toEqual(['100', '100']);
    expect(undoButton()).toBeDisabled();
  });

  it('takes back an added and a removed point, newest first', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Add a point after point 1' }));
    await user.click(screen.getByRole('button', { name: 'Remove point 4' }));
    expect(at(2)).toEqual(['300', '100']);
    expect(screen.queryByLabelText('Point 5 X')).toBeNull();

    await user.click(undoButton());
    expect(at(4)).toEqual(['500', '400']);
    expect(at(5)).toEqual(['100', '400']);
    await user.click(undoButton());
    expect(screen.queryByLabelText('Point 5 X')).toBeNull();
    expect(at(2)).toEqual(['500', '100']);
  });

  it('takes back a number typed into a point box as one step', async () => {
    const user = await open();
    const box = screen.getByLabelText('Point 2 X');
    await user.clear(box);
    await user.type(box, '640');
    await user.click(undoButton());
    expect(at(2)).toEqual(['500', '100']);
    expect(undoButton()).toBeDisabled();
  });

  it('brings back the polygon Reset threw away', async () => {
    const user = await open();
    drag(1, [400, 250]);
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(at(1)).toEqual(['100', '100']);
    await user.click(undoButton());
    expect(at(1)).toEqual(['800', '500']);
  });

  it.each([['Ctrl', { ctrlKey: true }], ['Cmd', { metaKey: true }]])('answers %s+Z', async (_, mod) => {
    await open();
    drag(1, [400, 250]);
    expect(fireEvent.keyDown(document.body, { key: 'z', ...mod })).toBe(false);
    expect(at(1)).toEqual(['100', '100']);
    // Nothing left to undo: the key is the browser's again.
    expect(fireEvent.keyDown(document.body, { key: 'z', ...mod })).toBe(true);
  });

  it('leaves Ctrl+Z in a text field to the browser', async () => {
    await open();
    drag(1, [400, 250]);
    for (const label of ['Name', 'Point 1 X', 'Type']) {
      expect(fireEvent.keyDown(screen.getByLabelText(label), { key: 'z', ctrlKey: true })).toBe(true);
    }
    expect(at(1)).toEqual(['800', '500']);
  });
});

describe('ZoneEditor — arrow keys', () => {
  it('move the selected point by 1% of the frame, 10% with Shift', async () => {
    await open();
    fireEvent.focus(handle(1));
    expect(handle(1)).toHaveAttribute('aria-pressed', 'true');
    // 1% of 1920×1080 is 19.2 × 10.8.
    expect(fireEvent.keyDown(handle(1), { key: 'ArrowRight' })).toBe(false);
    fireEvent.keyDown(handle(1), { key: 'ArrowDown' });
    expect(at(1)).toEqual(['119.2', '110.8']);
    fireEvent.keyDown(handle(1), { key: 'ArrowRight', shiftKey: true });
    expect(at(1)).toEqual(['311.2', '110.8']);
    expect(at(2)).toEqual(['500', '100']);
  });

  it('stop at the edge of the frame', async () => {
    await open();
    fireEvent.focus(handle(1));
    for (let i = 0; i < 2; i += 1) fireEvent.keyDown(handle(1), { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(handle(1), { key: 'ArrowUp', shiftKey: true });
    expect(at(1)).toEqual(['0', '0']);
    fireEvent.focus(handle(3));
    for (let i = 0; i < 9; i += 1) {
      fireEvent.keyDown(handle(3), { key: 'ArrowRight', shiftKey: true });
      fireEvent.keyDown(handle(3), { key: 'ArrowDown', shiftKey: true });
    }
    expect(at(3)).toEqual(['1920', '1080']);
  });

  it('do nothing with no point selected, or while typing in a field', async () => {
    await open();
    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true);
    fireEvent.focus(handle(1));
    expect(fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'ArrowRight' })).toBe(true);
    expect(at(1)).toEqual(['100', '100']);
    expect(undoButton()).toBeDisabled();
  });
});

describe('ZoneEditor — the operator\'s own presets', () => {
  /** Records preset writes in order. */
  function capturePresets() {
    const calls: Array<{ method: string; id?: string; body?: Record<string, unknown> }> = [];
    server.use(
      http.post('/api/v3/zone-presets', async ({ request }) => {
        const body = await request.json() as Record<string, unknown>;
        calls.push({ method: 'POST', body });
        return HttpResponse.json({ ...body, id: 10 }, { status: 201 });
      }),
      http.delete('/api/v3/zone-presets/:id', ({ params }) => {
        calls.push({ method: 'DELETE', id: String(params.id) });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    return calls;
  }
  const saveAs = () => screen.getByRole('button', { name: 'Save as preset' });

  it('saves the form as an Active preset in percent of the zone', async () => {
    const calls = capturePresets();
    vi.spyOn(window, 'prompt').mockReturnValue('  Porch  ');
    const user = await open();
    await user.click(saveAs());
    await waitFor(() => expect(calls).toHaveLength(1));
    // 100 px of the zone's 400×300 is 0.08%.
    expect(calls[0]).toMatchObject({
      method: 'POST',
      body: {
        name: 'Porch', type: 'Active', units: 'Percent', check_method: 'AlarmedPixels',
        min_pixel_threshold: 25, min_alarm_pixels: 0.08, max_alarm_pixels: null, overload_frames: 0,
      },
    });
  });

  it('replaces the operator\'s preset of the same name, storing the new one first', async () => {
    const calls = capturePresets();
    vi.spyOn(window, 'prompt').mockReturnValue('night');
    const user = await open();
    await screen.findByRole('option', { name: 'Night' });
    await user.click(saveAs());
    await waitFor(() => expect(calls.map((c) => [c.method, c.id])).toEqual([['POST', undefined], ['DELETE', '9']]));
  });

  it.each([['a built-in name', 'default'], ['a blank name', '  ']])('refuses %s', async (_, name) => {
    const calls = capturePresets();
    vi.spyOn(window, 'prompt').mockReturnValue(name);
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const user = await open();
    await user.click(saveAs());
    expect(alert).toHaveBeenCalledWith('Please enter a valid preset name that does not match a built-in preset.');
    expect(calls).toEqual([]);
  });

  it('saves nothing when the name prompt is dismissed', async () => {
    const calls = capturePresets();
    vi.spyOn(window, 'prompt').mockReturnValue(null);
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const user = await open();
    await user.click(saveAs());
    expect(alert).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('deletes the operator\'s preset after a confirm, and never offers it for a built-in one', async () => {
    const calls = capturePresets();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const user = await open();
    await screen.findByRole('option', { name: 'Night' });
    const select = screen.getByLabelText('Preset');
    await user.selectOptions(select, '1');
    expect(screen.queryByRole('button', { name: 'Delete preset' })).toBeNull();

    await user.selectOptions(select, '9');
    const del = screen.getByRole('button', { name: 'Delete preset' });
    await user.click(del);
    expect(confirm).toHaveBeenCalledWith('Are you sure you want to delete this preset?');
    expect(calls).toEqual([]);
    await user.click(del);
    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', id: '9' }]));
    await waitFor(() => expect(select).toHaveValue(''));
  });

  it('Apply writes the chosen preset in again after the form has changed', async () => {
    const user = await open();
    await screen.findByRole('option', { name: 'Night' });
    await user.selectOptions(screen.getByLabelText('Preset'), '9');
    expect(screen.getByLabelText('Check Method')).toHaveValue('FilteredPixels');
    await user.selectOptions(screen.getByLabelText('Check Method'), 'Blobs');
    await user.click(screen.getByRole('button', { name: 'Apply preset' }));
    expect(screen.getByLabelText('Check Method')).toHaveValue('FilteredPixels');
    // 12% of 120,000 px.
    expect(screen.getByLabelText('Min/Max Alarmed Area (min) (px)')).toHaveValue(14400);
  });
});
