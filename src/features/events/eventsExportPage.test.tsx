/**
 * The Export page (`/events/export`, legacy `?view=export`) in both skins,
 * through the real router: which events it lists, the parts, the request.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { makeEvent } from '@/test/fixtures';
import { server, setupMockServer } from '@/test/msw/server';
import { parseEventsExportSearch } from './eventsSearch';

setupMockServer();

let previews: Array<{ where: unknown; sort?: unknown; limit?: number }>;
let exported: unknown;
let total: number;

beforeEach(() => {
  previews = [];
  exported = null;
  total = 2;
  server.use(
    http.post('/api/v3/filters/preview', async ({ request }) => {
      previews.push(await request.json() as (typeof previews)[number]);
      return HttpResponse.json({
        items: [
          makeEvent({ id: 7, name: 'Seven', archived: 1, notes: 'at the door' }),
          makeEvent({ id: 9, name: 'Nine', archived: 0 }),
        ],
        total, per_page: 500, current_page: 1, last_page: 1,
      });
    }),
    http.post('/api/v3/events/export', async ({ request }) => {
      exported = await request.json();
      return new HttpResponse(new Blob(['PK']), {
        headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="zm-events.zip"' },
      });
    }),
  );
  Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:zip'), configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe.each(['classic', 'modern'] as const)('Export page (%s)', (skin) => {
  it('lists the picked events and exports them with the ticked parts', async () => {
    const user = userEvent.setup();
    renderRoute('/events/export?eids=%5B7%2C9%5D&sort=id&dir=asc', { skin });
    const table = await screen.findByTestId('export-events');
    expect(within(table).getAllByRole('row')).toHaveLength(skin === 'classic' ? 4 : 3);
    expect(previews.at(-1)).toEqual({
      where: { match: 'all', rules: [{ field: 'id', op: 'in', value: [7, 9] }] },
      sort: { field: 'id', dir: 'asc' },
    });

    await user.click(screen.getByRole('checkbox', { name: 'Export Image Files' }));
    await user.click(screen.getByRole('button', { name: 'Export' }));
    expect(await screen.findByText(/Export Succeeded/)).toBeInTheDocument();
    expect(exported).toEqual({ ids: [7, 9], include: ['details', 'frames', 'video', 'misc'] });
    expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
  });

  it('sorts through the column headers', async () => {
    const user = userEvent.setup();
    renderRoute('/events/export?eids=7&sort=id&dir=asc', { skin });
    const table = await screen.findByTestId('export-events');
    await user.click(within(table).getByRole('button', { name: /^Cause/ }));
    await waitFor(() => expect(previews.at(-1)?.sort).toEqual({ field: 'cause', dir: 'asc' }));
  });

  it("lists a filter's matches with its limit, and says when 500 is not all", async () => {
    total = 750;
    const terms = encodeURIComponent(JSON.stringify([{ attr: 'Cause', op: '=', val: 'Motion' }]));
    renderRoute(`/events/export?terms=${terms}&limit=600`, { skin });
    expect(await screen.findByTestId('export-cap-notice')).toHaveTextContent('750 events match; only the first 500');
    expect(previews.at(-1)).toMatchObject({
      where: { match: 'all', rules: [{ field: 'cause', op: 'eq', value: 'Motion' }] },
      limit: 600,
    });
  });

  it('exports nothing without a selection', async () => {
    renderRoute('/events/export', { skin });
    expect(await screen.findByRole('button', { name: 'Export' })).toBeDisabled();
    expect(previews).toEqual([]);
  });
});

it('classic shows what the API cannot do, disabled, with the reason', async () => {
  renderRoute('/events/export?eids=7', { skin: 'classic' });
  const table = await screen.findByTestId('export-events');
  expect(screen.getByRole('radio', { name: 'Tar' })).toBeDisabled();
  expect(screen.getByRole('radio', { name: 'Yes' })).toBeDisabled();
  expect(screen.getByText('zm-api builds zip archives only')).toBeInTheDocument();
  expect(screen.getByText('zm-api has no compression setting')).toBeInTheDocument();
  // An archived event carries legacy's star on its id and its name.
  expect(within(table).getByRole('link', { name: '7*' })).toHaveAttribute('href', '/events/7');
  expect(within(table).getByRole('link', { name: 'Seven*' })).toBeInTheDocument();
});

describe('parseEventsExportSearch', () => {
  it('reads eid, eids and a filter; a selection with no usable id stays empty', () => {
    expect(parseEventsExportSearch({ eid: '5' })).toEqual({ eids: 5 });
    expect(parseEventsExportSearch({ eids: '5,6' })).toEqual({ eids: [5, 6] });
    expect(parseEventsExportSearch({ eids: 'x' })).toEqual({ eids: [] });
    expect(parseEventsExportSearch({ filter_id: 3, limit: '10' })).toEqual({ filter_id: 3, limit: 10 });
    expect(parseEventsExportSearch({})).toEqual({});
  });
});
