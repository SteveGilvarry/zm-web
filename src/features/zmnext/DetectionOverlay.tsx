import { useEffect, useState, type RefObject } from 'react';
import type { Monitor } from '@/types';
import type { LiveBox } from '@/api/zmnext';
import { displayDimensions, stageVideoStyle } from '@/features/monitors/orientation';
import { useMeasuredBox } from '@/features/monitors/useStageFit';
import { labelPlacement } from './labelPlacement';
import { useLiveDetections, type DetectionBoxes as Boxes } from './useLiveDetections';

interface DetectionOverlayProps {
  monitor: Monitor;
  /** The `<video>` underneath, for the shape of the picture it is playing. */
  videoRef: RefObject<HTMLVideoElement | null>;
  fullscreen: boolean;
}

const LABEL_PX = 12;

/**
 * The size of the picture that is playing. The boxes are fractions of the
 * camera's frame, and a sub stream may have another shape than the monitor.
 */
function useFrameSize(videoRef: RefObject<HTMLVideoElement | null>, monitor: Monitor): [number, number] {
  const [size, setSize] = useState<[number, number] | null>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const read = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) setSize([video.videoWidth, video.videoHeight]);
    };
    read();
    // Fires when the size is first known, and again if the stream changes it.
    video.addEventListener('resize', read);
    return () => video.removeEventListener('resize', read);
  }, [videoRef]);
  return size ?? [monitor.width || 1920, monitor.height || 1080];
}

/** zm-next's detection boxes over the watch page's live picture. */
export function DetectionOverlay({ monitor, videoRef, fullscreen }: DetectionOverlayProps) {
  const boxes = useLiveDetections(monitor.id);
  const frame = useFrameSize(videoRef, monitor);
  return <DetectionBoxes monitor={monitor} boxes={boxes} frame={frame} fullscreen={fullscreen} />;
}

/**
 * The boxes themselves, over a picture of `frame`'s shape. The SVG is laid out and
 * turned exactly as the `<video>` is, and fits its frame the way
 * `object-contain` does, so a box lands on the picture whichever stream is
 * playing. White with a dark edge: on this page colour means state.
 */
export function DetectionBoxes({ monitor, boxes, frame: [w, h], fullscreen = false }: {
  monitor: Monitor;
  boxes: Boxes;
  frame: [number, number];
  fullscreen?: boolean;
}) {
  const [measureRef, measured] = useMeasuredBox<SVGSVGElement>();

  // Frame units per CSS pixel, so labels keep one size on every stage. A
  // turned element measures with its sides swapped.
  const { rotated } = displayDimensions(monitor);
  const [boxW, boxH] = rotated ? [measured.height, measured.width] : [measured.width, measured.height];
  const unit = boxW > 0 && boxH > 0 ? Math.max(w / boxW, h / boxH) : w / 1000;
  const fontSize = LABEL_PX * unit;

  const rect = (box: LiveBox) => ({ x: box.x * w, y: box.y * h, width: box.w * w, height: box.h * h, fill: 'none' });

  return (
    <svg
      ref={measureRef}
      data-testid="detection-overlay"
      aria-hidden
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="xMidYMid meet"
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={stageVideoStyle(monitor, fullscreen)}
    >
      {boxes.motion.map((box, i) => (
        <g key={`motion-${i}`} data-testid="motion-box">
          <rect {...rect(box)} stroke="black" strokeOpacity={0.6} strokeWidth={3 * unit} />
          <rect {...rect(box)} stroke="white" strokeWidth={unit} strokeDasharray={`${4 * unit} ${4 * unit}`} />
        </g>
      ))}
      {boxes.detection.map((box, i) => {
        const at = labelPlacement(box, monitor.orientation);
        const label = [
          box.label,
          box.confidence != null ? `${Math.round(box.confidence * 100)}%` : null,
        ].filter(Boolean).join(' ');
        // Above the box, or inside it when the box touches the top.
        const shownHeight = rotated ? w : h;
        const below = at.top * shownHeight < fontSize * 1.4;
        return (
          <g key={`detection-${i}`} data-testid="detection-box">
            <rect {...rect(box)} stroke="black" strokeOpacity={0.6} strokeWidth={4 * unit} />
            <rect {...rect(box)} stroke="white" strokeWidth={2 * unit} />
            {label && (
              <text
                transform={`translate(${at.x * w} ${at.y * h}) ${at.upright}`.trim()}
                x={below ? 4 * unit : 0}
                y={below ? fontSize * 1.2 : -fontSize * 0.4}
                fontSize={fontSize}
                fontWeight={500}
                fill="white"
                stroke="black"
                strokeOpacity={0.8}
                strokeWidth={3 * unit}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
