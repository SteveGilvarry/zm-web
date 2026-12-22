/**
 * Console (`/`) in the modern skin, rendered through the real router.
 *
 * The page is the camera wall. One status line carries the readings and
 * hides the system detail and the filter chips behind disclosures; the
 * cameras fill the rest, with recent events in a rail beside them.
 * Everything comes from `useConsoleData`'s eight queries, so these tests
 * drive it end-to-end through MSW rather than stubbing the hook.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';

import { renderRoute } from '@/test/renderRoute';
import { db, server, setupMockServer } from '@/test/msw/server';
import { makeMonitor, makeSystemStatus, makeSystemStats } from '@/test/fixtures';
import { makeStorageArea } from '@/test/fixtures/storageAreas';
import { useMonitorFilterStore } from '@/stores/monitorFilter';

setupMockServer();

beforeEach(() => {
  // The filter bar persists to sessionStorage, so selections would otherwise
  // leak from one test into the next.
  useMonitorFilterStore.getState().reset();
  window.sessionStorage.clear();
  window.localStorage.clear();

  // jsdom does no layout. The justified grid measures its container and
  // renders nothing until that width is > 0, so hand every element a
  // desktop-sized box. `restoreMocks: true` puts it back after each test.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 1280,
    height: 720,
    top: 0,
    left: 0,
    right: 1280,
    bottom: 720,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
});

/**
 * One reading in the console's status line, found by its label. Scoped to
 * the region: "Cameras" also names the wall.
 */
async function reading(label: string): Promise<HTMLElement> {
  const line = await screen.findByRole('region', { name: 'Console status' });
  return within(line).getByText(label).parentElement as HTMLElement;
}

/**
 * Waits for one status-line reading to settle on `value`.
 *
 * The line paints its labels as soon as the page mounts, each with a zero
 * placeholder, and fills them in from eight independent queries. Asserting
 * the moment the heading appears catches the placeholder on a slow runner —
 * which is what the UTC+14 job, running the whole suite in one slow lane,
 * kept doing to the camera count.
 */
async function expectReading(label: string, value: string): Promise<HTMLElement> {
  let found: HTMLElement | undefined;
  await waitFor(async () => {
    found = within(await reading(label)).getByText(value);
  });
  return found as HTMLElement;
}

/** The camera wall. */
function wall(): HTMLElement {
  return screen.getByRole('region', { name: 'Cameras' });
}

/** The recent-events rail. */
function rail(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Recent Events' });
}

/** Opens one of the status line's disclosures and returns its panel. */
async function disclose(button: string | RegExp): Promise<HTMLElement> {
  const user = userEvent.setup();
  const line = await screen.findByRole('region', { name: 'Console status' });
  await user.click(within(line).getByRole('button', { name: button }));
  return line;
}

async function renderConsole() {
  const rendered = renderRoute('/');
  expect((await screen.findAllByRole('heading', { name: /^Console$/ })).length)
    .toBeGreaterThan(0);
  return rendered;
}

describe('Console — renders with data', () => {
  it('summarises the fleet in the status line', async () => {
    await renderConsole();

    // Two seeded monitors, both capturing; only Front Door records.
    await expectReading('Cameras', '2');
    await expectReading('Recording', '1');
    await expectReading('Events (24h)', '3');
    await expectReading('Alarms', '0');

    // No storage area has filesystem figures in the default fixture, so the
    // host disk stands in: 500 GB of 1 TB, under the 95% mark, no colour.
    const disk = await expectReading('Disk', '50%');
    expect(disk).not.toHaveClass('text-warn');
    expect(disk).not.toHaveClass('text-danger');
  });

  it('gives the share of cameras in each runtime state, as legacy\'s breakdown does', async () => {
    await renderConsole();
    await expectReading('Capturing', '50%');
    await expectReading('Not Running', '50%');
  });

  it('renders one tile per monitor, linking into the watch page', async () => {
    await renderConsole();

    const frontDoor = await within(wall()).findByRole('link', { name: /Front Door/ });
    expect(frontDoor).toHaveAttribute('href', '/monitors/1');
    expect(within(wall()).getByRole('link', { name: /Driveway/ }))
      .toHaveAttribute('href', '/monitors/2');
    expect(within(wall()).getAllByRole('link')).toHaveLength(2);
  });

  it('keeps the system detail one click away instead of on screen', async () => {
    await renderConsole();

    expect(screen.queryByText('zmc -m 1')).toBeNull();
    const line = await disclose(/, System detail$/);

    await waitFor(() => expect(within(line).getByText('v1.37.64')).toBeInTheDocument());
    expect(within(line).getByText('zmc -m 1')).toBeInTheDocument();
    // used / total from the system stats fixture.
    expect(within(line).getByText(/465\.7 GB \/ 931\.3 GB/)).toBeInTheDocument();
  });

  it('lists the newest events in the rail with a total count', async () => {
    await renderConsole();

    expect(await within(rail()).findByRole('link', { name: /Event-101/ }))
      .toHaveAttribute('href', '/events/101');
    expect(within(rail()).getByRole('link', { name: /Event-102/ }))
      .toHaveAttribute('href', '/events/102');
    expect(within(rail()).getByRole('link', { name: /Event-103/ }))
      .toHaveAttribute('href', '/events/103');
    expect(within(rail()).getByText('3')).toBeInTheDocument();
  });

  it('shows the whole fleet rather than the first nine cameras', async () => {
    db.monitors = Array.from({ length: 12 }, (_, i) =>
      makeMonitor({ id: i + 1, name: `Cam ${i + 1}`, sequence: i + 1 }),
    );
    await renderConsole();

    await waitFor(() => expect(within(wall()).getAllByRole('link')).toHaveLength(12));
    const hrefs = within(wall()).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(
      Array.from({ length: 12 }, (_, i) => `/monitors/${i + 1}`),
    );
  });

  it('collapses the rail to give the wall the width', async () => {
    const user = userEvent.setup();
    await renderConsole();

    await user.click(screen.getByRole('button', { name: 'Collapse Recent Events' }));
    expect(rail()).toHaveAttribute('aria-label', 'Recent Events');
    expect(within(rail()).queryByRole('link', { name: /Event-101/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Expand Recent Events' }));
    expect(await within(rail()).findByRole('link', { name: /Event-101/ })).toBeInTheDocument();
  });
});

describe('Console — empty and error states', () => {
  it('says so when no monitors are configured', async () => {
    db.monitors = [];
    await renderConsole();

    expect(await screen.findByText('No monitors configured')).toBeInTheDocument();
  });

  it('says so when the events feed is empty', async () => {
    db.events = [];
    await renderConsole();

    await waitFor(() => expect(within(rail()).getByText('No recent events')).toBeInTheDocument());
  });

  it('surfaces a 500 on the monitor list with a retry', async () => {
    server.use(
      http.get('/api/v3/monitors', () =>
        HttpResponse.json({ error_message: 'boom', code: 500 }, { status: 500 }),
      ),
    );
    await renderConsole();

    expect(await screen.findByText('Cannot reach the server.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument();
  });

  it('refetches the monitor list when Retry is pressed', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v3/monitors', () => {
        calls += 1;
        return HttpResponse.json({ error_message: 'boom', code: 500 }, { status: 500 });
      }),
    );
    const user = userEvent.setup();
    await renderConsole();

    await screen.findByText('Cannot reach the server.');
    const before = calls;
    await user.click(screen.getByRole('button', { name: /Retry/ }));
    await waitFor(() => expect(calls).toBeGreaterThan(before));
  });

  it('falls back to a dash when the backend reports no disk stats', async () => {
    db.systemStatus = makeSystemStatus({ stats: undefined });
    await renderConsole();

    // No stats to report: an em dash where the percentage would be.
    await expectReading('Disk', '—');
  });
});

describe('Console — permissions', () => {
  it('replaces the tile grid with a note when stream access is denied', async () => {
    await renderRoute('/', { perms: { stream: 'None' } });
    expect((await screen.findAllByRole('heading', { name: /^Console$/ })).length)
      .toBeGreaterThan(0);

    await waitFor(() =>
      expect(within(wall()).getByText('You do not have permission to view this.'))
        .toBeInTheDocument(),
    );
    expect(within(wall()).queryByRole('link', { name: /Front Door/ })).not.toBeInTheDocument();
  });

  it('still renders tiles for a view-only stream grant', async () => {
    renderRoute('/', { perms: { stream: 'View' } });
    expect((await screen.findAllByRole('heading', { name: /^Console$/ })).length)
      .toBeGreaterThan(0);

    expect(await within(wall()).findByRole('link', { name: /Front Door/ })).toBeInTheDocument();
  });
});

describe('Console — status line names', () => {
  it('names the system disclosure after the visible run state, then its purpose', async () => {
    await renderConsole();
    const line = await screen.findByRole('region', { name: 'Console status' });
    // WCAG 2.5.3: the name must contain the visible text, "Running" here.
    expect(within(line).getByRole('button', { name: /System detail$/ })).toHaveAccessibleName(/^(Running|Stopped), System detail$/);
  });
});

describe('Console — thumbnail protocol toggle', () => {
  it('starts on WebRTC and switches to HLS then static', async () => {
    const user = userEvent.setup();
    await renderConsole();

    const group = screen.getByRole('group', { name: 'Thumbnail mode' });
    // The visible text is the name (WCAG 2.5.3); the long form is the description.
    const rtc = within(group).getByRole('button', { name: 'RTC' });
    const hls = within(group).getByRole('button', { name: 'HLS' });
    const off = within(group).getByRole('button', { name: 'Off' });
    expect(rtc).toHaveAccessibleDescription('WebRTC live thumbnails');
    expect(hls).toHaveAccessibleDescription('HLS live thumbnails');
    expect(off).toHaveAccessibleDescription('Static thumbnails (no streaming)');

    expect(rtc).toHaveAttribute('aria-pressed', 'true');
    expect(hls).toHaveAttribute('aria-pressed', 'false');

    await user.click(hls);
    expect(hls).toHaveAttribute('aria-pressed', 'true');
    expect(rtc).toHaveAttribute('aria-pressed', 'false');

    await user.click(off);
    expect(off).toHaveAttribute('aria-pressed', 'true');
    expect(hls).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('Console — monitor filter bar', () => {
  it('narrows the grid, records the selection and resets', async () => {
    const user = userEvent.setup();
    await renderConsole();

    await within(wall()).findByRole('link', { name: /Front Door/ });

    // The chips live behind the Filters disclosure now.
    await user.click(screen.getByRole('button', { name: /^Filters/ }));

    // A name no seeded monitor carries empties the wall without emptying
    // the underlying list.
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'zz-no-match');

    expect(useMonitorFilterStore.getState().name).toBe('zz-no-match');
    await waitFor(() =>
      expect(screen.getByText('No monitors match the current filter')).toBeInTheDocument(),
    );
    // The readings follow the filter too, and the button counts it.
    await expectReading('Cameras', '0/2');
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('1');

    await user.click(screen.getByRole('button', { name: 'Reset all filters' }));
    expect(useMonitorFilterStore.getState().name).toBe('');
    expect(await screen.findByRole('link', { name: /Front Door/ })).toBeInTheDocument();
  });

  it('restores a selection persisted from an earlier page', async () => {
    // Console / Montage / Montage Review share the selection through
    // sessionStorage, so arriving with one already set must be honoured.
    useMonitorFilterStore.getState().setMonitorIds([2]);
    const user = userEvent.setup();
    await renderConsole();

    // Applied on first paint, with the bar still closed — the wall reads the
    // filter store, not the bar's callback.
    expect(await within(wall()).findByRole('link', { name: /Driveway/ })).toBeInTheDocument();
    expect(within(wall()).queryByRole('link', { name: /Front Door/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.getByRole('button', { name: 'Monitor 1 active' })).toBeInTheDocument();
  });
});

describe('Console — live session badges', () => {
  it('marks a monitor with an open live session', async () => {
    server.use(http.get('/api/v3/live/sessions', () => HttpResponse.json([1])));
    const user = userEvent.setup();
    await renderConsole();

    // Static thumbnails is the branch that paints the live mark.
    await user.click(screen.getByRole('button', { name: 'Off' }));

    await waitFor(() => expect(within(wall()).getByLabelText('Live')).toBeInTheDocument());
  });

  it('shows the disk stats it is given', async () => {
    db.systemStatus = makeSystemStatus({
      stats: makeSystemStats({ disk_usage_percent: 99, free_disk: 70_000_000_000 }),
    });
    await renderConsole();

    const disk = await expectReading('Disk', '99%');
    // Past legacy's 98%: the reading itself is the message, so it takes the danger tone.
    expect(disk).toHaveClass('text-danger');
  });

  it('reads the fullest storage area once areas report filesystem figures', async () => {
    const GB = 1024 ** 3;
    db.storage = [
      makeStorageArea({ id: 1, name: 'Default', disk_space: 60 * GB }, { total: 200 * GB, usedPercent: 79 }),
      makeStorageArea({ id: 2, name: 'Archive', disk_space: 10 * GB }, { total: 100 * GB, usedPercent: 96 }),
      makeStorageArea({ id: 3, name: 'Retired', enabled: 0 }, { usedPercent: 100 }),
    ];
    await renderConsole();

    const disk = await expectReading('Disk', '96%');
    expect(disk).toHaveClass('text-warn');
    // The fullest area's free space sits beside its percentage (#8221).
    expect(within(disk.parentElement!).getByText('4.0 GB free')).toBeInTheDocument();
    expect(disk.parentElement).toHaveAttribute(
      'title',
      'Default: 79%, 42.00GB free (158.00GB of 200.00GB 60.00GB used by events)\nArchive: 96%, 4.00GB free (96.00GB of 100.00GB 10.00GB used by events)',
    );

    const line = await disclose(/, System detail$/);
    await waitFor(() => expect(within(line).getByText('Archive')).toBeInTheDocument());
    expect(within(line).getByText('Default')).toBeInTheDocument();
    expect(within(line).queryByText('Retired')).toBeNull();
    expect(within(line).getByText('96% used')).toHaveClass('text-warn');
  });
});
