import { getAllFramesForEvent, listFrames, type Frame } from '@/api/frames';
import type { PaginatedResponse } from '@/types';

export type FramesOrder = 'asc' | 'desc';

/**
 * The oldest-first row offsets `[start, end)` that make up page `page` of a
 * newest-first listing of `total` rows, `pageSize` to a page.
 */
export function descPageWindow(total: number, page: number, pageSize: number): { start: number; end: number } {
  const end = Math.max(0, total - (page - 1) * pageSize);
  const start = Math.max(0, total - page * pageSize);
  return end > start ? { start, end } : { start: 0, end: 0 };
}

/**
 * One page of an event's frames by Frame Id, newest first (`desc`, legacy's
 * default: `ajax/frames.php` sorts `FrameId DESC` when the table asks for no
 * order) or oldest first. zm-api's `/frames` only lists oldest first and
 * takes no sort, so a newest-first page asks for the total, then the one or
 * two oldest-first pages it overlaps, and turns the slice round. Page size
 * 0 is legacy's "All".
 */
export async function fetchFramesPage(
  eventId: number,
  page: number,
  pageSize: number,
  order: FramesOrder,
): Promise<PaginatedResponse<Frame>> {
  if (pageSize === 0) {
    const all = await getAllFramesForEvent(eventId);
    const items = order === 'desc' ? all.reverse() : all;
    return { items, total: items.length, per_page: items.length, current_page: 1, last_page: 1 };
  }
  if (order === 'asc') return listFrames({ event_id: eventId, page, page_size: pageSize });

  const { total } = await listFrames({ event_id: eventId, page: 1, page_size: 1 });
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const { start, end } = descPageWindow(total, page, pageSize);
  let items: Frame[] = [];
  if (end > start) {
    const first = Math.floor(start / pageSize) + 1;
    const last = Math.floor((end - 1) / pageSize) + 1;
    const pages = await Promise.all(
      Array.from({ length: last - first + 1 }, (_, i) => listFrames({ event_id: eventId, page: first + i, page_size: pageSize })),
    );
    const offset = start - (first - 1) * pageSize;
    items = pages.flatMap((p) => p.items).slice(offset, offset + (end - start)).reverse();
  }
  return { items, total, per_page: pageSize, current_page: page, last_page: lastPage };
}
