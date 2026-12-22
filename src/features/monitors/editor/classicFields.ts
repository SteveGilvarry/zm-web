/**
 * The classic skin's monitor-editor catalogue: legacy `monitor.php`
 * (ZoneMinder 1.39.41) tab by tab — the same tab order, field order,
 * English labels and widget per row as the PHP form renders, so an
 * operator moving from the PHP UI finds every control where it was.
 *
 * Same field keys as the modern catalogue in `fields.ts` (both edit one
 * draft); only the presentation differs. Rows left out, so the gap is
 * visible rather than faked:
 *
 *  - Probe (no endpoint)
 *  - Id on a new monitor (`CreateMonitorRequest` has no `id`)
 *
 * Analysis Image Opacity and the Object Detection columns are in the
 * request but in no legacy form and read by no 1.39.41 daemon, so neither
 * editor offers them.
 *
 * Labels are built through `t` with literal keys like `buildTabs`.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  isSet, encoderFitsCodec, defaultPlayerOptions, playerOffered, streamChannelOptions,
  streamsThroughServer, encoderHasTemplates, monitorExists, encoderParamsDiagnostic,
  type FieldDef, type FieldValue, type FieldVisibility, type TabDef, type Translate,
} from './fields';
import { V4L2_CHANNEL_OPTIONS, V4L2_FORMAT_OPTIONS, v4l2PaletteOptions } from './v4l2';

/** Encoder names `monitor.php` offers, in its order. */
const ENCODERS = [
  'libx264', 'h264', 'h264_nvenc', 'h264_omx', 'h264_qsv', 'h264_vaapi', 'h264_v4l2m2m',
  'libx265', 'hevc_nvenc', 'hevc_qsv', 'hevc_vaapi',
  'libvpx-vp9', 'vp9-qsv', 'libsvtav1', 'libaom-av1', 'av1_qsv', 'av1_vaapi', 'av1_nvenc',
];

/** Decoder names `monitor.php` offers, in its order (`vp9_qsv` is labelled `vp9-qsv` there). */
const DECODERS: Array<[string, string]> = [
  ['libx264', 'libx264'], ['h264', 'h264'], ['h264_cuvid', 'h264_cuvid'], ['h264_nvmpi', 'h264_nvmpi'],
  ['h264_mmal', 'h264_mmal'], ['h264_omx', 'h264_omx'], ['h264_qsv', 'h264_qsv'], ['h264_vaapi', 'h264_vaapi'],
  ['h264_v4l2m2m', 'h264_v4l2m2m'], ['libx265', 'libx265'], ['hevc', 'hevc'], ['hevc_cuvid', 'hevc_cuvid'],
  ['hevc_nvmpi', 'hevc_nvmpi'], ['hevc_qsv', 'hevc_qsv'], ['hevc_vaapi', 'hevc_vaapi'], ['vp8_nvmpi', 'vp8_nvmpi'],
  ['libvpx-vp9', 'libvpx-vp9'], ['vp9_qsv', 'vp9-qsv'], ['vp9_cuvid', 'vp9_cuvid'], ['vp9_nvmpi', 'vp9_nvmpi'],
  ['vp9_v4l2m2m', 'vp9_v4l2m2m'], ['libsvtav1', 'libsvtav1'], ['libaom-av1', 'libaom-av1'], ['libdav1d', 'libdav1d'],
  ['av1', 'av1'], ['av1_qsv', 'av1_qsv'], ['av1_cuvid', 'av1_cuvid'],
];

/** The legacy page builds its tab list from these (`monitor.php` `$tabs`). */
const notWebSite = (d: Record<string, FieldValue>) => d.type !== 'WebSite';
const notSpeaker = (d: Record<string, FieldValue>) => d.device_class !== 'Speaker';
const hasSecondPath = (d: Record<string, FieldValue>) => isSet(d.second_path);
const encodes = (d: Record<string, FieldValue>) => Number(d.video_writer) === 1;
const janusOn = (d: Record<string, FieldValue>) => Number(d.janus_enabled) === 1;
/** monitor.js `Analysing_onChange`: Motion Detection None hides the analysis rows. */
const analysisOn = (d: Record<string, FieldValue>) => d.analysing !== 'None';
/** `AudioDetection_onChange`: the threshold and score need detection ticked (and analysis on). */
const audioDetectionOn = (d: Record<string, FieldValue>) => analysisOn(d) && Number(d.audio_detection) === 1;
/** `updateRestreamVisibility`: Use RTSP Restream needs RTSP Server and a streaming service on. */
const restreamOffered = (d: Record<string, FieldValue>) => Number(d.rtsp_server) === 1
  && [d.janus_enabled, d.go2rtc_enabled, d.rtsp2_web_enabled].some((v) => Number(v) === 1);

export function buildClassicTabs(t: Translate): TabDef[] {
  const ENABLED_DISABLED = [
    { value: 1, label: t('Enabled') },
    { value: 0, label: t('Disabled') },
  ];
  const STREAMING: FieldVisibility = { types: ['Ffmpeg'] };
  const SECONDS = t('seconds');
  const FRAMES = t('frames');

  const DEINTERLACE = [
    { value: 0x00000000, label: t('Disabled') },
    { value: 0x00001E04, label: t('Four field motion adaptive - Soft') },
    { value: 0x00001404, label: t('Four field motion adaptive - Medium') },
    { value: 0x00000A04, label: t('Four field motion adaptive - Hard') },
    { value: 0x00000001, label: t('Discard') },
    { value: 0x00000002, label: t('Linear') },
    { value: 0x00000003, label: t('Blend') },
    { value: 0x00000205, label: t('Blend (25%)') },
  ];
  const DEINTERLACE_V4L2 = [
    ...DEINTERLACE,
    { value: 0x02000000, label: 'V4L2: Capture top field only' },
    { value: 0x03000000, label: 'V4L2: Capture bottom field only' },
    { value: 0x07000000, label: 'V4L2: Alternate fields (Bob)' },
    { value: 0x01000000, label: 'V4L2: Progressive' },
    { value: 0x04000000, label: 'V4L2: Interlaced' },
  ];

  /** `$fastblendopts` / `$fastblendopts_alarm` — the box has ZM_FAST_IMAGE_BLENDS on. */
  const BLEND = [
    { value: 0, label: t('No blending') }, { value: 1, label: '1.5625%' }, { value: 3, label: '3.125%' },
    { value: 6, label: t('6.25% (Indoor)') }, { value: 12, label: t('12.5% (Outdoor)') },
    { value: 25, label: '25%' }, { value: 50, label: '50%' },
  ];
  const ALARM_BLEND = [
    { value: 0, label: t('No blending (Alarm lasts forever)') }, { value: 1, label: '1.5625%' },
    { value: 3, label: '3.125%' }, { value: 6, label: '6.25%' }, { value: 12, label: '12.5%' },
    { value: 25, label: '25%' }, { value: 50, label: t('50% (Alarm lasts a moment)') },
  ];

  const SYSTEM_EDIT = { feature: 'system', level: 'Edit', reason: t('Requires System edit permission') } as const;
  const CAUTION = t('CAUTION: See the help text');

  const sectionWarn: FieldDef = { kind: 'checkbox', key: 'section_length_warn', label: t('Warn if exceeded') };

  return [
    {
      id: 'general',
      label: t('General'),
      fields: [
        { kind: 'undelete', key: 'deleted', label: t('Monitor is Deleted, Undelete?'),
          visibleIf: (_d, stored) => isSet(stored.deleted) },
        { kind: 'text', key: 'name', label: t('Name'), required: true },
        { kind: 'textarea', key: 'notes', label: t('Notes'), rows: () => 4 },
        { kind: 'select', key: 'device_class', label: t('Device Class'),
          options: [{ value: 'Camera', label: t('Camera') }, { value: 'Speaker', label: t('Speaker') }] },
        { kind: 'manufacturer-select', key: 'manufacturer_id', label: t('Manufacturer') },
        { kind: 'model-select', key: 'model_id', label: t('Model') },
        { kind: 'server-select', key: 'server_id', label: t('Server') },
        { kind: 'select', key: 'type', label: t('Source Type'),
          options: [
            { value: 'Local', label: t('Local') }, { value: 'Remote', label: t('Remote') },
            { value: 'File', label: t('File') }, { value: 'Ffmpeg', label: t('Ffmpeg') },
            { value: 'WebSite', label: t('Web Site') }, { value: 'VNC', label: t('VNC') },
          ],
          storedOnlyOptions: [
            { value: 'cURL', label: t('cURL (removed)') },
          ] },
        { kind: 'groups', key: '_groups', label: t('Groups'), virtual: true },
        { kind: 'triggers', key: '_triggers', label: t('Triggers'), virtual: true },
      ],
    },
    {
      id: 'source',
      label: t('Source'),
      fields: [
        { kind: 'select', key: 'capturing', label: t('Capturing'), helpLink: 'OPTIONS_CAPTURING',
          help: t('None: no capture process. On Demand: the process waits for a viewer (live view, thumbnail or RTSP server client) before connecting to the camera. Always: it connects at once and stays connected.'),
          options: [
            { value: 'None', label: t('None') }, { value: 'Ondemand', label: t('On Demand') },
            { value: 'Always', label: t('Always') },
          ] },

        // Local (V4L2)
        { kind: 'text', key: 'device', label: t('Device Path'), show: { types: ['Local'] },
          pattern: /^(|\/dev\/[\w/.-]+)$/, patternHelp: t('Device must be set to a valid value') + ' (e.g. /dev/video0)' },
        { kind: 'select', key: 'channel', label: t('Device Channel'), show: { types: ['Local'] },
          options: V4L2_CHANNEL_OPTIONS },
        { kind: 'select', key: 'format', label: t('Device Format'), show: { types: ['Local'] },
          options: V4L2_FORMAT_OPTIONS },
        { kind: 'select', key: 'palette', label: t('Capture Palette'), show: { types: ['Local'] },
          options: v4l2PaletteOptions(t) },
        { kind: 'radio', key: 'v4l_multi_buffer', label: t('Multi Buffering'), show: { types: ['Local'] },
          options: [{ value: 1, label: t('Yes') }, { value: 0, label: t('No') }], nullOption: t('Use Config Value') },
        { kind: 'number', key: 'v4l_captures_per_frame', label: t('Captures Per Frame'), show: { types: ['Local'] },
          min: 1, integer: true },

        // VNC
        { kind: 'text', key: 'host', label: t('Host Name'), show: { types: ['VNC'] } },
        { kind: 'text', key: 'port', label: t('Port'), show: { types: ['VNC'] },
          pattern: /^(|\d{1,5})$/, patternHelp: t('Source -> Port must be set to a valid number') },
        { kind: 'text', key: 'user', label: t('Username'), show: { types: ['VNC'] } },
        { kind: 'password', key: 'pass', label: t('Password'), show: { types: ['VNC'] } },

        // Remote
        { kind: 'text', key: 'user', label: t('Username'), show: { types: ['Remote'] } },
        { kind: 'password', key: 'pass', label: t('Password'), show: { types: ['Remote'] } },
        { kind: 'select', key: 'protocol', label: t('Protocol'), show: { types: ['Remote'] },
          options: [{ value: 'http', label: 'HTTP' }], unsetAs: 'http',
          storedOnlyOptions: [{ value: 'rtsp', label: 'RTSP (' + t('removed') + ')' }],
          storedOnlyWarning: t('ZoneMinder’s own RTSP support has been removed in favour of Ffmpeg. This monitor will not capture until you change it to Type Ffmpeg, putting the full rtsp:// URL in Source Path. The capture log names the exact URL to use.') },
        { kind: 'select', key: 'method', label: t('Method'), show: { types: ['Remote'], protocols: ['http', ''] },
          options: [{ value: 'simple', label: 'Simple' }, { value: 'regexp', label: 'Regexp' }] },
        { kind: 'select', key: 'method', label: t('Method'), show: { types: ['Remote'], protocols: ['rtsp'] },
          options: [
            { value: 'rtpUni', label: 'RTP/Unicast' }, { value: 'rtpMulti', label: 'RTP/Multicast' },
            { value: 'rtpRtsp', label: 'RTP/RTSP' }, { value: 'rtpRtspHttp', label: 'RTP/RTSP/HTTP' },
          ] },
        { kind: 'text', key: 'host', label: t('Host Name'), show: { types: ['Remote'] } },
        { kind: 'text', key: 'port', label: t('Port'), show: { types: ['Remote'] },
          pattern: /^(|\d{1,5})$/, patternHelp: t('Source -> Port must be set to a valid number') },
        { kind: 'text', key: 'path', label: t('Path'), show: { types: ['Remote'] } },

        // File
        { kind: 'text', key: 'path', label: t('Source Path'), show: { types: ['File'] } },

        // Web Site
        { kind: 'text', key: 'path', label: t('Website URL'), show: { types: ['WebSite'] } },
        { kind: 'number', key: 'width', label: t('Width') + ' (' + t('pixels') + ')', show: { types: ['WebSite'] },
          min: 1, integer: true },
        { kind: 'number', key: 'height', label: t('Height') + ' (' + t('pixels') + ')', show: { types: ['WebSite'] },
          min: 1, integer: true },
        { kind: 'number', key: 'refresh', label: t('Web Site Refresh (Optional)'), show: { types: ['WebSite'] },
          min: 1, integer: true },

        // Ffmpeg
        { kind: 'text', key: 'path', label: t('Source Path'), show: STREAMING },
        { kind: 'text', key: 'user', label: t('Username'), show: STREAMING },
        { kind: 'password', key: 'pass', label: t('Password'), show: STREAMING },
        { kind: 'select', key: 'method', label: t('Method'), show: STREAMING, helpLink: 'OPTIONS_RTSPTrans',
          help: t('The RTSP transport FFmpeg uses. TCP interleaves within the RTSP control channel. Higher resolution cameras can smear over UDP; if so, try TCP. HTTP tunnelling passes proxies.'),
          options: [
            { value: 'rtpRtsp', label: 'TCP' }, { value: 'rtpUni', label: 'UDP' },
            { value: 'rtpMulti', label: 'UDP Multicast' }, { value: 'rtpRtspHttp', label: 'HTTP Tunnel' },
          ] },
        { kind: 'textarea', key: 'options', label: t('Options'), show: STREAMING, helpLink: 'OPTIONS_FFMPEG',
          // monitor.php: one row per comma- or newline-separated entry, at least two.
          rows: (v) => Math.max(2, String(v ?? '').split(/[,\r\n]+/).length),
          help: t('Passed on to FFmpeg, separated by commas, e.g. allowed_media_types=video or reorder_queue_size=nnn.') },

        { kind: 'select', key: 'decoding', label: t('Decoding'), helpLink: 'FUNCTION_DECODING',
          help: t('Always decodes every frame. On Demand decodes only while someone is watching. KeyFrames Only decodes keyframes, so the viewing frame rate is low. Not decoding saves a lot of CPU when there is no motion detection and recording is passthrough without JPEGs.'),
          options: [
            { value: 'None', label: t('None') }, { value: 'Ondemand', label: t('On Demand') },
            { value: 'KeyFrames', label: t('KeyFrames Only') }, { value: 'KeyFrames+Ondemand', label: t('Keyframes + Ondemand') },
            { value: 'Always', label: t('Always') },
          ] },

        { kind: 'text', key: 'second_path', label: t('Source Second Path'), show: STREAMING },
        { kind: 'select', key: 'decoder', label: t('Decoder'), show: STREAMING,
          options: [{ value: 'auto', label: t('Auto') }, ...DECODERS.map(([value, label]) => ({ value, label }))] },
        { kind: 'text', key: 'decoder_hw_accel_name', label: t('Decoder HW Accel Name'), show: STREAMING, helpLink: 'OPTIONS_DECODERHWACCELNAME',
          help: t('The ffmpeg -hwaccel option: vaapi for Intel graphics, cuda for NVIDIA. Run ffmpeg -hwaccels to see what is supported.') },
        { kind: 'text', key: 'decoder_hw_accel_device', label: t('Decoder HW Accel Device'), show: STREAMING, helpLink: 'OPTIONS_DECODERHWACCELDEVICE',
          help: t('The ffmpeg -hwaccel_device option. Only needed with several GPUs; Intel VAAPI is typically /dev/dri/renderD128.') },

        { kind: 'select', key: 'colours', label: t('Target colorspace'), show: { notTypes: ['WebSite'] },
          note: '(' + t('Deprecated - will be auto-detected in a future release') + ')',
          options: [
            { value: 1, label: t('8 bit greyscale') }, { value: 3, label: t('24 bit colour') },
            { value: 4, label: t('32 bit colour') },
          ] },
        { kind: 'resolution', key: 'width', label: t('Capture Resolution') + ' (' + t('pixels') + ')',
          show: { notTypes: ['WebSite'] } },
        { kind: 'select', key: 'orientation', label: t('Orientation'), show: { notTypes: ['WebSite'] },
          options: [
            { value: 'ROTATE_0', label: t('Normal') }, { value: 'ROTATE_90', label: t('Rotate Right') },
            { value: 'ROTATE_180', label: t('Inverted') }, { value: 'ROTATE_270', label: t('Rotate Left') },
            { value: 'FLIP_HORI', label: t('Flipped Horizontally') }, { value: 'FLIP_VERT', label: t('Flipped Vertically') },
          ] },
        { kind: 'select', key: 'deinterlacing', label: t('Deinterlacing'), show: { types: ['Local'] }, options: DEINTERLACE_V4L2 },
        { kind: 'select', key: 'deinterlacing', label: t('Deinterlacing'), show: { notTypes: ['Local', 'WebSite'] },
          options: DEINTERLACE },
        { kind: 'number', key: 'max_fps', label: t('Maximum FPS'), min: 0, helpLink: 'OPTIONS_MAXFPS',
          help: t('For streaming IP cameras, set the frame rate in the camera instead. Limiting it here delays live video, skips frames irregularly and misses events.'),
          cautionWhenSet: CAUTION },
        { kind: 'number', key: 'alarm_max_fps', label: t('Alarm Maximum FPS'), min: 0, helpLink: 'OPTIONS_ALARMMAXFPS',
          help: t('Overrides Maximum FPS while in alarm, with the same limitations. Blank means no limit.'),
          cautionWhenSet: CAUTION },
      ],
    },
    {
      id: 'analysis',
      label: t('Analysis'),
      visibleIf: notWebSite,
      fields: [
        { kind: 'group', key: '_motion', label: t('Motion detection') },
        { kind: 'select', key: 'analysing', label: t('Motion Detection'), helpLink: 'FUNCTION_ANALYSIS_ENABLED',
          help: t('When to perform motion detection on the captured video. This is the state when the process starts; external triggers, zmu or this interface can turn it on and off after that. When it is off, no motion detection or linked monitor checking happens and no events are created.'),
          options: [{ value: 'None', label: t('None') }, { value: 'Always', label: t('Always') }] },
        { kind: 'select', key: 'analysis_source', label: t('Analysis Source'), visibleIf: hasSecondPath,
          options: [{ value: 'Primary', label: t('Primary') }, { value: 'Secondary', label: t('Secondary') }] },
        // Hidden rows keep their values: legacy toggles the rows, it does not disable the inputs.
        { kind: 'select', key: 'analysis_image', label: t('Analysis Image'), visibleIf: (d) => notSpeaker(d) && analysisOn(d),
          options: [{ value: 'FullColour', label: t('Full Colour') }, { value: 'YChannel', label: t('Y-Channel (Greyscale)') }] },
        { kind: 'number', key: 'analysis_fps_limit', label: t('Analysis FPS'), min: 0, visibleIf: analysisOn },
        { kind: 'select', key: 'ref_blend_perc', label: t('Reference Image Blend %ge'), visibleIf: (d) => notSpeaker(d) && analysisOn(d),
          options: BLEND },
        { kind: 'select', key: 'alarm_ref_blend_perc', label: t('Alarm Reference Image Blend %ge'),
          visibleIf: (d) => notSpeaker(d) && analysisOn(d),
          options: ALARM_BLEND },
        { kind: 'group', key: '_audio', label: t('Audio detection'), visibleIf: analysisOn },
        { kind: 'checkbox', key: 'audio_detection', label: t('Audio Detection'), show: { types: ['Ffmpeg'] }, visibleIf: analysisOn,
          help: t('Score the monitor on how loud its audio is, alongside motion.') },
        { kind: 'number', key: 'audio_threshold', label: t('Audio Threshold'), min: 0, max: 100, integer: true,
          show: { types: ['Ffmpeg'] }, visibleIf: audioDetectionOn,
          help: t('Level, 0-100, at or above which the monitor alarms. 0 turns audio detection off. Measure the device’s quiet level first and set this above it.') },
        // Shown whether or not detection is on: the level is what you need to choose a threshold.
        { kind: 'audio-level', key: '_audio_level', label: t('Current Level'), virtual: true,
          show: { types: ['Ffmpeg'] }, visibleIf: monitorExists,
          help: t('Live reading from the capture process, on the same 0-100 scale as the threshold. Watch it while the room is quiet to find the floor, then make some noise to see the range. Measuring only runs while this page is open, so it costs nothing the rest of the time.') },
        { kind: 'number', key: 'audio_alarm_score', label: t('Audio Alarm Score'), min: 0, max: 255, integer: true,
          show: { types: ['Ffmpeg'] }, visibleIf: audioDetectionOn,
          help: t('Score contributed to a frame while the audio level is over the threshold.') },
        { kind: 'group', key: '_other', label: t('Other') },
        { kind: 'linked-monitors', key: 'linked_monitors', label: t('Linked Monitors'), helpLink: 'OPTIONS_LINKED_MONITORS',
          help: t('Other monitors that act as triggers for this one: while one of them detects motion, this monitor records too. Avoid circular links, which make alarms that never end.') },
        { kind: 'radio', key: 'use_amcrest_api', label: t('Use Amcrest API'), options: ENABLED_DISABLED },
      ],
    },
    {
      id: 'recording',
      label: t('Recording'),
      visibleIf: notWebSite,
      fields: [
        { kind: 'select', key: 'recording', label: t('Recording'),
          options: [
            { value: 'None', label: t('None') }, { value: 'OnMotion', label: t('On Motion / Trigger / etc') },
            { value: 'Always', label: t('Always') },
          ] },
        { kind: 'select', key: 'recording_source', label: t('Recording Source'), visibleIf: hasSecondPath,
          options: [
            { value: 'Primary', label: t('Primary') }, { value: 'Secondary', label: t('Secondary') },
            { value: 'Both', label: t('Both') },
          ] },
        { kind: 'storage-select', key: 'storage_id', label: t('Storage Area'), zeroOption: t('Unspecified'), namesOnly: true },
        { kind: 'select', key: 'save_jpe_gs', label: t('Save JPEGs'),
          options: [
            { value: 0, label: t('Disabled') }, { value: 1, label: t('Frames only') },
            { value: 2, label: t('Analysis images only (if available)') },
            { value: 3, label: t('Frames + Analysis images (if available)') },
          ] },
        { kind: 'select', key: 'video_writer', label: t('Video Writer'),
          options: [
            { value: 0, label: t('Disabled') }, { value: 1, label: t('Encode') },
            { value: 2, label: t('Camera Passthrough') },
          ],
          // Passthrough copies the camera's stream, which only FFmpeg captures have.
          disabledOption: (v, d) => Number(v) === 2 && d.type !== 'Ffmpeg' },
        { kind: 'select', key: 'output_codec', label: t('Output Codec'), visibleIf: encodes,
          options: [
            { value: 0, label: t('Auto') }, { value: 27, label: 'h264' }, { value: 173, label: 'h265/hevc' },
            { value: 167, label: 'vp9' }, { value: 226, label: 'av1' },
          ] },
        { kind: 'select', key: 'encoder', label: t('Encoder'), visibleIf: encodes,
          options: [{ value: 'auto', label: t('Auto') }, ...ENCODERS.map((e) => ({ value: e, label: e }))],
          disabledOption: (v, d) => !encoderFitsCodec(v, d.output_codec) },
        // Legacy leaves this row to the template list, not to Video Writer: it shows whenever the encoder has templates.
        { kind: 'encoder-template', key: '_encoder_template', label: t('Encoder Template'), virtual: true,
          visibleIf: encoderHasTemplates },
        { kind: 'textarea', key: 'encoder_parameters', label: t('Optional Encoder Parameters'), helpLink: 'OPTIONS_ENCODER_PARAMETERS',
          rows: (v) => Math.max(1, String(v ?? '').split('\n').length),
          help: t('Passed to the encoder as name=value, separated by commas or newlines. For quality use crf: 1 is best, 51 worst, 23 the default.'),
          diagnostic: encoderParamsDiagnostic(t) },
        { kind: 'text', key: 'encoder_hw_accel_name', label: t('Encoder HW Accel Name'), helpLink: 'OPTIONS_ENCODERHWACCELNAME',
          help: t('The ffmpeg -hwaccel option: vaapi for Intel graphics, cuda for NVIDIA. Run ffmpeg -hwaccels to see what is supported.') },
        { kind: 'text', key: 'encoder_hw_accel_device', label: t('Encoder HW Accel Device'), helpLink: 'OPTIONS_ENCODERHWACCELDEVICE',
          help: t('The ffmpeg -hwaccel_device option. Only needed with several GPUs; Intel VAAPI is typically /dev/dri/renderD128.') },
        { kind: 'select', key: 'output_container', label: t('Output Container'), unsetAs: 'auto',
          options: [
            { value: 'auto', label: t('Auto') }, { value: 'mp4', label: 'mp4' },
            { value: 'mkv', label: 'mkv' }, { value: 'webm', label: 'webm' },
          ] },
        // monitor.js hides this while Video Writer is Encode.
        { kind: 'checkbox', key: 'wall_clock_timestamps', label: t('Use Wallclock Timestamps'), helpLink: 'OPTIONS_WALL_CLOCK_TIMESTAMPS',
          help: t('Passthrough recording only; Encode always uses server time. Off (recommended for most cameras) keeps the timestamps the camera puts in its stream, which plays back smoothly. On stamps each frame with the server clock as its packet arrives. Turn it on when the camera sends broken, jumping or duplicate timestamps, which show in the log as "non increasing dts".'),
          visibleIf: (d) => !encodes(d) },
        // en_gb's RecordAudio is the whole sentence.
        { kind: 'checkbox', key: 'record_audio', label: t('Whether to store the audio stream when saving an event.'),
          show: { types: ['Ffmpeg'] } },
        { kind: 'notice', key: '_record_audio', label: t('Whether to store the audio stream when saving an event.'),
          virtual: true, show: { notTypes: ['Ffmpeg'] }, note: t('Audio recording only available with FFMPEG') },
        { kind: 'text', key: 'event_start_command', label: t('Event Start Command'), requires: SYSTEM_EDIT },
        { kind: 'text', key: 'event_end_command', label: t('Event End Command'), requires: SYSTEM_EDIT },
      ],
    },
    {
      id: 'viewing',
      label: t('Viewing'),
      visibleIf: notWebSite,
      fields: [
        // monitor.php:1432 renders the select only when audioMotion is installed, which
        // this interface never ships: the row is the notice alone, and the stored value stays.
        { kind: 'notice', key: 'what_display', label: t('Show'), helpLink: 'OPTIONS_WHATTODISPLAY', virtual: true,
          help: t('Show a video stream, an audio visualization, or both on the Watch, Montage and Event pages. The visualization is drawn by the audioMotion-analyzer library, which ZoneMinder does not ship.'),
          note: t('Requires installation of the file "skins/classic/assets/audioMotion-analyzer/src/audioMotion-analyzer.js"') },
        { kind: 'checkbox', key: 'rtsp_server', label: t('RTSP Server'), helpLink: 'OPTIONS_RTSPSERVER',
          help: t('Re-stream this monitor from ZoneMinder’s own RTSP server, so clients do not each pull from the camera. Ports start at Options > Network > MIN_RTSP_PORT.') },
        { kind: 'text', key: 'rtsp_stream_name', label: t('RTSP Stream Name'), helpLink: 'OPTIONS_RTSPSTREAMNAME',
          help: t('The endpoint the RTSP server publishes this monitor at: monitor 6 with MIN_RTSP_PORT 20000 and the name my_camera is rtsp://ZM_HOST:20006/my_camera.') },
        { kind: 'checkbox', key: 'go2rtc_enabled', label: t('Go2RTC Live Stream') },
        { kind: 'checkbox', key: 'go2rtc_disable_back_channel', label: t('Disable Go2RTC audio backchannel'),
          visibleIf: (d) => Number(d.go2rtc_enabled) === 1, helpLink: 'FUNCTION_GO2RTC_DISABLE_BACKCHANNEL_FULL',
          // monitor.js manageGo2RTCDisableBackChannel: only a camera has a back channel.
          disabledIf: (d) => d.device_class !== 'Camera',
          help: t('Enabled by default to prevent compatibility issues with some cameras, particularly Dahua models. When live viewing through go2rtc is active, these issues may cause ONVIF events (such as motion or sound detection) to stop working and prevent ZoneMinder from recording events. Disable this option if your camera requires RTSP backchannel functionality, or if you need two-way audio (talkback) through go2rtc. If your camera works correctly with ONVIF events and recording while live viewing is active, you can also disable this option to retain the default backchannel behavior.'),
          note: t('Disable RTSP backchannel to prevent ONVIF event and recording issues with some cameras (particularly Dahua). Disable this option if two-way audio is required or your camera works correctly with backchannel enabled.') },
        { kind: 'checkbox', key: 'rtsp2_web_enabled', label: t('RTSP2Web Live Stream'),
          help: t('Attempt to use RTSP2Web streaming server for h264/h265 live view. Experimental, but allows for significantly better performance.') },
        { kind: 'select', key: 'stream_channel', label: t('Stream source'), options: streamChannelOptions(t),
          visibleIf: streamsThroughServer },
        { kind: 'checkbox', key: 'janus_enabled', label: t('Janus Live Stream'),
          help: t('Attempt to use Janus streaming server for h264/h265 live view. Experimental, but allows for significantly better performance.') },
        { kind: 'checkbox', key: 'janus_audio_enabled', label: t('Janus Live Stream Audio'), visibleIf: janusOn,
          help: t('Attempt to enable audio in the Janus stream. Has no effect for cameras without audio support, but can prevent a stream playing if your camera sends an audio format unsupported by the browser.') },
        { kind: 'text', key: 'janus_profile_override', label: t('Janus Profile-ID Override'), visibleIf: janusOn,
          help: t('Manually set a Profile-ID, which can force a browser to try to play a given stream. Try "42e01f" for a universally supported value, or leave this blank to use the Profile-ID specified by the source.') },
        { kind: 'number', key: 'janus_rtsp_session_timeout', label: t('Janus RTSP Session Timeout Override'), visibleIf: janusOn,
          integer: true,
          help: t('Override or set a timeout period in seconds for the RTSP session. Useful if you see a lot of 401 Unauthorized responses in janus logs. Set to 0 to use the timeout (if sent) from the source.') },
        { kind: 'checkbox', key: 'restream', label: t('Use RTSP Restream'), visibleIf: restreamOffered,
          help: t('Enable this to use the ZoneMinder RTSP restream as the source for streaming services (Janus, Go2RTC, RTSP2Web) instead of the camera directly.') },
        { kind: 'user-select', key: 'rtsp_user', label: t('User for RTSP Server Auth'),
          visibleIf: (d) => restreamOffered(d) && Number(d.restream) === 1 },
        { kind: 'select', key: 'default_player', label: t('Default Player'), options: defaultPlayerOptions(t),
          optionShown: playerOffered },
        { kind: 'select', key: 'default_rate', label: t('Default Rate'),
          options: [
            { value: 0, label: t('Stop') }, { value: 25, label: '1/4x' }, { value: 50, label: '1/2x' },
            { value: 100, label: '1x' }, { value: 200, label: '2x' }, { value: 500, label: '5x' },
            { value: 1000, label: '10x' }, { value: 1600, label: '16x' },
          ] },
        { kind: 'select', key: 'default_scale', label: t('Default Scale'),
          options: [
            { value: '0', label: t('Auto') }, { value: '100', label: t('Actual') },
            { value: 'fit_to_width', label: t('Fit to width') }, { value: '480px', label: t('Max 480px') },
            { value: '640px', label: t('Max 640px') }, { value: '800px', label: t('Max 800px') },
            { value: '1024px', label: t('Max 1024px') }, { value: '1280px', label: t('Max 1280px') },
            { value: '1600px', label: t('Max 1600px') },
          ] },
        { kind: 'select', key: 'default_codec', label: t('Default Method For Event View'),
          options: [
            { value: 'auto', label: t('Auto') }, { value: 'MP4', label: t('MP4') }, { value: 'MJPEG', label: t('MJPEG') },
          ] },
      ],
    },
    {
      id: 'onvif',
      label: t('ONVIF'),
      visibleIf: notWebSite,
      fields: [
        { kind: 'text', key: 'onvif_url', label: t('ONVIF URL') },
        { kind: 'text', key: 'onvif_events_path', label: t('ONVIF Events Path') },
        { kind: 'text', key: 'onvif_username', label: t('Username') },
        { kind: 'password', key: 'onvif_password', label: t('Password') },
        { kind: 'text', key: 'onvif_options', label: t('ONVIF Options') },
        { kind: 'text', key: 'onvif_alarm_text', label: t('ONVIF Alarm Text'), helpLink: 'OPTIONS_ONVIF_Alarm_Text',
          help: t('Only ONVIF events whose text contains this string raise an alarm. Blank = any event.') },
        { kind: 'checkbox', key: 'soap_wsa_compl', label: t('SOAP WSA Compliance'), helpLink: 'OPTIONS_SOAP_wsa',
          help: t('Some cameras need WS-Addressing headers on every SOAP call.') },
        { kind: 'radio', key: 'onvif_event_listener', label: t('ONVIF Event Listener'), options: ENABLED_DISABLED },
        { kind: 'checkbox', key: 'onvif_event_tags', label: t('Tag Events From ONVIF'), helpLink: 'OPTIONS_ONVIF_Event_Tags',
          help: t('Tag events raised by the ONVIF event listener with what the camera detected. Object detections from the camera become the same tags object detection uses: person, vehicle, animal, package, face, and doorbell for a doorbell press. What a camera calls each object is set in Options, AI Classes, as the class Aliases (PeopleDetect and Human are aliases of person). Add the words your camera uses there. Saving a class restarts the monitors that tag events. An alarm that names no object, such as plain motion or tampering, is tagged with the name of its topic, for example MotionAlarm. With this on, the event note just says ONVIF, as the tags say what was detected.') },
      ],
    },
    {
      id: 'timestamp',
      label: t('Timestamp'),
      visibleIf: (d) => notWebSite(d) && notSpeaker(d),
      fields: [
        { kind: 'text', key: 'label_format', label: t('Timestamp Label Format'),
          placeholder: t('Python strftime format. %f for hundredths, %N for Monitor Name, %Q for show text.') },
        { kind: 'number', key: 'label_x', label: t('Timestamp Label X'), min: 0, integer: true },
        { kind: 'number', key: 'label_y', label: t('Timestamp Label Y'), min: 0, integer: true },
        { kind: 'select', key: 'label_size', label: t('Font Size'),
          options: [
            { value: 1, label: t('Small') }, { value: 2, label: t('Default') },
            { value: 3, label: t('Large') }, { value: 4, label: t('Extra Large') },
          ] },
      ],
    },
    {
      id: 'buffers',
      label: t('Buffers'),
      visibleIf: notWebSite,
      fields: [
        { kind: 'number', key: 'image_buffer_count', label: t('Image Buffer Size (frames)'), min: 1, integer: true,
          helpLink: 'ImageBufferCount', help: t('Raw images kept in /dev/shm for live viewing. 3-5 is the usual range.') },
        { kind: 'number', key: 'max_image_buffer_count', label: t('Maximum Image Buffer Size (frames)'), min: 0, integer: true,
          helpLink: 'MaxImageBufferCount', help: t('The most video packets held in the packet queue. A limit saves RAM, but events lose frames when the camera’s keyframe interval is longer than it. 0 = no limit.') },
        { kind: 'number', key: 'warmup_count', label: t('Warmup Frames'), min: 0, integer: true },
        { kind: 'number', key: 'pre_event_count', label: t('Pre Event Image Count'), min: 0, integer: true },
        { kind: 'number', key: 'post_event_count', label: t('Post Event Image Count'), min: 0, integer: true },
        { kind: 'number', key: 'stream_replay_buffer', label: t('Stream Replay Image Buffer'), min: 0, integer: true },
        { kind: 'number', key: 'alarm_frame_count', label: t('Alarm Frame Count'), min: 1, integer: true },
        { kind: 'ram-estimate', key: '_ram', label: t('Estimated Ram Use'), virtual: true },
      ],
    },
    {
      id: 'control',
      label: t('Control'),
      visibleIf: (d, can) => notWebSite(d) && can('control', 'View'),
      fields: [
        { kind: 'checkbox', key: 'controllable', label: t('Controllable') },
        { kind: 'control-select', key: 'control_id', label: t('Control Type'), namesOnly: true,
          link: { to: '/settings/ptz-controls', label: t('List') },
          editLink: { to: '/settings/ptz-controls', label: t('Edit') },
          linksRequire: { feature: 'control', level: 'Edit' } },
        { kind: 'text', key: 'control_device', label: t('Control Device') },
        { kind: 'text', key: 'control_address', label: t('Control Address'), placeholder: 'user:pass@ip' },
        { kind: 'checkbox', key: 'modect_during_ptz', label: t('Do motion detection during PTZ motion') },
        { kind: 'number', key: 'auto_stop_timeout', label: t('Auto Stop Timeout'), min: 0 },
        { kind: 'checkbox', key: 'track_motion', label: t('Track Motion') },
        { kind: 'number', key: 'track_delay', label: t('Track Delay'), min: 0, integer: true },
        { kind: 'return-location-select', key: 'return_location', label: t('Return Location'), namesOnly: true },
        { kind: 'number', key: 'return_delay', label: t('Return Delay'), min: 0, integer: true },
      ],
    },
    {
      // Offered whether or not this monitor is controllable: actions drive other monitors.
      id: 'actions',
      label: t('Actions'),
      visibleIf: notWebSite,
      panel: 'actions',
      fields: [],
    },
    {
      id: 'misc',
      label: t('Misc'),
      visibleIf: notWebSite,
      fields: [
        { kind: 'text', key: 'event_prefix', label: t('Event Prefix') },
        { kind: 'number', key: 'section_length', label: t('Section length'), min: 0, integer: true,
          suffix: SECONDS, companion: sectionWarn },
        { kind: 'number', key: 'min_section_length', label: t('Minimum section length'), min: 0, integer: true, suffix: SECONDS },
        { kind: 'radio', key: 'event_close_mode', label: t('Event Close Mode'),
          note: t('When continuous events are closed.'), helpLink: 'ZM_EVENT_CLOSE_MODE', helpInNote: true,
          help: t('What happens at the end of a section when Recording is Always. Time: the event closes when the clock reaches an even multiple of the section length, whatever the alarm is doing (600 seconds at 12:05 closes at 12:10). Duration: it closes once it is a section length long (started 12:03, ends 12:13). Idle: it closes at the end of the section, or once the alarm is over if there is one, so it may run longer. Alarm: an alarm closes the event and opens a new one, so events are either alarmed or continuous and may be shorter than the section length.'),
          options: [
            { value: 'system', label: t('System') }, { value: 'time', label: t('Time') },
            { value: 'duration', label: t('Duration') }, { value: 'idle', label: t('Idle') },
            { value: 'alarm', label: t('Alarm') },
          ] },
        { kind: 'number', key: 'motion_frame_skip', label: t('Motion Frame Skip'), min: 0, integer: true, suffix: FRAMES },
        { kind: 'number', key: 'analysis_update_delay', label: t('Analysis Update Delay'), min: 0, integer: true, suffix: SECONDS },
        { kind: 'number', key: 'fps_report_interval', label: t('FPS Report Interval'), min: 0, integer: true, suffix: FRAMES },
        { kind: 'number', key: 'signal_check_points', label: t('Signal Check Points'), min: 0, integer: true },
        { kind: 'color', key: 'signal_check_colour', label: t('Signal Check Colour'), swatch: true },
        { kind: 'color', key: 'web_colour', label: t('Web Colour'), swatch: true },
        { kind: 'checkbox', key: 'exif', label: t('Embed EXIF data into image'), helpLink: 'OPTIONS_EXIF',
          help: t('Embed EXIF data into each JPEG frame.') },
        { kind: 'select', key: 'importance', label: t('Importance'), helpLink: 'OPTIONS_IMPORTANCE',
          help: t('How much you care about this monitor being available. Normal: problems such as failing to connect to the camera are logged at their usual severity. Less important and Not important: those messages are logged at a lower severity, so a camera that is often switched off or out of range does not fill the log with errors.'),
          options: [
            { value: 'Normal', label: t('Normal') }, { value: 'Less', label: t('Less important') },
            { value: 'Not', label: t('Not important') },
          ] },
        { kind: 'number', key: 'startup_delay', label: t('Startup Delay'), min: 0, integer: true, suffix: SECONDS },
      ],
    },
    {
      id: 'zones',
      label: t('Zones'),
      visibleIf: (d) => notWebSite(d) && notSpeaker(d),
      navigatesTo: 'zones',
      fields: [],
    },
    {
      id: 'mqtt',
      label: t('MQTT'),
      visibleIf: notWebSite,
      fields: [
        { kind: 'radio', key: 'mqtt_enabled', label: t('MQTT Enabled'), options: ENABLED_DISABLED },
        { kind: 'text', key: 'mqtt_subscriptions', label: t('MQTT Subscriptions') },
      ],
    },
  ];
}

/** Classic catalogue in the active language. */
export { encoderFitsCodec };

export function useClassicMonitorTabs(): TabDef[] {
  const { t } = useTranslation();
  return useMemo(() => buildClassicTabs((key) => t(key)), [t]);
}

/** English snapshot for structure lookups and the contract test. */
export const CLASSIC_TABS: TabDef[] = buildClassicTabs((key) => key);

/** Legacy `human_filesize` (`skin.js`): steps up while the next unit is above 0.9, two decimals. */
export function humanFilesize(size: number, precision = 2): string {
  const units = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let n = size;
  let i = 0;
  while (n / 1024 > 0.9 && i < units.length - 1) { n /= 1024; i++; }
  const factor = 10 ** precision;
  return `${Math.round(n * factor) / factor}${units[i]}`;
}

/**
 * Legacy `update_estimated_ram_use` (`monitor.js:762`): the shared-memory
 * ring is (ImageBufferCount + PreEventCount) frames of Width × Height ×
 * Colours bytes; the packet queue can add MaxImageBufferCount more, or
 * grow without limit when that is 0.
 */
export function estimatedRamUse(draft: Record<string, FieldValue>): { min: string; max: string | null } | null {
  const w = Number(draft.width);
  const h = Number(draft.height);
  const c = Number(draft.colours);
  if (!(w > 0 && h > 0 && c > 0)) return null;
  const minCount = (Number(draft.image_buffer_count) || 0) + (Number(draft.pre_event_count) || 0);
  const frame = w * h * c;
  const maxCount = Number(draft.max_image_buffer_count) || 0;
  return {
    min: humanFilesize(minCount * frame),
    max: maxCount ? humanFilesize((minCount + maxCount) * frame) : null,
  };
}

