import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { descPageWindow, fetchFramesPage } from './framesFetch';

describe('descPageWindow', () => {
  it('maps a newest-first page onto oldest-first row offsets', () => {
    // 120 frames, 25 a page: page 1 is rows 95..119, page 5 is rows 0..19.
    expect(descPageWindow(120, 1, 25)).toEqual({ start: 95, end: 120 });
    expect(descPageWindow(120, 2, 25)).toEqual({ start: 70, end: 95 });
    expect(descPageWindow(120, 5, 25)).toEqual({ start: 0, end: 20 });
  });

  it('is empty past the last page', () => {
    expect(descPageWindow(120, 6, 25)).toEqual({ start: 0, end: 0 });
    expect(descPageWindow(0, 1, 25)).toEqual({ start: 0, end: 0 });
  });
});

const server = setupServer();
let requests: URLSearchParams[] = [];
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => { server.resetHandlers(); requests = []; });
afterAll(() => server.close());

/** zm-api's `/frames`: oldest first, paginated, with gaps in frame ids as Bulk frames leave them. */
function stubFrames(total: number) {
  const all = Array.from({ length: total }, (_, i) => ({ event_id: 7, frame_id: (i + 1) * 2, type: 'Normal', score: 0, time_stamp: '', delta: '0' }));
  server.use(http.get('/api/v3/frames', ({ request }) => {
    const q = new URL(request.url).searchParams;
    requests.push(q);
    const per = Number(q.get('page_size'));
    const page = Number(q.get('page'));
    return HttpResponse.json({
      items: all.slice((page - 1) * per, page * per),
      total, per_page: per, current_page: page, last_page: Math.max(1, Math.ceil(total / per)),
    });
  }));
}

describe('fetchFramesPage', () => {
  it('newest first by default, as legacy ajax/frames.php sorts FrameId DESC', async () => {
    stubFrames(60);
    const out = await fetchFramesPage(7, 1, 25, 'desc');
    expect(out.items.map((f) => f.frame_id)).toEqual(Array.from({ length: 25 }, (_, i) => (60 - i) * 2));
    expect(out).toMatchObject({ total: 60, per_page: 25, current_page: 1, last_page: 3 });
  });

  it('a page that straddles two server pages joins them', async () => {
    stubFrames(60);
    const out = await fetchFramesPage(7, 2, 25, 'desc');
    // Rows 10..34, newest first: frames 35..11.
    expect(out.items.map((f) => f.frame_id / 2)).toEqual(Array.from({ length: 25 }, (_, i) => 35 - i));
  });

  it('the last newest-first page holds the oldest frames, short', async () => {
    stubFrames(60);
    const out = await fetchFramesPage(7, 3, 25, 'desc');
    expect(out.items.map((f) => f.frame_id / 2)).toEqual(Array.from({ length: 10 }, (_, i) => 10 - i));
  });

  it('an empty event answers one request and no rows', async () => {
    stubFrames(0);
    const out = await fetchFramesPage(7, 1, 25, 'desc');
    expect(out.items).toEqual([]);
    expect(requests).toHaveLength(1);
  });

  it('oldest first passes the page straight through', async () => {
    stubFrames(60);
    const out = await fetchFramesPage(7, 2, 25, 'asc');
    expect(out.items.map((f) => f.frame_id / 2)).toEqual(Array.from({ length: 25 }, (_, i) => 26 + i));
    expect(requests).toHaveLength(1);
  });

  it('All (page size 0) is every frame, in the order asked for', async () => {
    stubFrames(3);
    expect((await fetchFramesPage(7, 1, 0, 'desc')).items.map((f) => f.frame_id)).toEqual([6, 4, 2]);
    expect((await fetchFramesPage(7, 1, 0, 'asc')).items.map((f) => f.frame_id)).toEqual([2, 4, 6]);
  });
});
