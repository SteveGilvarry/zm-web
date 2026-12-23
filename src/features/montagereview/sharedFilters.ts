import type { EventsStripTerms } from '@/stores/eventsStrip';
import { notesFromSearch, notesToSearch, tagsFromSearch, tagsToSearch } from '@/features/events/eventsSearch';
import { REVIEW_ANY_TAG, REVIEW_NO_TAG, type ReviewEventFilters } from './useReviewEvents';

/**
 * The events list's remembered strip terms as Montage Review's filters.
 * The two pages spell No Tag and Any Tag differently.
 */
export function reviewFiltersFromStrip(terms: EventsStripTerms): ReviewEventFilters {
  return {
    archived: terms.archived === undefined ? 'all' : terms.archived ? 'archived' : 'unarchived',
    tagIds: tagsFromSearch(terms).map((p) => (p === 'none' ? REVIEW_NO_TAG : p === 'any' ? REVIEW_ANY_TAG : p)),
    notes: notesFromSearch(terms),
  };
}

/** The inverse; a filter that is off is `undefined`. */
export function reviewFiltersToStrip(
  filters: ReviewEventFilters,
): Pick<EventsStripTerms, 'archived' | 'tag' | 'notes'> {
  return {
    archived: filters.archived === 'all' ? undefined : filters.archived === 'archived',
    tag: tagsToSearch(filters.tagIds.map((id) => (id === REVIEW_NO_TAG ? 'none' : id === REVIEW_ANY_TAG ? 'any' : id))),
    notes: notesToSearch(filters.notes),
  };
}
