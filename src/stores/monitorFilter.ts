import { create } from 'zustand';
import { persist, type PersistStorage } from 'zustand/middleware';
import { filterStorage } from './filterStorage';

/**
 * State for the shared <MonitorFilterBar/> mounted on Console, Montage, and
 * Montage Review. Each chip stores the SELECTED option set; an empty array
 * means "no filter applied" (i.e. every value passes).
 *
 * Selections persist across pages and browser sessions, as legacy's
 * `zmFilter_*` cookies do (see `filterStorage`). A stored id can outlive the
 * group or monitor it names; `useMonitorFilter` and `useMonitorFilterRow`
 * ignore those, so a leftover pick cannot hide cameras.
 */
export interface MonitorFilterState {
  /** Selected group ids. Empty = "all groups". */
  groupIds: number[];
  /** Name text or regular expression. Empty = no name filter. */
  name: string;
  /** Selected `Monitor.capturing` values. */
  capturing: string[];
  /** Selected `Monitor.analysing` values. */
  analysing: string[];
  /** Selected `Monitor.recording` values. */
  recording: string[];
  /** Selected runtime status tokens (`Unknown`, `NotRunning`, `Running`, `Connected`, `Deleted`). */
  status: string[];
  /** Source text or regular expression, over the host or device and the path. */
  source: string;
  /** Selected monitor ids (rare — usually narrowed by attribute instead). */
  monitorIds: number[];

  setGroupIds: (v: number[]) => void;
  setName: (v: string) => void;
  setCapturing: (v: string[]) => void;
  setAnalysing: (v: string[]) => void;
  setRecording: (v: string[]) => void;
  setStatus: (v: string[]) => void;
  setSource: (v: string) => void;
  setMonitorIds: (v: number[]) => void;

  /** Clear every chip back to "all". */
  reset: () => void;
}

const EMPTY: Omit<
  MonitorFilterState,
  | 'setGroupIds'
  | 'setName'
  | 'setCapturing'
  | 'setAnalysing'
  | 'setRecording'
  | 'setStatus'
  | 'setSource'
  | 'setMonitorIds'
  | 'reset'
> = {
  groupIds: [],
  name: '',
  capturing: [],
  analysing: [],
  recording: [],
  status: [],
  source: '',
  monitorIds: [],
};

export const useMonitorFilterStore = create<MonitorFilterState>()(
  persist(
    (set) => ({
      ...EMPTY,
      setGroupIds:   (v) => set({ groupIds: v }),
      setName:       (v) => set({ name: v }),
      setCapturing:  (v) => set({ capturing: v }),
      setAnalysing:  (v) => set({ analysing: v }),
      setRecording:  (v) => set({ recording: v }),
      setStatus:     (v) => set({ status: v }),
      setSource:     (v) => set({ source: v }),
      setMonitorIds: (v) => set({ monitorIds: v }),
      reset: () => set({ ...EMPTY }),
    }),
    {
      name: 'zm-monitor-filter',
      storage: filterStorage as PersistStorage<Partial<MonitorFilterState>>,
      // Version 1: Status holds runtime states and Source is text. A tab
      // still holding the old config-state tokens or driver types drops them.
      version: 1,
      // Only called for a stored version other than 1, which is version 0.
      migrate: (persisted) => ({
        ...(persisted as Partial<MonitorFilterState>),
        status: [],
        source: '',
        name: '',
      }),
      partialize: (state) => ({
        groupIds: state.groupIds,
        name: state.name,
        capturing: state.capturing,
        analysing: state.analysing,
        recording: state.recording,
        status: state.status,
        source: state.source,
        monitorIds: state.monitorIds,
      }),
    },
  ),
);
