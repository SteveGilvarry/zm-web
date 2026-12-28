import { useCallback, useState } from 'react';
import type { Zone } from '@/api/zones';
import type { Monitor } from '@/types';
import { ZonesPicture } from '@/features/zones/ZonesPicture';
import { resolveZonePlayer, type ZonePlayerResolved } from '@/features/zones/useZonePlayer';
import { DetectionBoxes } from '../DetectionOverlay';
import type { DetectionBoxes as Boxes } from '../useLiveDetections';

/**
 * The camera with its zones, and what is being found drawn over WebRTC. HLS
 * plays seconds behind the boxes and stills are older still, so they get none.
 */
export function DetectionPicture({ monitor, frame, zones, boxes, onZoneClick, canEdit, videoTry = '' }: {
  monitor: Monitor;
  frame: { width: number; height: number };
  zones: Zone[];
  boxes: Boxes;
  onZoneClick: (id: number) => void;
  canEdit: boolean;
  /** A video that failed is tried again when this changes. */
  videoTry?: string;
}) {
  const [failedTry, setFailedTry] = useState<string | null>(null);
  const onPlayerFailed = useCallback(() => setFailedTry(videoTry), [videoTry]);
  const player: ZonePlayerResolved = failedTry === videoTry ? 'stills'
    : resolveZonePlayer('', monitor.default_player) === 'hls' ? 'hls' : 'webrtc';

  return (
    <ZonesPicture
      monitor={monitor}
      frame={frame}
      zones={zones}
      onZoneClick={onZoneClick}
      canEditMonitor={canEdit}
      player={player}
      onPlayerFailed={onPlayerFailed}
      outlineOnly
    >
      {player === 'webrtc' && <DetectionBoxes monitor={monitor} boxes={boxes} frame={[monitor.width || 1920, monitor.height || 1080]} />}
    </ZonesPicture>
  );
}
