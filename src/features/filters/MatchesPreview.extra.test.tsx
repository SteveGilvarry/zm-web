/**
 * MatchesPreview — the toolbar verbs the first suite did not press: Export
 * matches (the whole match set into the Export dialog), and the archive /
 * unarchive halves of Execute now, including the "nothing to act on" guard.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import type { FilterQuery } from '@/api/filters';
import type { Monitor } from '@/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, search, ...rest }: { children: React.ReactNode; to?: string; search?: unknown }) => (
    <a href={to ?? '#'} data-search={JSON.stringify(search)} {...rest}>{children}</a>
  ),
}));
const { MatchesPreview } = await import('./MatchesPreview');

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test',
    user: { user: 'admin', iat: 0, exp: 0 } as never, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); useToastStore.getState().clear(); });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

const monitors = [{ id: 1, name: 'Front Door' }] as unknown as Monitor[];
const events = [
  { id: 11, monitor_id: 1, storage_id: 0, name: 'Event 11', cause: 'Motion', start_date_time: '2026-05-24T12:00:00Z', end_date_time: '2026-05-24T12:00:30Z', length: '30.00', frames: 90, alarm_frames: 3, tot_score: 12, avg_score: 4, max_score: 9, disk_space: 2048, archived: 0 },
  { id: 12, monitor_id: 9, storage_id: 2, name: 'Event 12', cause: 'Motion', start_date_time: '2026-05-24T12:01:00Z', end_date_time: '2026-05-24T12:01:30Z', length: '30.00', frames: 90, alarm_frames: 1, tot_score: 4, avg_score: 2, max_score: 3, disk_space: 1024, archived: 1 },
];

/** Terms every preview can run server-side. */
const query: FilterQuery = { terms: [{ attr: 'Cause', op: '=', val: 'Motion' }], sort_field: '', limit: '0' };

function stubPreview(items: unknown[] = events) {
  server.use(
    http.post('/api/v3/filters/preview', () =>
      HttpResponse.json({ items, total: items.length, per_page: 50, current_page: 1, last_page: 1 })),
  );
}

const noActions = { archive: false, unarchive: false, delete: false };

/* ======================================================================== */
/*  Export matches                                                          */
/* ======================================================================== */

describe('MatchesPreview — export', () => {
  it('exports the whole match set through the Export dialog, as a zip under the server name', async () => {
    const user = userEvent.setup();
    const pageSizes: string[] = [];
    server.use(http.post('/api/v3/filters/preview', ({ request }) => {
      pageSizes.push(new URL(request.url).searchParams.get('page_size') ?? '');
      return HttpResponse.json({ items: events, total: 2, per_page: 500, current_page: 1, last_page: 1 });
    }));
    let exportBody: unknown = null;
    server.use(http.post('/api/v3/events/export', async ({ request }) => {
      exportBody = await request.json();
      return new HttpResponse(new Blob(['PK']), {
        headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="zm-events-1.zip"' },
      });
    }));
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:zip'), configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    const downloads: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });

    renderWithProviders(<MatchesPreview query={query} monitors={monitors} actions={noActions} />);
    // No need to list the matches first: legacy goes straight to the export view.
    await user.click(screen.getByRole('button', { name: /export matches/i }));
    await waitFor(() => expect(screen.getByText('Export the following 2 events:')).toBeInTheDocument());
    expect(pageSizes).toEqual(['500']);
    expect(screen.getByText('Front Door')).toBeInTheDocument();
    expect(screen.queryByTestId('export-cap-notice')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(downloads).toEqual(['zm-events-1.zip']));
    expect(exportBody).toEqual({ ids: [11, 12], include: ['details', 'frames', 'images', 'video', 'misc'] });
    expect(screen.getByText(/Export Succeeded/)).toBeInTheDocument();
    click.mockRestore();
  });

  it('pages backwards as well as forwards through server results', async () => {
    const user = userEvent.setup();
    const pages: number[] = [];
    server.use(http.post('/api/v3/filters/preview', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page') ?? 1);
      pages.push(page);
      return HttpResponse.json({
        items: [{ ...events[0], id: 100 + page, name: `Event on page ${page}` }],
        total: 120, per_page: 50, current_page: page, last_page: 3,
      });
    }));
    renderWithProviders(<MatchesPreview query={query} monitors={monitors} actions={noActions} />);

    await user.click(screen.getByRole('button', { name: /preview matches/i }));
    await waitFor(() => expect(screen.getByText('Event on page 1')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /previous page/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /next page/i }));
    await waitFor(() => expect(screen.getByText('Event on page 2')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /previous page/i }));
    await waitFor(() => expect(screen.getByText('Event on page 1')).toBeInTheDocument());
    expect(pages).toEqual([1, 2, 1]);
  });

  it('says when more than 500 events match and only the first 500 go', async () => {
    const user = userEvent.setup();
    server.use(http.post('/api/v3/filters/preview', () =>
      HttpResponse.json({ items: events, total: 750, per_page: 500, current_page: 1, last_page: 2 })));
    renderWithProviders(<MatchesPreview query={query} monitors={monitors} actions={noActions} />);

    await user.click(screen.getByRole('button', { name: /export matches/i }));
    expect(await screen.findByTestId('export-cap-notice')).toHaveTextContent(
      '750 events match; only the first 500 can be exported at once.',
    );
  });

  it('falls back to the client evaluator for terms the preview cannot run', async () => {
    const user = userEvent.setup();
    let pageSize = '';
    server.use(http.get('/api/v3/events', ({ request }) => {
      pageSize = new URL(request.url).searchParams.get('page_size') ?? '';
      return HttpResponse.json({ items: events, total: 2, per_page: 500, current_page: 1, last_page: 1 });
    }));
    const regex: FilterQuery = { terms: [{ attr: 'Name', op: '=~', val: '11$' }], sort_field: '', limit: '0' };
    renderWithProviders(<MatchesPreview query={regex} monitors={monitors} actions={noActions} />);

    await user.click(screen.getByRole('button', { name: /export matches/i }));
    expect(await screen.findByText('Export the following 1 event:')).toBeInTheDocument();
    expect(pageSize).toBe('500');
  });

  // The 2026-12-06 browser review saw modern offer every event ("500 events:
  // 562 events match") for `Tags = test AND StartDateTime >= -7 days`, which
  // matches nothing. The export resolves the tag to its event ids first, so
  // the request must carry that condition and the date beside it.
  it('keeps every term when one is server-side only, after the preview was listed', async () => {
    const user = userEvent.setup();
    const previewBodies: unknown[] = [];
    const tagLookups: string[] = [];
    server.use(
      http.get('/api/v3/events', ({ request }) => {
        const tag = new URL(request.url).searchParams.get('tag_id');
        if (tag) tagLookups.push(tag);
        return HttpResponse.json({ items: events, total: 2, per_page: 500, current_page: 1, last_page: 1 });
      }),
      http.post('/api/v3/filters/preview', async ({ request }) => {
        previewBodies.push(await request.json());
        return HttpResponse.json({ items: [], total: 0, per_page: 500, current_page: 1, last_page: 1 });
      }),
    );
    const tagged: FilterQuery = {
      terms: [
        { attr: 'Tags', op: '=', val: '3' },
        { cnj: 'and', attr: 'StartDateTime', op: '>=', val: '-7 days' },
      ],
      sort_field: 'StartDateTime',
      sort_asc: '1',
      limit: '0',
    };
    renderWithProviders(<MatchesPreview query={tagged} monitors={monitors} actions={noActions} />);

    await user.click(screen.getByRole('button', { name: /preview matches/i }));
    expect(await screen.findByText(/Server preview cannot run this filter/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /export matches/i }));
    expect(await screen.findByText('Export the following 0 events:')).toBeInTheDocument();
    expect(screen.queryByTestId('export-cap-notice')).toBeNull();
    expect(tagLookups).toEqual(['3']);
    expect(previewBodies).toEqual([expect.objectContaining({
      where: {
        match: 'all',
        rules: [
          { field: 'id', op: 'in', value: [11, 12] },
          { field: 'start_time', op: 'gte', value: expect.any(String) },
        ],
      },
    })]);
  });

  it('classic links to the export page with the terms, sort and limit', () => {
    renderWithProviders(
      <MatchesPreview variant="classic" query={{ ...query, sort_field: 'Id', sort_asc: '1', limit: '20' }} monitors={monitors} actions={noActions} />,
    );
    const link = screen.getByRole('link', { name: /export matches/i });
    expect(link).toHaveAttribute('href', '/events/export');
    expect(JSON.parse(link.getAttribute('data-search') ?? '{}')).toEqual({
      terms: JSON.stringify(query.terms), sort: 'id', dir: 'asc', limit: 20,
    });
  });
});

/* ======================================================================== */
/*  Execute now — archive / unarchive                                       */
/* ======================================================================== */

describe('MatchesPreview — execute archive and unarchive', () => {
  it('archives every listed event after the confirm names the count', async () => {
    const user = userEvent.setup();
    stubPreview();
    const patched: Array<{ id: string; body: unknown }> = [];
    server.use(http.patch('/api/v3/events/:id', async ({ params, request }) => {
      patched.push({ id: String(params.id), body: await request.json() });
      return HttpResponse.json({ id: Number(params.id) });
    }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderWithProviders(
      <MatchesPreview
        query={query}
        monitors={monitors}
        actions={{ archive: true, unarchive: false, delete: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: /preview matches/i }));
    await waitFor(() => expect(screen.getByText('Event 11')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /execute/i }));

    await waitFor(() => expect(patched).toHaveLength(2));
    expect(confirm).toHaveBeenCalledWith('Archive 2 listed events?');
    expect(patched.map((p) => p.id)).toEqual(['11', '12']);
    expect(patched[0].body).toMatchObject({ archived: true });
    await waitFor(() =>
      expect(useToastStore.getState().toasts.some((t) => /Applied to 2 event/.test(t.message))).toBe(true));
  });

  it('is enabled by the ticked action alone, listing the matches before it asks', async () => {
    const user = userEvent.setup();
    stubPreview();
    const patched: string[] = [];
    server.use(http.patch('/api/v3/events/:id', ({ params }) => {
      patched.push(String(params.id));
      return HttpResponse.json({ id: Number(params.id) });
    }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderWithProviders(
      <MatchesPreview query={query} monitors={monitors} actions={{ archive: true, unarchive: false, delete: false }} />,
    );
    const execute = screen.getByRole('button', { name: /execute/i });
    expect(execute).toBeEnabled();
    await user.click(execute);

    await waitFor(() => expect(confirm).toHaveBeenCalledWith('Archive 2 listed events?'));
    await waitFor(() => expect(patched).toEqual(['11', '12']));
    expect(screen.getByText('Event 11')).toBeInTheDocument();
  });

  it('unarchives when that is the draft action', async () => {
    const user = userEvent.setup();
    stubPreview();
    const bodies: unknown[] = [];
    server.use(http.patch('/api/v3/events/:id', async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json({ id: 1 });
    }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderWithProviders(
      <MatchesPreview
        query={query}
        monitors={monitors}
        actions={{ archive: false, unarchive: true, delete: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: /preview matches/i }));
    await waitFor(() => expect(screen.getByText('Event 11')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /execute/i }));

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(confirm).toHaveBeenCalledWith('Unarchive 2 listed events?');
    expect(bodies[0]).toMatchObject({ archived: false });
  });

  it('sends nothing when the confirm is declined', async () => {
    const user = userEvent.setup();
    stubPreview();
    let patchHits = 0;
    server.use(http.patch('/api/v3/events/:id', () => { patchHits++; return HttpResponse.json({ id: 1 }); }));
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    renderWithProviders(
      <MatchesPreview
        query={query}
        monitors={monitors}
        actions={{ archive: true, unarchive: false, delete: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: /preview matches/i }));
    await waitFor(() => expect(screen.getByText('Event 11')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /execute/i }));
    expect(patchHits).toBe(0);
  });

  it('reports a failed execute through the toast rail', async () => {
    const user = userEvent.setup();
    stubPreview();
    server.use(http.patch('/api/v3/events/:id', () =>
      HttpResponse.json({ kind: 'FORBIDDEN', error_message: 'read only' }, { status: 403 })));
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderWithProviders(
      <MatchesPreview
        query={query}
        monitors={monitors}
        actions={{ archive: true, unarchive: false, delete: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: /preview matches/i }));
    await waitFor(() => expect(screen.getByText('Event 11')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /execute/i }));

    await waitFor(() =>
      expect(useToastStore.getState().toasts.some((t) => t.tone === 'error')).toBe(true));
  });

  it('hides Execute entirely from an operator without events:Edit', async () => {
    const user = userEvent.setup();
    stubPreview();
    useAuthStore.setState({ user: { iat: 0, exp: 0, user: 'viewer', perms: { events: 'View' } } as never });

    renderWithProviders(
      <MatchesPreview
        query={query}
        monitors={monitors}
        actions={{ archive: true, unarchive: false, delete: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: /preview matches/i }));
    await waitFor(() => expect(screen.getByText('Event 11')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /execute/i })).toBeNull();

    useAuthStore.setState({ user: { user: 'admin', iat: 0, exp: 0 } as never });
  });

  it('View matches deep-links Montage Review when a review search is supplied', async () => {
    stubPreview();
    renderWithProviders(
      <MatchesPreview
        query={query}
        monitors={monitors}
        actions={noActions}
        reviewSearch={{ monitor_id: 1 }}
      />,
    );
    expect(screen.getByRole('link', { name: /view matches/i })).toHaveAttribute('href', '/montagereview');
  });
});
