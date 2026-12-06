import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import { parseEventsSearch, type EventsSearchParams } from '@/features/events/eventsSearch';

/**
 * The Events strip terms legacy remembers between visits: Monitor, Group,
 * the two Start Date/Time bounds, Notes, Tags and Archived
 * (`views/events.php:44-66`, cookies `zmFilter_MonitorId`, `zmFilter_GroupId`,
 * `zmFilter_StartDateTime`, `zmFilter_EndDateTime`, `eventsNotes`,
 * `eventsTags`, `zmFilterArchived`). Cause, the search box and Storage are
 * not remembered there, so not here either.
 */
export type EventsStripTerms = Pick<
  EventsSearchParams, 'monitor_id' | 'group' | 'start' | 'end' | 'notes' | 'tag' | 'archived'
>;

export const EVENTS_STRIP_KEYS = [
  'monitor_id', 'group', 'start', 'end', 'notes', 'tag', 'archived',
] as const satisfies readonly (keyof EventsStripTerms)[];

/**
 * Only the strip terms, and only values the URL could carry. A hand-edited
 * or older entry in localStorage can hold anything; what does not fit is
 * dropped rather than sent to the server.
 */
export function pickStripTerms(source: unknown): EventsStripTerms {
  if (!source || typeof source !== 'object') return {};
  // The route's own parser, so a stored value is exactly what a URL may hold.
  const parsed = parseEventsSearch(source as Record<string, unknown>);
  const out: Record<string, unknown> = {};
  for (const key of EVENTS_STRIP_KEYS) {
    if (parsed[key] !== undefined) out[key] = parsed[key];
  }
  return out as EventsStripTerms;
}

/** localStorage that never throws: private windows and blocked site data read as empty. */
const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    try {
      const raw = localStorage.getItem(name);
      // A corrupt entry reads as nothing stored, not as an error on the page.
      if (raw !== null) JSON.parse(raw);
      return raw;
    } catch { return null; }
  },
  setItem: (name, value) => {
    try { localStorage.setItem(name, value); } catch { /* storage full or blocked */ }
  },
  removeItem: (name) => {
    try { localStorage.removeItem(name); } catch { /* blocked */ }
  },
};

interface EventsStripState {
  terms: EventsStripTerms;
  /** Remember these strip terms (the whole set, as the strip now shows it). */
  save: (terms: EventsStripTerms) => void;
  /** Forget them (Reset filters). */
  clear: () => void;
}

export const useEventsStripStore = create<EventsStripState>()(
  persist(
    (set) => ({
      terms: {},
      save: (terms) => set({ terms: pickStripTerms(terms) }),
      clear: () => set({ terms: {} }),
    }),
    {
      name: 'zm-events-strip',
      // Per browser, like legacy's cookies: the terms survive a new tab.
      storage: createJSONStorage(() => safeLocalStorage),
      version: 1,
      // Only reached for a stored version other than 1: keep what still fits.
      migrate: (persisted) => ({
        terms: pickStripTerms((persisted as { terms?: unknown } | null)?.terms),
      }),
      merge: (persisted, current) => ({
        ...current,
        terms: pickStripTerms((persisted as { terms?: unknown } | null)?.terms),
      }),
      partialize: (state) => ({ terms: state.terms }),
    },
  ),
);
