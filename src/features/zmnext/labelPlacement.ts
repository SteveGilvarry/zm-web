import type { LiveBox } from '@/api/zmnext';

export interface LabelPlacement {
  /** The box's corner that shows at its top left, in fractions of the frame. */
  x: number;
  y: number;
  /** SVG transform that turns text upright again. */
  upright: string;
  /** How far the box's top edge is from the top of the picture as shown, 0 to 1. */
  top: number;
}

/**
 * Where a box's label goes. The boxes are drawn in the sensor's frame and
 * turned with the video, which would leave the text sideways or mirrored on
 * a camera with an orientation set.
 */
export function labelPlacement(box: LiveBox, orientation?: string | null): LabelPlacement {
  const { x, y, w, h } = box;
  switch ((orientation ?? '').replace(/[_\s]/g, '').toLowerCase()) {
    case 'rotate90': return { x, y: y + h, upright: 'rotate(-90)', top: x };
    case 'rotate180': return { x: x + w, y: y + h, upright: 'rotate(180)', top: 1 - y - h };
    case 'rotate270': return { x: x + w, y, upright: 'rotate(90)', top: 1 - x - w };
    case 'fliphori':
    case 'fliphorizontal': return { x: x + w, y, upright: 'scale(-1 1)', top: y };
    case 'flipvert':
    case 'flipvertical': return { x, y: y + h, upright: 'scale(1 -1)', top: 1 - y - h };
    default: return { x, y, upright: '', top: y };
  }
}
