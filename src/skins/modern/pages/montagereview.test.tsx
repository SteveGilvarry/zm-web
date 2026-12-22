/**
 * Route-level tests for the modern-skin Montage Review page
 * (`/montagereview`).
 *
 * The page is a clock, a monitor selection and a grid of recorded-event
 * players, so the deterministic parts are the ones asserted here: the legacy
 * `?monitor_id=&min_time=&max_time=` deep link, the range maths behind
 * pan/zoom, the transport controls, and which of `stream` / `events` the
 * permission gate asks for.
 *
 * jsdom has no media pipeline — `play`/`pause` on HTMLMediaElement raise
 * "not implemented" — so those two are stubbed here rather than in the shared
 * setup, which no other page needs.
 */
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import i18next from 'i18next';

import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeEvent } from '@/test/fixtures';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { useEventsStripStore } from '@/stores/eventsStrip';
import { useMontageStore, useReviewRangeStore } from '@/stores/montage';
import { DEFAULT_REVIEW_FILTERS } from '@/features/montagereview/useReviewEvents';

setupMockServer();

beforeEach(() => {
  // Per test: `restoreMocks` undoes spies after each one.
  vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(async () => {});
  vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  window.localStorage.clear();
  window.sessionStorage.clear();
  useMonitorFilterStore.getState().reset();
  // The stores outlive the cleared storage; empty them too.
  useReviewRangeStore.setState({ range: null });
  useEventsStripStore.setState({ terms: {} });
  useMontageStore.setState({ reviewFilters: DEFAULT_REVIEW_FILTERS, reviewFit: true });
});

/** The page's own range formatter, so assertions don't hard-code a locale. */
const fmt = (d: Date) =>
  d.toLocaleString(i18next.language, { dateStyle: 'short', timeStyle: 'short' });

/** A legacy-style deep link with a wide, timezone-proof custom window. */
const WIDE_RANGE = '?min_time=2026-08-01%2000%3A00%3A00&max_time=2026-09-01%2000%3A00%3A00';
const WIDE_START = new Date('2026-08-01T00:00:00');
const WIDE_END = new Date('2026-09-01T00:00:00');

/** The chip row paints empty until `/monitors` answers — wait for a chip. */
async function findChips(): Promise<HTMLElement> {
  const chips = await screen.findByRole('group', { name: 'Monitors' });
  await within(chips).findByRole('button', { name: 'Front Door' });
  return chips;
}

function rangeGroup(): HTMLElement {
  return screen.getByRole('group', { name: 'Range' });
}

describe('MontageReviewPage (modern) — rendering', () => {
  it('applies ?group= to the shared monitor filter (legacy `GroupId=`)', async () => {
    renderRoute('/montagereview?group=1');
    await findChips();
    await waitFor(() => expect(useMonitorFilterStore.getState().groupIds).toEqual([1]));
  });

  it('selects every capturing monitor and draws a track each', async () => {
    renderRoute('/montagereview');

    const chips = await findChips();
    for (const name of ['Front Door', 'Driveway']) {
      await waitFor(() => {
        expect(within(chips).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
      });
    }

    // Grid cell overlay + timeline track per monitor, on top of the chip.
    await waitFor(() => expect(screen.getAllByText('Front Door').length).toBeGreaterThan(1));
    expect(screen.getByText('Timeline')).toBeInTheDocument();
    // Nothing recorded under the playhead at the start of the window.
    expect(screen.getAllByText('No Event')).toHaveLength(2);
  });

  it('lays the wall out in max-content rows so portrait cells never overlap the row below', async () => {
    renderRoute('/montagereview');
    const grid = await screen.findByTestId('review-modern-grid');
    expect(grid.firstElementChild?.className).toContain('auto-rows-max');
    expect(grid.className).toContain('overflow-auto');
  });

  it('names each cell and borders it in the monitor colour', async () => {
    db.monitors[0].web_colour = '#ff8800';
    renderRoute('/montagereview');
    await findChips();
    const cell = await screen.findByTitle(`${db.monitors[0].id} ${db.monitors[0].name}`);
    expect(cell).toHaveStyle({ borderColor: '#ff8800' });
  });

  it('packs the wall into its region when fitted, and sizes cells by Scale when not', async () => {
    const user = userEvent.setup();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 1200, height: 700, top: 0, left: 0, right: 1200, bottom: 700, x: 0, y: 0, toJSON: () => ({}),
    });
    renderRoute('/montagereview');
    await findChips();
    const grid = await screen.findByTestId('review-modern-grid');
    await waitFor(() => expect(grid).toHaveAttribute('data-fit', 'true'));
    const cell = () => screen.getByTitle(`${db.monitors[0].id} ${db.monitors[0].name}`);
    expect(cell().style.position).toBe('absolute');

    await user.click(screen.getByRole('button', { name: 'Size' }));
    expect(screen.queryByRole('slider', { name: 'Scale' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Fit all monitors on screen' }));
    expect(grid).not.toHaveAttribute('data-fit');
    const width = () => parseFloat(cell().style.width);
    const full = width();
    fireEvent.change(screen.getByRole('slider', { name: 'Scale' }), { target: { value: '0.5' } });
    expect(screen.getByText('0.50 x')).toBeInTheDocument();
    expect(width()).toBeCloseTo(full / 2, 0);

    // One monitor's own zoom (legacy's corner click).
    await user.click(screen.getByRole('button', { name: `Enlarge ${db.monitors[0].name}` }));
    expect(width()).toBeCloseTo((full / 2) * 1.15, 0);
  });

  it('opens on the last hour', async () => {
    renderRoute('/montagereview');
    await findChips();

    expect(within(rangeGroup()).getByRole('button', { name: '1 hour' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // History view offers the window's videos (legacy's Download Video).
    expect(screen.getByRole('button', { name: 'Download Video' })).toBeEnabled();
  });

  it('asks for monitors when every chip is switched off', async () => {
    const user = userEvent.setup();
    renderRoute('/montagereview');
    const chips = await findChips();

    await user.click(within(chips).getByRole('button', { name: 'Front Door' }));
    await user.click(within(chips).getByRole('button', { name: 'Driveway' }));

    expect(
      await screen.findByText('Select one or more monitors to review.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Timeline')).not.toBeInTheDocument();
  });

  it('shows the empty state with no monitors on the box', async () => {
    db.monitors = [];
    renderRoute('/montagereview');

    expect(
      await screen.findByText('Select one or more monitors to review.'),
    ).toBeInTheDocument();
  });

  it('shows the error state when the monitors query 500s, and retries', async () => {
    let calls = 0;
    server.use(
      http.get('/api/v3/monitors', () => {
        calls += 1;
        if (calls === 1) {
          return HttpResponse.json({ error_message: 'boom', code: 500 }, { status: 500 });
        }
        return HttpResponse.json({
          items: db.monitors,
          total: db.monitors.length,
          per_page: 100,
          current_page: 1,
          last_page: 1,
        });
      }),
    );
    const user = userEvent.setup();
    renderRoute('/montagereview');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Cannot reach the server.')).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    const chips = await findChips();
    expect(within(chips).getByRole('button', { name: 'Driveway' })).toBeInTheDocument();
  });
});

describe('MontageReviewPage (modern) — permissions', () => {
  it('gates recorded review on the events permission', async () => {
    renderRoute('/montagereview', { perms: { events: 'None' } });

    expect(
      await screen.findByText('You do not have permission to view this.'),
    ).toBeInTheDocument();
    // The chips and the timeline are outside the gate; the players are not.
    expect(screen.queryByText('No Event')).not.toBeInTheDocument();
  });

  it('gates the Live preset on the stream permission instead', async () => {
    const user = userEvent.setup();
    renderRoute('/montagereview', { perms: { stream: 'None' } });
    await findChips();
    // Recorded review is still allowed…
    expect(screen.queryByText('You do not have permission to view this.')).not.toBeInTheDocument();

    await user.click(within(rangeGroup()).getByRole('button', { name: 'Live' }));

    expect(
      await screen.findByText('You do not have permission to view this.'),
    ).toBeInTheDocument();
  });
});

describe('MontageReviewPage (modern) — legacy deep link', () => {
  it('preselects ?monitor_id= and opens the ?min_time/?max_time window', async () => {
    renderRoute(`/montagereview${WIDE_RANGE}&monitor_id=2`);

    const chips = await findChips();
    expect(within(chips).getByRole('button', { name: 'Driveway' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(chips).getByRole('button', { name: 'Front Door' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // A URL range means no preset owns the window.
    for (const preset of ['1 hour', '8 hours', '24 hours', 'All events', 'Live']) {
      expect(within(rangeGroup()).getByRole('button', { name: preset })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
    expect(screen.getByText(`${fmt(WIDE_START)} – ${fmt(WIDE_END)}`)).toBeInTheDocument();
  });

  it('keeps the search params on the URL', async () => {
    const { router } = renderRoute('/montagereview?monitor_id=2&min_time=2026-08-01%2000%3A00%3A00&max_time=2026-09-01%2000%3A00%3A00');
    await findChips();

    expect(router.state.location.search).toEqual({
      monitor_id: 2,
      min_time: '2026-08-01 00:00:00',
      max_time: '2026-09-01 00:00:00',
    });
  });

  it('ignores an unparsable range and falls back to the last hour', async () => {
    renderRoute('/montagereview?min_time=not-a-date&max_time=also-not');
    await findChips();

    expect(within(rangeGroup()).getByRole('button', { name: '1 hour' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('draws an event bar per recorded event inside the window', async () => {
    renderRoute(`/montagereview${WIDE_RANGE}&monitor_id=1`);
    await findChips();

    expect(
      await screen.findByTitle('Event-101 — 2026-08-21T09:00:00Z'),
    ).toBeInTheDocument();
    expect(screen.getByTitle('Event-103 — 2026-08-21T09:00:00Z')).toBeInTheDocument();
    // Monitor 2's event is not on this track.
    expect(screen.queryByTitle(/Event-102/)).not.toBeInTheDocument();
  });

  it('plays the event spanning the playhead and links out to it', async () => {
    db.events = [
      makeEvent({
        id: 501,
        monitor_id: 1,
        name: 'Event-501',
        start_date_time: '2020-01-01T00:00:00Z',
        end_date_time: '2030-01-01T00:00:00Z',
      }),
    ];
    renderRoute(`/montagereview${WIDE_RANGE}&monitor_id=1`);
    await findChips();

    const link = await screen.findByRole('link', { name: '#501' });
    expect(link).toHaveAttribute('href', '/events/501');
    expect(screen.getByTitle("Download this event's video")).toHaveAttribute(
      'href',
      expect.stringContaining('/events/501/video'),
    );
    expect(screen.queryByText('No Event')).not.toBeInTheDocument();
  });
});

describe('MontageReviewPage (modern) — range controls', () => {
  it('switches to a preset window', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    await user.click(within(rangeGroup()).getByRole('button', { name: '1 hour' }));

    await waitFor(() => {
      expect(within(rangeGroup()).getByRole('button', { name: '1 hour' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    expect(screen.queryByText(`${fmt(WIDE_START)} – ${fmt(WIDE_END)}`)).not.toBeInTheDocument();
  });

  it('halves the window on zoom in, around the playhead', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    await user.click(screen.getByRole('button', { name: 'Zoom in' }));

    // Legacy click_zoomin centres the halved window on the playhead, which
    // sits at the range start.
    const quarter = (WIDE_END.getTime() - WIDE_START.getTime()) / 4;
    const from = new Date(WIDE_START.getTime() - quarter);
    const to = new Date(WIDE_START.getTime() + quarter);
    expect(
      await screen.findByText(`${fmt(from)} – ${fmt(to)}`),
    ).toBeInTheDocument();
  });

  it('doubles the window on zoom out', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    await user.click(screen.getByRole('button', { name: 'Zoom out' }));

    // Centred on the playhead (the range start), as legacy click_zoomout.
    const span = WIDE_END.getTime() - WIDE_START.getTime();
    const from = new Date(WIDE_START.getTime() - span);
    const to = new Date(WIDE_START.getTime() + span);
    expect(
      await screen.findByText(`${fmt(from)} – ${fmt(to)}`),
    ).toBeInTheDocument();
  });

  it('slides the window on pan', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    const span = WIDE_END.getTime() - WIDE_START.getTime();
    await user.click(screen.getByRole('button', { name: 'Pan later' }));
    expect(
      await screen.findByText(
        `${fmt(new Date(WIDE_START.getTime() + span / 2))} – ${fmt(new Date(WIDE_END.getTime() + span / 2))}`,
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Pan earlier' }));
    expect(
      await screen.findByText(`${fmt(WIDE_START)} – ${fmt(WIDE_END)}`),
    ).toBeInTheDocument();
  });

  it('drops the range and transport controls in Live mode', async () => {
    const user = userEvent.setup();
    renderRoute('/montagereview');
    await findChips();

    await user.click(within(rangeGroup()).getByRole('button', { name: 'Live' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Zoom in' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Download Video' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument();
    expect(screen.queryByText('Timeline')).not.toBeInTheDocument();
    expect(within(rangeGroup()).getByRole('button', { name: 'Live' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Leaving Live brings the recorded review back.
    await user.click(within(rangeGroup()).getByRole('button', { name: '8 hours' }));
    expect(await screen.findByText('Timeline')).toBeInTheDocument();
  });
});

describe('MontageReviewPage (modern) — transport', () => {
  it('toggles play and pause', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    const play = screen.getByRole('button', { name: 'Play' });
    expect(play).toHaveAttribute('aria-pressed', 'false');

    await user.click(play);
    const pause = await screen.findByRole('button', { name: 'Pause' });
    expect(pause).toHaveAttribute('aria-pressed', 'true');

    await user.click(pause);
    expect(await screen.findByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('picks a playback speed', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    // One dial over legacy's 13 steps; 0 reads as Paused.
    const speed = screen.getByRole('combobox', { name: 'Speed' }) as HTMLSelectElement;
    expect(speed.value).toBe('1');
    expect(within(speed).getByRole('option', { name: 'Paused' })).toHaveValue('0');

    await user.selectOptions(speed, '3');
    await waitFor(() => expect(speed.value).toBe('3'));
  });
});

describe('MontageReviewPage (modern) — monitor selection', () => {
  it('drops a monitor from the grid and the timeline when its chip is off', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    const chips = await findChips();
    await waitFor(() => expect(screen.getAllByText('No Event')).toHaveLength(2));

    await user.click(within(chips).getByRole('button', { name: 'Driveway' }));

    await waitFor(() => expect(screen.getAllByText('No Event')).toHaveLength(1));
    expect(within(chips).getByRole('button', { name: 'Driveway' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // Only the chip is left mentioning it — no cell, no track.
    expect(screen.getAllByText('Driveway')).toHaveLength(1);
  });

  it('honours the shared monitor filter bar', async () => {
    useMonitorFilterStore.getState().setMonitorIds([1]);
    renderRoute('/montagereview');

    const chips = await findChips();
    await waitFor(() => {
      expect(within(chips).queryByRole('button', { name: 'Driveway' })).not.toBeInTheDocument();
    });
    expect(within(chips).getByRole('button', { name: 'Front Door' })).toBeInTheDocument();
  });
});


describe('MontageReviewPage (modern) — event filters', () => {
  it('sends Archive Status / Tags / Notes with the event queries and counts them', async () => {
    const user = userEvent.setup();
    const seen: URLSearchParams[] = [];
    server.use(http.get('*/api/v3/events', ({ request }) => {
      seen.push(new URL(request.url).searchParams);
      return HttpResponse.json({ items: [], total: 0, per_page: 500, current_page: 1, last_page: 1 });
    }));
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.selectOptions(screen.getByLabelText('Archive Status'), 'unarchived');
    await waitFor(() => expect(seen.some((q) => q.get('archived') === 'false')).toBe(true));

    await user.click(screen.getByRole('button', { name: 'Notes Any' }));
    await user.click(screen.getByRole('checkbox', { name: 'Motion' }));
    await user.click(screen.getByRole('checkbox', { name: 'Person' }));
    await waitFor(() => {
      const asked = new Set(seen.map((q) => q.get('notes')));
      expect(asked.has('Motion') && asked.has('person')).toBe(true);
    });

    // Both show on the Filters badge.
    expect(screen.getAllByRole('button', { name: /^Filters/ })[0]).toHaveTextContent('2');
  });

  it('Tags is a multi-select led by No Tag and Any Tag, sent as tag_id with tag_op=in', async () => {
    const user = userEvent.setup();
    const seen: URLSearchParams[] = [];
    server.use(http.get('*/api/v3/events', ({ request }) => {
      seen.push(new URL(request.url).searchParams);
      return HttpResponse.json({ items: [], total: 0, per_page: 500, current_page: 1, last_page: 1 });
    }));
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.click(screen.getByRole('button', { name: 'Tags All Tags' }));
    const list = screen.getByRole('listbox', { name: 'Tags options' });
    const labels = within(list).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'));
    expect(labels.slice(0, 2)).toEqual(['No Tag', 'Any Tag']);

    await user.click(within(list).getByRole('checkbox', { name: 'No Tag' }));
    await waitFor(() => expect(seen.some((q) => q.get('tag_id') === 'none' && q.get('tag_op') === 'in')).toBe(true));
    await user.click(within(list).getByRole('checkbox', { name: 'No Tag' }));
    await user.click(within(list).getByRole('checkbox', { name: 'Any Tag' }));
    await waitFor(() => expect(seen.some((q) => q.get('tag_id') === 'any')).toBe(true));
    expect(useEventsStripStore.getState().terms.tag).toBe('any');
  });
});

describe('MontageReviewPage (modern) — From / To', () => {
  it('the window opens From / To inputs that set it, capped at 24 h', async () => {
    const user = userEvent.setup();
    renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    await user.click(screen.getByRole('button', { name: new RegExp(`^${fmt(WIDE_START)}`) }));
    const from = screen.getByLabelText('From') as HTMLInputElement;
    const to = screen.getByLabelText('To') as HTMLInputElement;
    expect(from.value).toBe('2026-08-01T00:00');

    // A month-wide window, one end edited: legacy keeps a day after it.
    fireEvent.change(from, { target: { value: '2026-08-10T00:00' } });
    await waitFor(() => expect(to.value).toBe('2026-08-11T00:00'));
  });
});

describe('MontageReviewPage (modern) — Events link and fps line', () => {
  it('links to the events list for the reviewed window and the selected monitors (#8248)', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute(`/montagereview${WIDE_RANGE}`);
    await findChips();

    const link = await screen.findByRole('link', { name: 'Events in this window' });
    const url = new URL(link.getAttribute('href')!, 'http://x');
    expect(url.pathname).toBe('/events');
    expect(url.searchParams.get('start')).toBe('2026-08-01T00:00:00');
    expect(url.searchParams.get('end')).toBe('2026-09-01T00:00:00');

    await user.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe('/events'));
    expect(router.state.location.search).toMatchObject({
      monitor_id: [1, 2], start: '2026-08-01T00:00:00', end: '2026-09-01T00:00:00',
    });
  });

  it('drops the Events link in Live mode', async () => {
    const user = userEvent.setup();
    renderRoute('/montagereview');
    await findChips();
    expect(await screen.findByRole('link', { name: 'Events in this window' })).toBeInTheDocument();
    await user.click(within(rangeGroup()).getByRole('button', { name: 'Live' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Events in this window' })).not.toBeInTheDocument());
  });

  it('prints legacy\'s fps line under the wall', async () => {
    renderRoute('/montagereview');
    await findChips();
    expect(await screen.findByTestId('review-fps')).toHaveTextContent('evaluating fps');
  });
});
