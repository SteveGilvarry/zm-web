import { apiErrorMessage } from '@/api/client';
import { createZone, listZonesForMonitor, updateZone, type CreateZonePayload, type Zone } from '@/api/zones';

/** `object_coords` is in both zone requests but not in `CreateZonePayload`. */
type ZoneCopy = CreateZonePayload & { object_coords: string | null };

/** Every setting of a zone; the polygon is copied as stored, not re-serialised. */
export function zoneCopy(z: Zone): ZoneCopy {
  return {
    name: z.name, type: z.type, units: z.units, coords: z.coords, num_coords: z.num_coords,
    object_coords: z.object_coords ?? null,
    check_method: z.check_method,
    min_pixel_threshold: z.min_pixel_threshold ?? null,
    max_pixel_threshold: z.max_pixel_threshold ?? null,
    min_alarm_pixels: z.min_alarm_pixels ?? null,
    max_alarm_pixels: z.max_alarm_pixels ?? null,
    filter_x: z.filter_x ?? null,
    filter_y: z.filter_y ?? null,
    min_filter_pixels: z.min_filter_pixels ?? null,
    max_filter_pixels: z.max_filter_pixels ?? null,
    min_blob_pixels: z.min_blob_pixels ?? null,
    max_blob_pixels: z.max_blob_pixels ?? null,
    min_blobs: z.min_blobs ?? null,
    max_blobs: z.max_blobs ?? null,
    alarm_rgb: z.alarm_rgb ?? null,
    overload_frames: z.overload_frames,
    extend_alarm_frames: z.extend_alarm_frames,
  };
}

/**
 * Legacy `cloneZones` (`actions/monitor.php`): give a new monitor the zones
 * of the one it was cloned from. The API gives every new monitor a default
 * zone, where legacy skips it when zones are cloned, so the first copy is
 * written over it. A source with no zones leaves the default alone.
 *
 * One zone failing does not stop the others; the failures come back as
 * `{ zone, message }` for the operator. Throws only when a list cannot load.
 */
export async function copyZones(fromId: number, toId: number): Promise<Array<{ zone: string; message: string }>> {
  const all = { page: 1, page_size: 1000 };
  const source = (await listZonesForMonitor(fromId, all)).items;
  if (source.length === 0) return [];
  const spare = (await listZonesForMonitor(toId, all)).items.map((z) => z.id);
  const failures: Array<{ zone: string; message: string }> = [];
  for (const z of source) {
    try {
      // Taken off the list only once written, so a failed copy leaves the default for the next one.
      if (spare.length > 0) {
        await updateZone(spare[0], zoneCopy(z));
        spare.shift();
      } else {
        await createZone(toId, zoneCopy(z));
      }
    } catch (e) {
      failures.push({ zone: z.name, message: apiErrorMessage(e) });
    }
  }
  return failures;
}
