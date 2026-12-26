import type { TabDef } from '@/features/monitors/editor/fields';
import type { ZoneSettingField } from '@/features/zones/zoneSettings';

/**
 * What zm-next doesn't use of a monitor. ZoneMinder's own capture process
 * (zmc) reads these columns; zm-api builds a zm-next worker from the path,
 * the sign-in, the frame size, Capturing, Analysing, Recording, the storage
 * area and the zones (zm-api `service/zmnext/pipeline.rs`). A column that
 * zm-api or this UI reads for itself is not here, whatever the engine: PTZ,
 * ONVIF events, the secondary path, orientation, the viewing defaults.
 *
 * Keys are the field keys of both skins' editors, virtual ones included.
 */
export const ZMNEXT_IGNORED_FIELDS: ReadonlySet<string> = new Set([
  // General
  'function', 'decoding_enabled', 'linked_monitors', '_triggers',
  // Source: zm-next opens Path as an RTSP URL
  'decoding', 'device', 'channel', 'format', 'palette', 'v4l_multi_buffer', 'v4l_captures_per_frame',
  'protocol', 'method', 'host', 'port', 'sub_path', 'options',
  'decoder', 'decoder_hw_accel_name', 'decoder_hw_accel_device',
  'colours', 'deinterlacing', 'max_fps', 'alarm_max_fps', 'brightness', 'contrast', 'hue', 'colour',
  // Analysis
  'analysis_source', 'analysis_image', 'analysis_fps_limit', 'ref_blend_perc', 'alarm_ref_blend_perc',
  'analysis_update_delay', 'use_amcrest_api',
  'audio_detection', 'audio_threshold', '_audio_level', 'audio_alarm_score',
  // Recording: zm-next stores what the camera sends, with server-wide limits
  'recording_source', 'video_writer', 'save_jpe_gs', 'record_audio', '_record_audio', 'output_codec', 'encoder',
  '_encoder_template', 'encoder_parameters', 'encoder_hw_accel_name', 'encoder_hw_accel_device',
  'output_container', 'wall_clock_timestamps', 'event_close_mode', 'event_prefix',
  'section_length', 'section_length_warn', 'min_section_length', 'event_start_command', 'event_end_command',
  // Buffers
  'image_buffer_count', 'max_image_buffer_count', 'warmup_count', 'pre_event_count', 'post_event_count',
  'stream_replay_buffer', 'alarm_frame_count', '_ram',
  // Viewing: the servers zmc feeds
  'rtsp_server', 'rtsp_stream_name', 'janus_enabled', 'janus_audio_enabled', 'restream',
  'go2rtc_enabled', 'go2rtc_disable_back_channel', 'rtsp2_web_enabled', 'rtsp2_web_type', 'stream_channel',
  'janus_profile_override', 'janus_rtsp_session_timeout', 'rtsp_user',
  // Timestamp: zmc burns it into the picture
  'label_format', 'label_x', 'label_y', 'label_size',
  // ONVIF: only what zmc's own listener reads
  'onvif_options', 'soap_wsa_compl', 'onvif_alarm_text',
  // Control: zmtrack.pl follows zmc's motion
  'track_motion', 'track_delay', 'return_location', 'return_delay', 'modect_during_ptz',
  // MQTT, Misc
  'mqtt_enabled', 'mqtt_subscriptions',
  'exif', 'signal_check_points', 'signal_check_colour', 'motion_frame_skip', 'fps_report_interval', 'startup_delay',
]);

/**
 * What zm-next doesn't use of a zone while the monitor has no pipeline of its
 * own stored: its detector reads the polygon, the type and the minimum pixel
 * threshold. A stored pipeline can hold a `zones` stage, which reads the rest.
 */
export const ZMNEXT_IGNORED_ZONE_FIELDS: ReadonlySet<ZoneSettingField> = new Set<ZoneSettingField>([
  'check_method', 'max_pixel_threshold', 'min_alarm_pixels', 'max_alarm_pixels', 'filter_x', 'filter_y',
  'min_filter_pixels', 'max_filter_pixels', 'min_blob_pixels', 'max_blob_pixels', 'min_blobs', 'max_blobs',
  'alarm_rgb', 'overload_frames', 'extend_alarm_frames',
]);

/** The tabs without the `ignored` fields, and without a heading or a tab that had nothing else. */
export function withoutFields(tabs: TabDef[], ignored: ReadonlySet<string>): TabDef[] {
  if (ignored.size === 0) return tabs;
  return tabs
    .map((tab) => {
      const left = tab.fields.filter((f) => !ignored.has(f.key));
      return { ...tab, fields: left.filter((f, i) => f.kind !== 'group' || (left[i + 1] && left[i + 1].kind !== 'group')) };
    })
    .filter((tab) => tab.panel || tab.navigatesTo || tab.fields.some((f) => f.kind !== 'group'));
}
