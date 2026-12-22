import { describe, expect, it, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderWithProviders } from '@/test/render';
import { server, setupMockServer } from '@/test/msw/server';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { MonitorFilterBar } from './MonitorFilterBar';
import { filterMonitors, type MonitorFilterSelections } from './filterMonitors';
import { useAuthStore } from '@/stores/auth';
import type { Monitor } from '@/types';

setupMockServer();

/* -------------------------------------------------------------------------- */
/*  Test fixtures                                                             */
/* -------------------------------------------------------------------------- */

function mk(
  id: number,
  name: string,
  overrides: Partial<Monitor> = {},
): Monitor {
  return {
    id,
    name,
    type: 'Ffmpeg',
    capturing: 'Always',
    analysing: 'Always',
    recording: 'OnMotion',
    enabled: 1,
    ...overrides,
  } as unknown as Monitor;
}

const MONS: Monitor[] = [
  mk(1, 'Front Door',  { capturing: 'Always',   analysing: 'Always', recording: 'OnMotion', type: 'Ffmpeg', path: 'rtsp://192.0.2.10/live' }),
  mk(2, 'Driveway',    { capturing: 'Always',   analysing: 'None',   recording: 'None',     type: 'Libvlc' }),
  mk(3, 'Garage',      { capturing: 'Ondemand', analysing: 'Always', recording: 'Always',   type: 'Ffmpeg', path: 'rtsp://192.0.2.30/live' }),
  mk(4, 'Back Yard',   { capturing: 'None',     analysing: 'None',   recording: 'None',     type: 'Local'  }),
];

const EMPTY_SEL: MonitorFilterSelections = {
  groupIds: [], capturing: [], analysing: [], recording: [], status: [], monitorIds: [],
};

const NO_GROUPS = { groupMembership: new Map<number, Set<number>>() };

/* -------------------------------------------------------------------------- */
/*  Pure filter logic (the new terms are in filterMonitors.test.ts)           */
/* -------------------------------------------------------------------------- */

describe('filterMonitors — pure logic', () => {
  it('passes every monitor when no chip is set', () => {
    expect(filterMonitors(MONS, EMPTY_SEL, NO_GROUPS)).toEqual(MONS);
  });

  it('multi-select within a chip OR-combines (capturing: Always OR Ondemand)', () => {
    const out = filterMonitors(MONS, { ...EMPTY_SEL, capturing: ['Always', 'Ondemand'] }, NO_GROUPS);
    expect(out.map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('different chips AND-combine (Capturing: Always AND Analysing: Always)', () => {
    const out = filterMonitors(
      MONS, { ...EMPTY_SEL, capturing: ['Always'], analysing: ['Always'] }, NO_GROUPS,
    );
    expect(out.map((m) => m.id)).toEqual([1]);
  });

  it('groupIds narrows to the union of selected groups', () => {
    const groupMembership = new Map<number, Set<number>>([
      [10, new Set([1, 2])],
      [20, new Set([3])],
    ]);
    expect(filterMonitors(MONS, { ...EMPTY_SEL, groupIds: [10] }, { groupMembership }).map((m) => m.id))
      .toEqual([1, 2]);
    expect(filterMonitors(MONS, { ...EMPTY_SEL, groupIds: [10, 20] }, { groupMembership }).map((m) => m.id))
      .toEqual([1, 2, 3]);
  });

  it('monitorIds gate restricts to exact ids', () => {
    const out = filterMonitors(MONS, { ...EMPTY_SEL, monitorIds: [2, 4] }, NO_GROUPS);
    expect(out.map((m) => m.id)).toEqual([2, 4]);
  });
});

/* -------------------------------------------------------------------------- */
/*  Component tests                                                           */
/* -------------------------------------------------------------------------- */

describe('MonitorFilterBar — component', () => {
  beforeEach(() => {
    // Fresh store between tests so chip state doesn't leak.
    useMonitorFilterStore.getState().reset();
    localStorage.clear();
    // Pretend we have an authenticated user so the groups query runs.
    useAuthStore.setState({
      accessToken: 't',
      refreshToken: 'r',
      user: { iat: 0, exp: Math.floor(Date.now() / 1000) + 3600, user: 'admin' },
      isAuthenticated: true,
    });
    // Stub groups endpoints to a known shape.
    server.use(
      http.get('/api/v3/groups', () => HttpResponse.json({
        items: [
          { id: 10, name: 'Outdoor', parent_id: null },
          { id: 20, name: 'Indoor', parent_id: null },
          { id: 30, name: 'Gate', parent_id: 10 },
        ],
        total: 3, per_page: 200, current_page: 1, last_page: 1,
      })),
      http.get('/api/v3/groups-monitors', () => HttpResponse.json({
        items: [
          { id: 1, group_id: 10, monitor_id: 1 },
          { id: 2, group_id: 10, monitor_id: 2 },
          { id: 3, group_id: 20, monitor_id: 3 },
          { id: 4, group_id: 30, monitor_id: 4 },
        ],
        total: 4, per_page: 1000, current_page: 1, last_page: 1,
      })),
    );
  });

  it("a chip's accessible name is its visible text: the label and the summary, then the count", async () => {
    renderWithProviders(<MonitorFilterBar monitors={MONS} onChange={() => {}} />);
    // WCAG 2.5.3: what is read must contain what is seen. 'Groups filter'
    // hid the summary; the name is now the content.
    expect(screen.getByRole('button', { name: 'Groups All groups' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /groups filter/i })).not.toBeInTheDocument();
  });

  it("renders legacy's eight terms in legacy's order", async () => {
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={() => {}} />,
    );
    const bar = screen.getByRole('group', { name: 'Monitor filter bar' });
    // Each term, chip or text field, opens with its label in a span.
    const terms = [...bar.querySelectorAll('button[aria-haspopup], label')]
      .map((el) => el.querySelector('span')!.textContent);
    expect(terms).toEqual([
      'Groups', 'Name', 'Capturing', 'Analysing', 'Recording', 'Status', 'Source', 'Monitor',
    ]);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute('placeholder', 'text or regular expression');
    expect(screen.getByRole('textbox', { name: 'Source' })).toHaveAttribute('placeholder', 'text or regular expression');
  });

  it('Name reads a regular expression: ^Drive keeps only Driveway', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(<MonitorFilterBar monitors={MONS} onChange={onChange} />);
    await user.type(screen.getByRole('textbox', { name: 'Name' }), '^Drive');
    await waitFor(() => {
      expect((onChange.mock.calls.at(-1)![0] as Monitor[]).map((m) => m.id)).toEqual([2]);
    });
    expect(useMonitorFilterStore.getState().name).toBe('^Drive');
    expect(screen.getByRole('button', { name: /reset all filters/i })).toBeInTheDocument();
  });

  it('Status lists the runtime states and filters on /monitor-status', async () => {
    server.use(
      http.get('/api/v3/monitor-status', () => HttpResponse.json({
        items: [
          { monitor_id: 1, status: 'Connected', capture_fps: '10', analysis_fps: '0', capture_bandwidth: 0, updated_on: '' },
          { monitor_id: 2, status: 'Running', capture_fps: '0', analysis_fps: '0', capture_bandwidth: 0, updated_on: '' },
          { monitor_id: 3, status: 'Connected', capture_fps: '10', analysis_fps: '0', capture_bandwidth: 0, updated_on: '' },
        ],
        total: 3, per_page: 1000, current_page: 1, last_page: 1,
      })),
    );
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(<MonitorFilterBar monitors={MONS} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: 'Status Any' }));
    const list = await screen.findByRole('listbox', { name: /status options/i });
    expect(within(list).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label')))
      .toEqual(['Unknown', 'Not Running', 'Not Capturing', 'Capturing', 'Deleted']);

    await user.click(within(list).getByLabelText('Not Capturing'));
    await waitFor(() => {
      expect((onChange.mock.calls.at(-1)![0] as Monitor[]).map((m) => m.id)).toEqual([2]);
    });
    expect(useMonitorFilterStore.getState().status).toEqual(['Running']);
  });

  it('places the list fixed under its button, so a scrolling host panel cannot clip it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MonitorFilterBar monitors={MONS} onChange={() => {}} />);
    const button = screen.getByRole('button', { name: 'Capturing Any' });
    button.getBoundingClientRect = () => ({
      top: 100, bottom: 124, left: 300, right: 380, width: 80, height: 24, x: 300, y: 100, toJSON: () => ({}),
    });
    await user.click(button);
    const list = await screen.findByRole('listbox', { name: /capturing options/i });
    expect(list).toHaveClass('fixed');
    expect(list.style.top).toBe('128px');
    expect(list.style.insetInlineStart).toBe('300px');
  });

  it('the Monitor list holds only monitors passing the other terms', async () => {
    useMonitorFilterStore.getState().setCapturing(['None']);
    const user = userEvent.setup();
    renderWithProviders(<MonitorFilterBar monitors={MONS} onChange={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Monitor Any' }));
    const list = await screen.findByRole('listbox', { name: /monitor options/i });
    expect(within(list).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label')))
      .toEqual(['Back Yard']);
  });

  it('selecting a Capturing option narrows the filtered set', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={onChange} />,
    );

    // Initial fire: everything passes.
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    onChange.mockClear();

    await user.click(screen.getByRole('button', { name: 'Capturing Any' }));
    const list = await screen.findByRole('listbox', { name: /capturing options/i });
    await user.click(within(list).getByLabelText('None'));

    await waitFor(() => {
      const lastCall = onChange.mock.calls.at(-1);
      expect(lastCall).toBeDefined();
      expect((lastCall![0] as Monitor[]).map((m) => m.id)).toEqual([4]);
    });
  });

  it('Deleted fetches the soft-deleted monitors on demand and adds them to the result', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    const hits: string[] = [];
    server.use(
      http.get('/api/v3/monitors', ({ request }) => {
        hits.push(new URL(request.url).search);
        return HttpResponse.json({
          items: [...MONS, mk(9, 'Old Gate', { deleted: 1 })],
          total: 5, per_page: 500, current_page: 1, last_page: 1,
        });
      }),
    );
    renderWithProviders(<MonitorFilterBar monitors={MONS} onChange={onChange} />);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    // Nothing asks for deleted rows until the chip does.
    expect(hits).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Status Any' }));
    const list = await screen.findByRole('listbox', { name: /status options/i });
    await user.click(within(list).getByLabelText('Deleted'));

    await waitFor(() => {
      const last = onChange.mock.calls.at(-1)![0] as Monitor[];
      expect(last.map((m) => m.id)).toEqual([9]);
    });
    expect(hits.some((q) => q.includes('include_deleted=true'))).toBe(true);
  });

  it('multi-select inside a chip OR-combines values', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={onChange} />,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    onChange.mockClear();

    await user.click(screen.getByRole('button', { name: 'Capturing Any' }));
    const list = await screen.findByRole('listbox', { name: /capturing options/i });
    await user.click(within(list).getByLabelText('Always'));
    await user.click(within(list).getByLabelText('Ondemand'));

    await waitFor(() => {
      const last = onChange.mock.calls.at(-1)![0] as Monitor[];
      // monitors 1, 2 (Always) and 3 (Ondemand) — not 4 (None).
      expect(last.map((m) => m.id).sort()).toEqual([1, 2, 3]);
    });
  });

  it('different terms AND-combine (Capturing AND Source text)', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={onChange} />,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalled());

    // Capturing: Always
    await user.click(screen.getByRole('button', { name: 'Capturing Any' }));
    await user.click(
      within(await screen.findByRole('listbox', { name: /capturing options/i }))
        .getByLabelText('Always'),
    );
    // Click outside to close before opening Source.
    await user.click(document.body);

    // Source: text over the path. Monitor #3 matches too, but is Ondemand.
    await user.type(screen.getByRole('textbox', { name: 'Source' }), '192.0.2');

    await waitFor(() => {
      const last = onChange.mock.calls.at(-1)![0] as Monitor[];
      expect(last.map((m) => m.id)).toEqual([1]);
    });
  });

  it('a stored group or monitor that no longer exists hides nothing and is not shown as picked', async () => {
    useMonitorFilterStore.setState({ groupIds: [99], monitorIds: [77] });
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(<MonitorFilterBar monitors={MONS} onChange={onChange} />);
    await waitFor(() => {
      expect((onChange.mock.calls.at(-1)![0] as Monitor[]).map((m) => m.id)).toEqual([1, 2, 3, 4]);
    });
    expect(screen.getByRole('button', { name: 'Groups All groups' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Monitor Any' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reset all filters/i })).toBeNull();
  });

  it('shows an active count badge when ≥1 option is selected', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={() => {}} />,
    );

    const capturingBtn = screen.getByRole('button', { name: 'Capturing Any' });
    await user.click(capturingBtn);
    await user.click(
      within(await screen.findByRole('listbox', { name: /capturing options/i }))
        .getByLabelText('Always'),
    );

    // The chip button now exposes a "1 active" aria label on the count badge.
    await waitFor(() => {
      expect(screen.getByLabelText('1 active')).toHaveTextContent('1');
    });
  });

  it('Reset button clears all selections', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={onChange} />,
    );

    // Apply a capturing filter first.
    await user.click(screen.getByRole('button', { name: 'Capturing Any' }));
    await user.click(
      within(await screen.findByRole('listbox', { name: /capturing options/i }))
        .getByLabelText('Always'),
    );

    // Reset button appears once anything is selected.
    const resetBtn = await screen.findByRole('button', { name: /reset all filters/i });
    onChange.mockClear();
    await user.click(resetBtn);

    await waitFor(() => {
      const last = onChange.mock.calls.at(-1)![0] as Monitor[];
      // Everything is back.
      expect(last.map((m) => m.id).sort()).toEqual([1, 2, 3, 4]);
    });
    // And the Reset button disappears.
    expect(screen.queryByRole('button', { name: /reset all filters/i })).toBeNull();
  });

  it('Group chip narrows monitors via the groups-monitors association', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={onChange} />,
    );

    // Wait for the groups + memberships queries to settle so the dropdown
    // has its options.
    await waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });

    await user.click(screen.getByRole('button', { name: 'Groups All groups' }));
    const list = await screen.findByRole('listbox', { name: /groups options/i });
    // Tree order: the child sits indented under its parent.
    expect(within(list).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label')))
      .toEqual(['Indoor', 'Outdoor', 'Gate']);
    expect(within(list).getByLabelText('Gate').closest('li')).toHaveClass('ms-3');
    // "Outdoor" has monitors 1 + 2, and its child group "Gate" has 4.
    await user.click(within(list).getByLabelText('Outdoor'));

    await waitFor(() => {
      const last = onChange.mock.calls.at(-1)![0] as Monitor[];
      expect(last.map((m) => m.id).sort()).toEqual([1, 2, 4]);
    });
  });

  it('selections persist via the Zustand store across remounts', async () => {
    const user = userEvent.setup();
    const onChange1 = vi.fn<(m: Monitor[]) => void>();
    const { unmount } = renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={onChange1} />,
    );
    await user.click(screen.getByRole('button', { name: 'Capturing Any' }));
    await user.click(
      within(await screen.findByRole('listbox', { name: /capturing options/i }))
        .getByLabelText('Always'),
    );
    await waitFor(() => expect(useMonitorFilterStore.getState().capturing).toEqual(['Always']));

    unmount();

    // Remount — selection should still be applied.
    const onChange2 = vi.fn<(m: Monitor[]) => void>();
    renderWithProviders(
      <MonitorFilterBar monitors={MONS} onChange={onChange2} />,
    );
    await waitFor(() => {
      const last = onChange2.mock.calls.at(-1)![0] as Monitor[];
      // Filter still applied: only monitors with capturing=Always.
      expect(last.map((m) => m.id).sort()).toEqual([1, 2]);
    });
  });
});
