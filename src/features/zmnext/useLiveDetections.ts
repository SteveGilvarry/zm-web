import { useCallback, useEffect, useRef, useState } from 'react';
import { streamMonitorDetections, type LiveBox, type LiveDetections } from '@/api/zmnext';
import { ApiClientError, type ServerSentEvent } from '@/api/client';
import { useEventStream } from '@/hooks/useEventStream';

/** The detector says nothing about an empty frame, so silence clears the boxes. */
export const BOXES_CLEAR_MS = 1_000;

export interface DetectionBoxes {
  /** Objects, with a label. */
  detection: LiveBox[];
  /** Regions that moved. */
  motion: LiveBox[];
  /** zm-api refused to send them, so having none says nothing. */
  refused?: boolean;
}

const NONE: DetectionBoxes = { detection: [], motion: [] };

/**
 * The boxes to draw over a zm-next monitor's live picture right now. Objects
 * and motion come in separate events, so each replaces and clears only its
 * own. Enable it only while something shows them: it holds a stream open.
 */
export function useLiveDetections(monitorId: number, enabled = true): DetectionBoxes {
  const [boxes, setBoxes] = useState(NONE);
  const timers = useRef<Partial<Record<keyof DetectionBoxes, ReturnType<typeof setTimeout>>>>({});
  useEffect(() => {
    const running = timers.current;
    return () => { Object.values(running).forEach(clearTimeout); };
  }, []);

  const onEvent = useCallback((event: ServerSentEvent) => {
    const kind = event.event;
    if (kind !== 'detection' && kind !== 'motion') return;
    let found: LiveBox[];
    try {
      found = (JSON.parse(event.data) as LiveDetections).boxes;
    } catch {
      return;
    }
    setBoxes((old) => ({ ...old, [kind]: found, refused: undefined }));
    clearTimeout(timers.current[kind]);
    timers.current[kind] = setTimeout(() => setBoxes((old) => ({ ...old, [kind]: [] })), BOXES_CLEAR_MS);
  }, []);

  useEventStream(
    `monitor-detections-${monitorId}`,
    enabled,
    async (signal, emit) => {
      try {
        await streamMonitorDetections(monitorId, signal, emit);
      } catch (e) {
        if (e instanceof ApiClientError) setBoxes((old) => ({ ...old, refused: true }));
        throw e;
      }
    },
    onEvent,
  );
  return boxes;
}
