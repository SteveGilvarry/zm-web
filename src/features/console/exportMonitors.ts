import { useMutation } from '@tanstack/react-query';
import { getAllMonitors } from '@/api/monitors';
import { useToast } from '@/components/common/toastStore';
import { listGroupMonitors, listGroups, type Group, type GroupMonitor } from '@/api/groups';
import { listZonesForMonitor, type Zone } from '@/api/zones';
import { getVersion } from '@/api/system';
import { isDeleted, type Monitor } from '@/types';
import { downloadText } from './consoleTable';

/**
 * Legacy's export keys (`exportMonitorsJSON`, ajax/console.php): the
 * `$defaults` of web/includes/Monitor.php in their order, less the fields
 * legacy drops as instance-specific (Id, Deleted, ServerId, StorageId,
 * Sequence, ZoneCount). Each names the zm-api field that carries it.
 * `null` means zm-api serves no such field: Pass and ONVIF_Password are
 * never sent, OutputCodecName has no column in the API, initial_scale is
 * a PHP-side value. Those keys are left out rather than made up. GroupIds
 * comes from the group memberships instead.
 */
export const MONITOR_EXPORT_KEYS: ReadonlyArray<readonly [string, string | null]> = [
  ['Name', 'name'], ['Notes', 'notes'], ['ManufacturerId', 'manufacturer_id'], ['ModelId', 'model_id'],
  ['Type', 'type'], ['DeviceClass', 'device_class'], ['Capturing', 'capturing'], ['Analysing', 'analysing'],
  ['Recording', 'recording'], ['RecordingSource', 'recording_source'], ['AnalysisSource', 'analysis_source'],
  ['AnalysisImage', 'analysis_image'], ['Enabled', 'enabled'], ['Decoding', 'decoding'],
  ['WhatDisplay', 'what_display'], ['RTSP2WebEnabled', 'rtsp2_web_enabled'], ['DefaultPlayer', 'default_player'],
  ['StreamChannel', 'stream_channel'], ['Go2RTCEnabled', 'go2rtc_enabled'],
  ['Go2RTCDisableBackChannel', 'go2rtc_disable_back_channel'], ['JanusEnabled', 'janus_enabled'],
  ['JanusAudioEnabled', 'janus_audio_enabled'], ['Janus_Profile_Override', 'janus_profile_override'],
  ['Restream', 'restream'], ['RTSP_User', 'rtsp_user'], ['Janus_RTSP_Session_Timeout', 'janus_rtsp_session_timeout'],
  ['LinkedMonitors', 'linked_monitors'], ['Triggers', 'triggers'], ['EventStartCommand', 'event_start_command'],
  ['EventEndCommand', 'event_end_command'], ['ONVIF_URL', 'onvif_url'], ['ONVIF_Events_Path', 'onvif_events_path'],
  ['ONVIF_Username', 'onvif_username'], ['ONVIF_Password', null], ['ONVIF_Options', 'onvif_options'],
  ['ONVIF_Alarm_Text', 'onvif_alarm_text'], ['ONVIF_Event_Listener', 'onvif_event_listener'],
  ['ONVIF_Event_Tags', 'onvif_event_tags'], ['use_Amcrest_API', 'use_amcrest_api'], ['Device', 'device'],
  ['Channel', 'channel'], ['Format', 'format'], ['V4LMultiBuffer', 'v4l_multi_buffer'],
  ['V4LCapturesPerFrame', 'v4l_captures_per_frame'], ['Protocol', 'protocol'], ['Method', 'method'],
  ['Host', 'host'], ['Port', 'port'], ['SubPath', 'sub_path'], ['Path', 'path'], ['SecondPath', 'second_path'],
  ['Options', 'options'], ['User', 'user'], ['Pass', null], ['Width', 'width'], ['Height', 'height'],
  ['Colours', 'colours'], ['Palette', 'palette'], ['Orientation', 'orientation'], ['Deinterlacing', 'deinterlacing'],
  ['Decoder', 'decoder'], ['DecoderHWAccelName', 'decoder_hw_accel_name'],
  ['DecoderHWAccelDevice', 'decoder_hw_accel_device'], ['SaveJPEGs', 'save_jpe_gs'], ['VideoWriter', 'video_writer'],
  ['OutputCodecName', null], ['Encoder', 'encoder'], ['EncoderHWAccelName', 'encoder_hw_accel_name'],
  ['EncoderHWAccelDevice', 'encoder_hw_accel_device'], ['OutputContainer', 'output_container'],
  ['EncoderParameters', 'encoder_parameters'], ['WallClockTimestamps', 'wall_clock_timestamps'],
  ['RecordAudio', 'record_audio'], ['AudioDetection', 'audio_detection'], ['AudioThreshold', 'audio_threshold'],
  ['AudioAlarmScore', 'audio_alarm_score'], ['Brightness', 'brightness'], ['Contrast', 'contrast'], ['Hue', 'hue'],
  ['Colour', 'colour'], ['EventPrefix', 'event_prefix'], ['LabelFormat', 'label_format'], ['LabelX', 'label_x'],
  ['LabelY', 'label_y'], ['LabelSize', 'label_size'], ['ImageBufferCount', 'image_buffer_count'],
  ['MaxImageBufferCount', 'max_image_buffer_count'], ['WarmupCount', 'warmup_count'],
  ['PreEventCount', 'pre_event_count'], ['PostEventCount', 'post_event_count'],
  ['StreamReplayBuffer', 'stream_replay_buffer'], ['AlarmFrameCount', 'alarm_frame_count'],
  ['SectionLength', 'section_length'], ['SectionLengthWarn', 'section_length_warn'],
  ['MinSectionLength', 'min_section_length'], ['EventCloseMode', 'event_close_mode'],
  ['MotionFrameSkip', 'motion_frame_skip'], ['AnalysisFPSLimit', 'analysis_fps_limit'],
  ['AnalysisUpdateDelay', 'analysis_update_delay'], ['MaxFPS', 'max_fps'], ['AlarmMaxFPS', 'alarm_max_fps'],
  ['FPSReportInterval', 'fps_report_interval'], ['RefBlendPerc', 'ref_blend_perc'],
  ['AlarmRefBlendPerc', 'alarm_ref_blend_perc'], ['Controllable', 'controllable'], ['ControlId', 'control_id'],
  ['ControlDevice', 'control_device'], ['ControlAddress', 'control_address'],
  ['AutoStopTimeout', 'auto_stop_timeout'], ['TrackMotion', 'track_motion'], ['TrackDelay', 'track_delay'],
  ['ReturnLocation', 'return_location'], ['ReturnDelay', 'return_delay'], ['ModectDuringPTZ', 'modect_during_ptz'],
  ['DefaultRate', 'default_rate'], ['DefaultScale', 'default_scale'], ['SignalCheckPoints', 'signal_check_points'],
  ['SignalCheckColour', 'signal_check_colour'], ['WebColour', 'web_colour'], ['Exif', 'exif'],
  ['Refresh', 'refresh'], ['DefaultCodec', 'default_codec'], ['GroupIds', null], ['Latitude', 'latitude'],
  ['Longitude', 'longitude'], ['RTSPServer', 'rtsp_server'], ['RTSPStreamName', 'rtsp_stream_name'],
  ['SOAP_wsa_compl', 'soap_wsa_compl'], ['Importance', 'importance'], ['MQTT_Enabled', 'mqtt_enabled'],
  ['MQTT_Subscriptions', 'mqtt_subscriptions'], ['StartupDelay', 'startup_delay'], ['initial_scale', null],
];

/** Zone.php `$defaults`, less Id and MonitorId. */
export const ZONE_EXPORT_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['Name', 'name'], ['Type', 'type'], ['Units', 'units'], ['NumCoords', 'num_coords'], ['Coords', 'coords'],
  ['Area', 'area'], ['AlarmRGB', 'alarm_rgb'], ['CheckMethod', 'check_method'],
  ['MinPixelThreshold', 'min_pixel_threshold'], ['MaxPixelThreshold', 'max_pixel_threshold'],
  ['MinAlarmPixels', 'min_alarm_pixels'], ['MaxAlarmPixels', 'max_alarm_pixels'], ['FilterX', 'filter_x'],
  ['FilterY', 'filter_y'], ['MinFilterPixels', 'min_filter_pixels'], ['MaxFilterPixels', 'max_filter_pixels'],
  ['MinBlobPixels', 'min_blob_pixels'], ['MaxBlobPixels', 'max_blob_pixels'], ['MinBlobs', 'min_blobs'],
  ['MaxBlobs', 'max_blobs'], ['OverloadFrames', 'overload_frames'], ['ExtendAlarmFrames', 'extend_alarm_frames'],
  ['ObjectCoords', 'object_coords'],
];

export const MONITORS_EXPORT_FILENAME = 'zm_monitors_export.json';

export interface MonitorsExport {
  version: string;
  exported: string;
  monitors: Array<Record<string, unknown> & { Groups: string[]; GroupIds: number[]; Zones: Record<string, unknown>[] }>;
}

function pick(row: object, keys: ReadonlyArray<readonly [string, string | null]>, extra: Record<string, unknown> = {}) {
  const src = row as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [legacy, api] of keys) {
    if (legacy in extra) out[legacy] = extra[legacy];
    else if (api != null && api in src) out[legacy] = src[api];
  }
  return out;
}

/**
 * PHP `date('c')`: whole seconds and the local offset, as legacy stamps
 * `exported`. `offsetMinutes` is `Date#getTimezoneOffset` (west positive).
 */
export function isoLocal(at: Date, offsetMinutes: number = at.getTimezoneOffset()): string {
  const local = new Date(at.getTime() - offsetMinutes * 60_000);
  const sign = offsetMinutes <= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${local.toISOString().slice(0, 19)}${sign}${hh}:${mm}`;
}

/**
 * Legacy's export document: `{version, exported, monitors[]}`, live monitors
 * in Sequence order, each under ZoneMinder's column names with its group
 * names and its zones.
 */
export function buildMonitorsExport(input: {
  version: string;
  now: Date;
  monitors: Monitor[];
  zonesByMonitor: Record<number, Zone[]>;
  groups: Group[];
  groupMonitors: GroupMonitor[];
}): MonitorsExport {
  const groupName = new Map(input.groups.map((g) => [g.id, g.name]));
  const groupsOf = new Map<number, string[]>();
  const groupIdsOf = new Map<number, number[]>();
  for (const gm of input.groupMonitors) {
    // Monitor::GroupIds reads Groups_Monitors as it stands; the names
    // only cover groups that still exist.
    if (!groupIdsOf.has(gm.monitor_id)) groupIdsOf.set(gm.monitor_id, []);
    groupIdsOf.get(gm.monitor_id)!.push(gm.group_id);
    const name = groupName.get(gm.group_id);
    if (name == null) continue;
    if (!groupsOf.has(gm.monitor_id)) groupsOf.set(gm.monitor_id, []);
    groupsOf.get(gm.monitor_id)!.push(name);
  }
  const live = input.monitors
    .filter((m) => !isDeleted(m))
    .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0) || a.id - b.id);
  return {
    version: input.version,
    exported: isoLocal(input.now),
    monitors: live.map((m) => {
      const GroupIds = groupIdsOf.get(m.id) ?? [];
      return {
        ...pick(m, MONITOR_EXPORT_KEYS, { GroupIds }),
        GroupIds,
        Groups: groupsOf.get(m.id) ?? [],
        Zones: (input.zonesByMonitor[m.id] ?? []).map((z) => pick(z, ZONE_EXPORT_KEYS)),
      };
    }),
  };
}

/** Fetch everything the export needs and build it. */
export async function fetchMonitorsExport(now: Date = new Date()): Promise<MonitorsExport> {
  const [monitors, groups, groupMonitors, version] = await Promise.all([
    getAllMonitors(),
    listGroups({ page: 1, page_size: 1000 }),
    listGroupMonitors({ page: 1, page_size: 10000 }),
    getVersion(),
  ]);
  const live = monitors.filter((m) => !isDeleted(m));
  const zones = await Promise.all(
    live.map((m) => listZonesForMonitor(m.id, { page: 1, page_size: 1000 }).then((r) => [m.id, r.items] as const)),
  );
  return buildMonitorsExport({
    version: version.version,
    now,
    monitors: live,
    zonesByMonitor: Object.fromEntries(zones),
    groups: groups.items,
    groupMonitors: groupMonitors.items,
  });
}

/**
 * Console EXPORT (console.js `exportMonitors`), shared by both skins: the
 * whole fleet's config, not the table's visible cells, as a download.
 */
export function useExportMonitors() {
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: () => fetchMonitorsExport(),
    onSuccess: (doc) => downloadText(MONITORS_EXPORT_FILENAME, JSON.stringify(doc, null, 4), 'application/json'),
    onError: toast.apiError,
  });
  return { exportMonitors: () => mutation.mutate(), isPending: mutation.isPending };
}
