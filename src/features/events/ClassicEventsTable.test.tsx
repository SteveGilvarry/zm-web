import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders as render } from '@/test/render';
import userEvent from '@testing-library/user-event';
import type { ZmEvent } from '@/types';

// Replace the router Link with a plain anchor so the table renders without
// a Router context. The QueryClientProvider comes from `renderWithProviders`
// — the table reads ZoneMinder's date/time settings through `useZmConfig`.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, ...rest }: { children: React.ReactNode; to?: string; params?: unknown }) => (
    <a href={to ?? '#'} data-params={params ? JSON.stringify(params) : undefined} {...rest}>
      {children}
    </a>
  ),
}));

const { ClassicEventsTable, WATCH_EVENT_COLUMNS } = await import('./ClassicEventsTable');
const { useEventsColumnsStore } = await import('@/stores/eventsColumns');

// Reset column-visibility to defaults before each test so suite ordering
// can't leak hidden/shown column choices across cases.
beforeEach(() => {
  useEventsColumnsStore.getState().resetDefaults();
});

function makeEvent(over: Partial<ZmEvent> = {}): ZmEvent {
  return {
    id: 1,
    monitor_id: 7,
    storage_id: 1,
    name: 'Event-0001',
    cause: 'Motion',
    start_date_time: '2026-06-01T12:00:00Z',
    end_date_time: null,
    width: 1920,
    height: 1080,
    length: 12,
    frames: 100,
    alarm_frames: 12,
    default_video: '',
    tot_score: 200,
    avg_score: 12,
    max_score: 42,
    archived: 0,
    videoed: 0,
    uploaded: 0,
    emailed: 0,
    messaged: 0,
    executed: 0,
    notes: null,
    state_id: 1,
    orientation: 'ROTATE_0',
    disk_space: 0,
    scheme: 'Deep',
    locked: 0,
    tags: null,
    ...over,
  } as ZmEvent;
}

const noopMonitorLookup = { 7: 'Front Door', 8: 'Driveway' };

describe('ClassicEventsTable — empty state', () => {
  it('shows the "no events match" hint when the events list is empty', () => {
    render(
      <ClassicEventsTable
        events={[]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
      />,
    );
    expect(screen.getByText(/no events match the current filters/i)).toBeInTheDocument();
  });
});

describe('ClassicEventsTable — header', () => {
  it('renders the column headers operators expect', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent()]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
      />,
    );
    const header = screen.getAllByRole('rowgroup')[0]; // <thead>
    const headerScope = within(header);
    // Legacy column order after the checkbox column.
    const labels = within(header).getAllByRole('columnheader').map((th) => th.textContent?.replace(/[▲▼⇵]/g, '').trim());
    expect(labels.slice(1)).toEqual([
      'Id', 'Name', 'Archived', 'Monitor', 'Cause', 'Tags', 'Start Time', 'End Time', 'Duration',
      'Frames', 'Alarm Frames', 'Total Score', 'Avg. Score', 'Max. Score', 'Storage', 'DiskSpace',
    ]);
    expect(headerScope.queryByText('Emailed')).toBeNull();
  });

  it('makes Name / Cause / Monitor / Frames sortable now the backend can order by them', async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent()]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        sortField="cause"
        sortDir="desc"
        onSort={onSort}
      />,
    );
    for (const [label, field] of [
      ['Name', 'name'], ['Cause', 'cause'], ['Monitor', 'monitor_id'], ['Frames', 'frames'],
    ] as const) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
      expect(onSort).toHaveBeenLastCalledWith(field);
    }
    // The active column carries the direction for assistive tech.
    const cause = screen.getByRole('button', { name: /^Cause/ }).closest('th')!;
    expect(cause).toHaveAttribute('aria-sort', 'descending');
    // Tags still has no backend column, so it stays inert; DiskSpace gained
    // one with zm-api#136.
    expect(screen.queryByRole('button', { name: /^Tags/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^DiskSpace/ }));
    expect(onSort).toHaveBeenLastCalledWith('disk_space');
  });

  it('links Frames / Alarm Frames to the frames view and Max Score to the max-score frame', () => {
    render(
      <ClassicEventsTable
        events={[
          makeEvent({ id: 5, frames: 321, alarm_frames: 17, max_score: 99, max_score_frame_id: 44 }),
          makeEvent({ id: 6, max_score: 7, max_score_frame_id: null }),
        ]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
      />,
    );
    // Legacy events.js:108 links Max to `?view=frame&fid=0`; zm-api names the frame.
    const max = screen.getByRole('link', { name: '99' });
    expect(max.getAttribute('href')).toBe('/events/$eventId/frames/$frameId');
    expect(JSON.parse(max.getAttribute('data-params')!)).toEqual({ eventId: '5', frameId: '44' });
    // No id from the backend: frame 0, which the frame view reads as the max.
    expect(JSON.parse(screen.getByRole('link', { name: '7' }).getAttribute('data-params')!)).toEqual({ eventId: '6', frameId: '0' });
    for (const text of ['321', '17']) {
      expect(screen.getByRole('link', { name: text }).getAttribute('href')).toBe('/events/$eventId/frames');
    }
    expect(screen.getAllByRole('link', { name: 'Event-0001' })[0].getAttribute('href')).toBe('/events/$eventId');
  });

  it('shows the storage name and HH:MM:SS duration with a totals footer', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1, length: 65, disk_space: 2048, storage_id: 0 }), makeEvent({ id: 2, length: 5, disk_space: 1024, storage_id: 3 })]}
        monitorLookup={noopMonitorLookup}
        storageName={(id) => (id === 0 ? 'Default' : `Store ${id}`)}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
      />,
    );
    expect(screen.getByText('Default')).toBeInTheDocument();
    expect(screen.getByText('Store 3')).toBeInTheDocument();
    expect(screen.getByText('00:01:05')).toBeInTheDocument();
    expect(screen.getByTestId('events-total-duration').textContent).toBe('00:01:10');
    // ZoneMinder's `human_filesize()`: two decimals, no space, lowercase k.
    expect(screen.getByTestId('events-total-disk-space').textContent).toBe('3.00kB');
    // Legacy links both cells to the event (events.js:110-111).
    expect(screen.getByRole('link', { name: 'Store 3' }).getAttribute('href')).toBe('/events/$eventId');
    expect(screen.getByRole('link', { name: '2.00kB' }).getAttribute('href')).toBe('/events/$eventId');
  });

  it('footers the totals it is given for the whole result instead of the rows', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1, length: 65, disk_space: 2048 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        totals={{ duration: 3600, disk: 1024 ** 2 }}
      />,
    );
    expect(screen.getByTestId('events-total-duration').textContent).toBe('01:00:00');
    expect(screen.getByTestId('events-total-disk-space').textContent).toBe('1.00MB');
  });
});

describe('ClassicEventsTable — rows', () => {
  it('renders one row per event with monitor name + cause + tot/avg/max', () => {
    render(
      <ClassicEventsTable
        events={[
          makeEvent({ id: 1, monitor_id: 7, tot_score: 200, avg_score: 12, max_score: 42 }),
          makeEvent({ id: 2, monitor_id: 8, name: 'Event-0002', cause: 'Alarm', tot_score: 555, avg_score: 33, max_score: 77 }),
        ]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
      />,
    );
    expect(screen.getByText('Front Door')).toBeInTheDocument();
    expect(screen.getByText('Driveway')).toBeInTheDocument();
    // Each event row links via its id
    expect(screen.getAllByRole('link', { name: '1' })[0]).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2' })).toBeInTheDocument();
    // Unique scores from row 2
    expect(screen.getByText('555')).toBeInTheDocument();
    expect(screen.getByText('77')).toBeInTheDocument();
  });

  it('falls back to "Monitor {id}" when the monitor lookup is missing the entry', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1, monitor_id: 99 })]}
        monitorLookup={{}}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
      />,
    );
    expect(screen.getByText('Monitor 99')).toBeInTheDocument();
  });
});

describe('ClassicEventsTable — selection', () => {
  it('marks the row checkbox as checked when its id is in selectedIds', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set([1])}
        onToggleSelected={() => {}}
      />,
    );
    const rowCheckbox = screen.getByRole('checkbox', { name: /select event 1/i }) as HTMLInputElement;
    expect(rowCheckbox.checked).toBe(true);
  });

  it('calls onToggleSelected with the event id when a row checkbox is clicked', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1 }), makeEvent({ id: 2 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={onToggle}
      />,
    );
    await user.click(screen.getByRole('checkbox', { name: /select event 2/i }));
    expect(onToggle).toHaveBeenCalledWith(2);
  });

  it('Select-all toggles every row id when none are selected', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1 }), makeEvent({ id: 2 }), makeEvent({ id: 3 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={onToggle}
      />,
    );
    await user.click(screen.getByRole('checkbox', { name: /select all events/i }));
    expect(onToggle).toHaveBeenCalledTimes(3);
    expect(onToggle.mock.calls.map((c) => c[0]).sort()).toEqual([1, 2, 3]);
  });

  it('Select-all is checked when every row is selected', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1 }), makeEvent({ id: 2 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set([1, 2])}
        onToggleSelected={() => {}}
      />,
    );
    const all = screen.getByRole('checkbox', { name: /select all events/i }) as HTMLInputElement;
    expect(all.checked).toBe(true);
  });
});

describe('ClassicEventsTable — archived / emailed', () => {
  it('renders Yes/No like legacy and shows Emailed once the column is on', () => {
    useEventsColumnsStore.getState().toggle('emailed');
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1, archived: 1, emailed: 0 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
      />,
    );
    expect(screen.getByText('Emailed')).toBeInTheDocument();
    const row = screen.getAllByRole('row')[1];
    const cells = within(row).getAllByRole('cell').map((td) => td.textContent);
    // Legacy repeats the flags in small type under the name (events.js:97).
    expect(cells.slice(1, 5)).toEqual(['1', 'Event-0001Archived', 'Yes', 'No']);
  });
});

describe('ClassicEventsTable — fixed column set (legacy watch table)', () => {
  it('uses the columns prop verbatim and ignores the operator column store', () => {
    // A hidden column in the store must not shrink an explicitly passed set.
    useEventsColumnsStore.getState().toggle('cause');
    render(
      <ClassicEventsTable
        events={[makeEvent()]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={WATCH_EVENT_COLUMNS}
      />,
    );
    const header = screen.getAllByRole('rowgroup')[0];
    const labels = within(header).getAllByRole('columnheader')
      .map((th) => th.textContent?.replace(/[▲▼⇵]/g, '').trim());
    expect(labels.slice(1)).toEqual([
      'Id', 'Name', 'Cause', 'Tags', 'Notes', 'Start Time', 'End Time', 'Duration',
      'Frames', 'Alarm Frames', 'Avg. Score', 'Max. Score',
    ]);
    // Columns the legacy watch table doesn't carry.
    expect(within(header).queryByText('Monitor')).toBeNull();
    expect(within(header).queryByText('Storage')).toBeNull();
    expect(within(header).queryByText('DiskSpace')).toBeNull();
  });

  it('renders the event notes in the Notes cell', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1, notes: 'Forced Web: alarm' })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={WATCH_EVENT_COLUMNS}
      />,
    );
    // Also under the Cause, the way legacy prints it (events.js:104).
    const row = screen.getAllByRole('row')[1];
    const cells = within(row).getAllByRole('cell');
    expect(cells.some((td) => td.textContent === 'Forced Web: alarm')).toBe(true);
  });

  it('leaves the Notes cell empty when the event has none', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1, notes: null })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={['id', 'notes']}
      />,
    );
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells[2]).toHaveTextContent('');
  });
});

describe('ClassicEventsTable — thumbnail placement', () => {
  it('names the thumbnail link after its event, picture or not', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 5 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={['name']}
        showThumbs
      />,
    );
    expect(screen.getByRole('link', { name: 'Event 5' })).toHaveAttribute('data-params', JSON.stringify({ eventId: '5' }));
  });

  it('puts the thumbnail first by default and last with thumbsAtEnd', () => {
    const headers = () =>
      within(screen.getAllByRole('rowgroup')[0]).getAllByRole('columnheader')
        .map((th) => th.textContent?.replace(/[▲▼⇵]/g, '').trim());

    const { unmount } = render(
      <ClassicEventsTable
        events={[makeEvent()]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={['id', 'name']}
        showThumbs
      />,
    );
    expect(headers()).toEqual(['', 'Thumbnail', 'Id', 'Name']);
    unmount();

    render(
      <ClassicEventsTable
        events={[makeEvent()]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={['id', 'name']}
        showThumbs
        thumbsAtEnd
      />,
    );
    expect(headers()).toEqual(['', 'Id', 'Name', 'Thumbnail']);
    // …and the body row follows the header.
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    expect(within(cells[3]).getByRole('img')).toBeInTheDocument();
  });
});

describe('ClassicEventsTable — per-row delete', () => {
  it('replaces the selection column with a Delete column', () => {
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={WATCH_EVENT_COLUMNS}
        onDeleteRow={() => {}}
      />,
    );
    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete event 1' })).toBeInTheDocument();
  });

  it('passes the row id and whether shift was held', async () => {
    const user = userEvent.setup();
    const onDeleteRow = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 1 }), makeEvent({ id: 2 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={() => {}}
        columns={WATCH_EVENT_COLUMNS}
        onDeleteRow={onDeleteRow}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Delete event 2' }));
    expect(onDeleteRow).toHaveBeenLastCalledWith(2, false);

    // Legacy skips the confirmation on shift+click, so the flag has to travel.
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('button', { name: 'Delete event 1' }));
    await user.keyboard('{/Shift}');
    expect(onDeleteRow).toHaveBeenLastCalledWith(1, true);
  });
});

describe('ClassicEventsTable — click to select', () => {
  it('toggles the row when the row itself is clicked', async () => {
    const user = userEvent.setup();
    const onToggleSelected = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 4 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={onToggleSelected}
      />,
    );
    // bootstrap-table's `data-click-to-select`.
    const row = screen.getAllByRole('row')[1];
    await user.click(within(row).getAllByRole('cell').at(-1)!);
    expect(onToggleSelected).toHaveBeenCalledWith(4);
  });

  it('leaves a click on a link or a control alone', async () => {
    const user = userEvent.setup();
    const onToggleSelected = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 4 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={onToggleSelected}
      />,
    );
    await user.click(screen.getByRole('link', { name: 'Event-0001' }));
    expect(onToggleSelected).not.toHaveBeenCalled();

    // The checkbox still toggles, once, through its own handler.
    await user.click(screen.getByRole('checkbox', { name: 'Select event 4' }));
    expect(onToggleSelected).toHaveBeenCalledTimes(1);
  });

  it('opens the event on a double-click, leaving the row selected once', async () => {
    const user = userEvent.setup();
    const onToggleSelected = vi.fn();
    const onOpenEvent = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 4 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={onToggleSelected}
        onOpenEvent={onOpenEvent}
      />,
    );
    const row = screen.getAllByRole('row')[1];
    await user.dblClick(within(row).getAllByRole('cell').at(-1)!);
    expect(onOpenEvent).toHaveBeenCalledWith(4);
    // The second click of the pair does not undo the first: no bulk-bar flicker.
    expect(onToggleSelected).toHaveBeenCalledTimes(1);
  });

  it('lets a double-click on a link or a control do what that control does', async () => {
    const user = userEvent.setup();
    const onToggleSelected = vi.fn();
    const onOpenEvent = vi.fn();
    render(
      <ClassicEventsTable
        events={[makeEvent({ id: 4 })]}
        monitorLookup={noopMonitorLookup}
        selectedIds={new Set()}
        onToggleSelected={onToggleSelected}
        onOpenEvent={onOpenEvent}
      />,
    );
    await user.dblClick(screen.getByRole('link', { name: 'Event-0001' }));
    expect(onOpenEvent).not.toHaveBeenCalled();
    await user.dblClick(screen.getByRole('checkbox', { name: 'Select event 4' }));
    expect(onOpenEvent).not.toHaveBeenCalled();
    expect(onToggleSelected).toHaveBeenCalledTimes(2);
  });
});
