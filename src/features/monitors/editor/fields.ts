/**
 * Catalog of editable monitor fields, grouped into tabs that mirror the
 * legacy ZM monitor-edit sidebar. Each entry says how to render the field
 * (text / number / select / toggle / textarea / colour / lookup selects),
 * what its label and optional help-text are, for selects the options, when
 * it is shown (`show` — the legacy form swaps its Source widgets on
 * `type`/`protocol`), and its validation bounds.
 *
 * Field names match the backend Monitor schema so we can both populate from
 * the read response and PATCH only the changed keys. `contract.test.ts`
 * checks every key and every select option against the OpenAPI snapshot.
 *
 * Labels, help text and option labels are user-visible, so the tables are
 * built by `buildTabs(t)` with literal `t()` calls with string keys (the i18n extractor
 * needs literal keys). Components use `useMonitorTabs()`; option `value`s
 * are wire values and never translated.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { PermFeature, PermLevel } from '@/types';
import { unknownParamKeys } from './encoderParams';
import { V4L2_CHANNEL_OPTIONS, V4L2_FORMAT_OPTIONS, v4l2PaletteOptions } from './v4l2';

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'toggle'
  | 'password'
  /** `<input type=color>` with a swatch; legacy Web Colour / Signal Check Colour. */
  | 'color'
  /** Width × height pair with the legacy resolution preset list and an aspect lock. Bound to `width`; also writes `height`. */
  | 'resolution'
  /** Dropdown sourced live from /api/v3/controls (PTZ-driver catalogue). */
  | 'control-select'
  /** Dropdown sourced from /api/v3/storage. */
  | 'storage-select'
  /** Dropdown sourced from /api/v3/servers (null = any / single-server install). */
  | 'server-select'
  /** Dropdown sourced from /api/v3/manufacturers with an "enter new" row. */
  | 'manufacturer-select'
  /** Dropdown sourced from /api/v3/models, filtered by the draft's manufacturer, with an "enter new" row. */
  | 'model-select'
  /** None / Home / saved presets from /api/v3/control_presets. */
  | 'return-location-select'
  /** Multi-select of the other monitors, stored as a comma-separated id list. */
  | 'linked-monitors'
  /** Dropdown of users from /api/v3/users (legacy "User for RTSP Server Auth"), null = None. */
  | 'user-select'
  /** Legacy checkbox, 0/1. */
  | 'checkbox'
  /** No input: the row is its label and `note` (legacy Show without audioMotion installed). */
  | 'notice'
  /** Legacy radio group over `options`. */
  | 'radio'
  /** "Monitor is Deleted, Undelete?": shown on a deleted monitor; checking it writes `deleted: false`. */
  | 'undelete'
  /** Virtual: group membership (not a monitor column; saved through /groups-monitors). */
  | 'groups'
  /** Virtual: the Triggers checkboxes; X10 is the only trigger and is not built, so "None available". */
  | 'triggers'
  /** Virtual: legacy "Estimated Ram Use", computed from the buffers and the capture size. */
  | 'ram-estimate'
  /** Virtual: legacy Encoder Template picker + Apply, writing into `encoder_parameters`. */
  | 'encoder-template'
  /** Virtual: legacy Current Level, the live audio meter polled from `/monitors/{id}/audio-level`. */
  | 'audio-level'
  | 'group';

export type FieldValue = string | number | null;

/**
 * What a field's visibility can depend on beyond the draft: whether the
 * monitor exists yet, and which encoders have templates.
 */
export interface FieldContext {
  isNew: boolean;
  /** Encoders with at least one template; empty until the list loads. */
  templateEncoders: ReadonlySet<string>;
}

export const NO_FIELD_CONTEXT: FieldContext = { isNew: false, templateEncoders: new Set() };

/**
 * When a field is shown. The legacy form renders a different Source tab per
 * `type` (and per `protocol` for Remote); fields with no `show` are always
 * visible. Hidden fields are neither rendered nor validated, but their values
 * stay in the draft so switching type back and forth loses nothing.
 */
export interface FieldVisibility {
  types?: string[];
  notTypes?: string[];
  protocols?: string[];
}

export interface FieldDef {
  kind: FieldKind;
  key: string;
  label: string;
  help?: string;
  /** For 'select'. */
  options?: Array<{ value: string | number; label: string }>;
  /**
   * For 'select': options offered only while the *stored* value is one of
   * them, so opening an old monitor does not silently re-save it as
   * something else (legacy "RTSP (removed)"). Never offered otherwise.
   */
  storedOnlyOptions?: Array<{ value: string | number; label: string }>;
  /** Warning shown under the field while the stored value is a `storedOnlyOptions` entry. */
  storedOnlyWarning?: string;
  /** For nullable 'select's: label of an extra first option that writes `null`. */
  nullOption?: string;
  /**
   * For 'select': the option shown while nothing is stored, where legacy has
   * no "not set" choice. Only the display changes: the draft keeps the null,
   * so a save that touched nothing still sends nothing. A field that a change
   * of Type brings into view takes the value for real (it is a new setting).
   */
  unsetAs?: string | number;
  /** For lookup selects: list the record's name alone, as legacy does, without its path, protocol or saved label. */
  namesOnly?: boolean;
  /** For 'color': legacy's picker and swatch, without the hex box. */
  swatch?: boolean;
  /** Optional width hint inside the 2-col grid. Default: 1 col. */
  span?: 1 | 2;
  /** Optional placeholder for text-type inputs. */
  placeholder?: string;
  show?: FieldVisibility;
  required?: boolean;
  min?: number;
  max?: number;
  /** Numbers must be whole. */
  integer?: boolean;
  /** Text must match; `patternHelp` is the error shown when it does not. */
  pattern?: RegExp;
  patternHelp?: string;
  /** A link rendered beside the label (legacy "LIST" button next to Control type). */
  link?: { to: string; label: string };
  /**
   * A link to the record the field's value names, as `to?id=<value>`
   * (legacy "Edit" beside Control Type). Offered only while a value is set.
   */
  editLink?: { to: '/settings/ptz-controls'; label: string };
  /** Permission needed to see `link` and `editLink` (legacy shows Edit and List only with Control edit). */
  linksRequire?: { feature: PermFeature; level: PermLevel };
  /**
   * Shown only when this returns true, on top of `show`. Gets the draft
   * and the stored values (legacy hides the secondary-source selects until
   * a second path exists, the Janus extras until Janus is on, …).
   */
  visibleIf?: (draft: Record<string, FieldValue>, stored: Record<string, FieldValue>, ctx: FieldContext) => boolean;
  /**
   * For 'select': options offered only while this returns true (legacy
   * `update_players` drops the Go2RTC / RTSP2Web / Janus players while that
   * server is off). The current value is always kept so it stays visible.
   */
  optionShown?: (value: string | number, draft: Record<string, FieldValue>) => boolean;
  /** A note under the input computed from the draft (legacy's encoder-parameter lint). */
  diagnostic?: (draft: Record<string, FieldValue>) => string | null;
  /**
   * The input is greyed out for the current draft and shows as cleared
   * (legacy greys the Go2RTC back channel box unless Device Class is Camera).
   * Save writes it as 0: a disabled box is not posted, and legacy
   * `actions/monitor.php` fills a missing checkbox with 0.
   */
  disabledIf?: (draft: Record<string, FieldValue>) => boolean;
  /** Option values greyed out for the current draft (legacy filters Encoder by Output Codec). */
  disabledOption?: (value: string | number, draft: Record<string, FieldValue>) => boolean;
  /** Unit text after the input (legacy "seconds", "frames"). */
  suffix?: string;
  /** A second control on the same row (legacy Section length + "Warn if exceeded"). */
  companion?: FieldDef;
  /** Small muted text after the input (legacy "(Deprecated - …)" on Target colorspace). */
  note?: string;
  /** Red text shown beside the input while {@link cautionFor} says so (legacy Max FPS "CAUTION"). */
  cautionWhenSet?: string;
  /** Legacy `makeHelpLink`: a "(?)" after the label that opens `help` in the Option Help dialog, headed by this key. */
  helpLink?: string;
  /** The "(?)" follows `note` instead of the label (legacy Event Close Mode). */
  helpInNote?: boolean;
  /** For 'storage-select': label of an option that writes 0 (legacy "Unspecified"). */
  zeroOption?: string;
  /** Not a monitor column (group membership, computed readouts): never extracted, diffed or sent. */
  virtual?: boolean;
  /** For 'textarea': rows for the current value (legacy grows Options with its entries). Default 3. */
  rows?: (value: FieldValue) => number;
  /**
   * Permission needed to change the field. Without it the field renders
   * read-only with `reason` as its tooltip, and the editor never sends it.
   */
  requires?: { feature: PermFeature; level: PermLevel; reason: string };
}

export interface TabDef {
  id: string;
  label: string;
  description?: string;
  fields: FieldDef[];
  /**
   * Whether the tab is offered for this monitor (legacy `monitor.php`
   * builds the tab list from Type and DeviceClass, and Control from the
   * user's Control permission).
   */
  visibleIf?: (draft: Record<string, FieldValue>, can: (feature: PermFeature, level: PermLevel) => boolean) => boolean;
  /** The tab is a link to another page rather than a form (legacy Zones). */
  navigatesTo?: 'zones';
  /** The tab is a panel of its own rather than monitor fields (legacy Actions: rows saved per action). */
  panel?: 'actions';
}

/** Minimal shape of `t` the builder needs — keeps this module usable without React. */
export type Translate = (key: string) => string;

/* ------------------------------------------------------------------------ */
/*  Option lists shared with the Add dialog                                 */
/* ------------------------------------------------------------------------ */

/**
 * Source types the editor offers: `monitor.php` `$sourceTypes` in 1.39.41.
 * Libvlc and NVSocket were removed upstream and cURL was never listed; the
 * request enum still carries them, so a monitor already stored as one keeps
 * its value (shown as-is) but nobody can pick them.
 */
export const MONITOR_TYPE_VALUES = ['Local', 'Remote', 'File', 'Ffmpeg', 'WebSite', 'VNC'] as const;
export type MonitorTypeValue = (typeof MONITOR_TYPE_VALUES)[number];

/**
 * Legacy resolution preset list (`monitor.php` `$resolutions`). Values are
 * `WxH`; labels add the marketing name where ZoneMinder has one.
 */
export const RESOLUTION_PRESETS: ReadonlyArray<{ width: number; height: number; label: string }> = [
  { width: 176, height: 120, label: '176x120 QCIF' },
  { width: 176, height: 144, label: '176x144' },
  { width: 320, height: 240, label: '320x240' },
  { width: 320, height: 200, label: '320x200' },
  { width: 352, height: 240, label: '352x240 CIF' },
  { width: 352, height: 480, label: '352x480' },
  { width: 640, height: 360, label: '640x360' },
  { width: 640, height: 400, label: '640x400' },
  { width: 640, height: 480, label: '640x480' },
  { width: 704, height: 240, label: '704x240 2CIF' },
  { width: 704, height: 480, label: '704x480 4CIF' },
  { width: 704, height: 576, label: '704x576 D1 PAL' },
  { width: 720, height: 480, label: '720x480 Full D1 NTSC' },
  { width: 720, height: 576, label: '720x576 Full D1 PAL' },
  { width: 1280, height: 720, label: '1280x720 720p' },
  { width: 1280, height: 800, label: '1280x800' },
  { width: 1280, height: 960, label: '1280x960 960p' },
  { width: 1280, height: 1024, label: '1280x1024 1MP' },
  { width: 1600, height: 1200, label: '1600x1200 2MP' },
  { width: 1920, height: 1080, label: '1920x1080 1080p' },
  { width: 2304, height: 1296, label: '2304x1296 1296p 3MP' },
  { width: 2048, height: 1536, label: '2048x1536 3MP' },
  { width: 2560, height: 1440, label: '2560x1440 1440p QHD WQHD' },
  { width: 2560, height: 1920, label: '2560x1920 5MP' },
  { width: 2688, height: 1520, label: '2688x1520 4MP' },
  { width: 2960, height: 1668, label: '2960x1668 5MP' },
  { width: 3072, height: 2048, label: '3072x2048 6MP' },
  { width: 3840, height: 2160, label: '3840x2160 4K UHD' },
];

/** FFmpeg decoder names the legacy form offers (`monitor.php` `$decoders`). */
const DECODER_NAMES = [
  'libx264', 'h264', 'h264_cuvid', 'h264_nvmpi', 'h264_mmal', 'h264_omx', 'h264_qsv', 'h264_vaapi', 'h264_v4l2m2m',
  'libx265', 'hevc', 'hevc_cuvid', 'hevc_nvmpi', 'hevc_qsv', 'hevc_vaapi',
  'vp8_nvmpi', 'libvpx-vp9', 'vp9_qsv', 'vp9_cuvid', 'vp9_nvmpi', 'vp9_v4l2m2m',
  'libsvtav1', 'libaom-av1', 'libdav1d', 'av1', 'av1_qsv', 'av1_cuvid',
];

/** FFmpeg encoder names the legacy form offers (`monitor.php` `$videowriter_encoders`). */
const ENCODER_NAMES = [
  'libx264', 'h264', 'h264_nvenc', 'h264_omx', 'h264_qsv', 'h264_vaapi', 'h264_v4l2m2m',
  'libx265', 'hevc_nvenc', 'hevc_qsv', 'hevc_vaapi',
  'libvpx-vp9', 'vp9-qsv', 'libsvtav1', 'libaom-av1', 'av1_qsv', 'av1_vaapi', 'av1_nvenc',
];

/* ------------------------------------------------------------------------ */
/*  Tabs                                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Build the full tab/field catalogue with every label resolved through `t`.
 * Placeholders that are format examples (URLs, strftime patterns, tokens)
 * stay literal — they are values, not prose.
 */
export function buildTabs(t: Translate): TabDef[] {
  const RUN_MODE_CAPTURING = [
    { value: 'None',     label: t('None') },
    { value: 'Ondemand', label: t('On demand') },
    { value: 'Always',   label: t('Always') },
  ];

  const RUN_MODE_ANALYSING = [
    { value: 'None',   label: t('None') },
    { value: 'Always', label: t('Always') },
  ];

  const RUN_MODE_RECORDING = [
    { value: 'None',     label: t('None') },
    { value: 'OnMotion', label: t('On motion') },
    { value: 'Always',   label: t('Always') },
  ];

  const FUNCTION_OPTIONS = [
    { value: 'None',    label: t('None') },
    { value: 'Monitor', label: t('Monitor — live view, no recording') },
    { value: 'Modect',  label: t('Modect — record on motion') },
    { value: 'Record',  label: t('Record — continuous') },
    { value: 'Mocord',  label: t('Mocord — continuous + motion-tag') },
    { value: 'Nodect',  label: t('Nodect — no motion, no record') },
  ];

  const MONITOR_TYPE_OPTIONS = [
    { value: 'Ffmpeg',  label: t('FFmpeg') },
    { value: 'Remote',  label: t('Remote (HTTP MJPEG)') },
    { value: 'Local',   label: t('Local device (V4L)') },
    { value: 'File',    label: t('File (loop)') },
    { value: 'WebSite', label: t('Website') },
    { value: 'VNC',     label: t('VNC') },
  ];

  /** Types a monitor may still be stored as, but that nobody can pick any more. */
  const MONITOR_TYPE_REMOVED = [
    { value: 'cURL',   label: t('cURL (removed)') },
  ];

  const DECODING_OPTIONS = [
    { value: 'None',                label: t('None') },
    { value: 'Ondemand',            label: t('On demand') },
    { value: 'KeyFrames',           label: t('Key frames only') },
    { value: 'KeyFrames+Ondemand',  label: t('Key frames + on demand') },
    { value: 'Always',              label: t('Always') },
  ];

  const ORIENTATION_OPTIONS = [
    { value: 'ROTATE_0',   label: t('Default (0°)') },
    { value: 'ROTATE_90',  label: t('Rotate right (90°)') },
    { value: 'ROTATE_180', label: t('Rotate 180°') },
    { value: 'ROTATE_270', label: t('Rotate left (270°)') },
    { value: 'FLIP_HORI',  label: t('Flip horizontally') },
    { value: 'FLIP_VERT',  label: t('Flip vertically') },
  ];

  const OUTPUT_CONTAINER_OPTIONS = [
    { value: 'auto', label: t('Auto') },
    { value: 'mp4',  label: t('MP4') },
    { value: 'mkv',  label: t('MKV') },
    { value: 'webm', label: t('WebM') },
  ];

  const ANALYSIS_SOURCE_OPTIONS = [
    { value: 'Primary',   label: t('Primary stream') },
    { value: 'Secondary', label: t('Secondary stream') },
  ];

  const RECORDING_SOURCE_OPTIONS = [
    { value: 'Primary',   label: t('Primary') },
    { value: 'Secondary', label: t('Secondary') },
    { value: 'Both',      label: t('Both') },
  ];

  const ANALYSIS_IMAGE_OPTIONS = [
    { value: 'FullColour', label: t('Full colour') },
    { value: 'YChannel',   label: t('Y channel (luma only)') },
  ];

  const EVENT_CLOSE_MODE_OPTIONS = [
    { value: 'idle',     label: t('Idle (default)') },
    { value: 'time',     label: t('Time-based') },
    { value: 'duration', label: t('Fixed duration') },
    { value: 'alarm',    label: t('On alarm end') },
    { value: 'system',   label: t('System') },
  ];

  const DEVICE_CLASS_OPTIONS = [
    { value: 'Camera',  label: t('Camera') },
    { value: 'Speaker', label: t('Speaker') },
  ];

  const IMPORTANCE_OPTIONS = [
    { value: 'Normal', label: t('Normal') },
    { value: 'Less',   label: t('Less') },
    { value: 'Not',    label: t('Not important') },
  ];

  /**
   * Legacy ZM label-size enum (`monitor.php` `$label_size`): 1–4, stored as
   * a small int. New monitors default to 2 ("Default").
   */
  const LABEL_SIZE_OPTIONS = [
    { value: 1, label: t('Small') },
    { value: 2, label: t('Default') },
    { value: 3, label: t('Large') },
    { value: 4, label: t('Extra Large') },
  ];

  /** RTSP transport for FFmpeg/libVLC sources (`$rtspFFMpegMethods`). */
  const FFMPEG_METHOD_OPTIONS = [
    { value: 'rtpRtsp',     label: t('TCP') },
    { value: 'rtpUni',      label: t('UDP') },
    { value: 'rtpMulti',    label: t('UDP multicast') },
    { value: 'rtpRtspHttp', label: t('HTTP tunnel') },
  ];

  /** Remote + RTSP protocol (`$rtspMethods`). */
  const RTSP_METHOD_OPTIONS = [
    { value: 'rtpUni',      label: t('RTP/Unicast') },
    { value: 'rtpMulti',    label: t('RTP/Multicast') },
    { value: 'rtpRtsp',     label: t('RTP/RTSP') },
    { value: 'rtpRtspHttp', label: t('RTP/RTSP/HTTP') },
  ];

  /** Remote + HTTP protocol (`$httpMethods`; legacy unsets JPEG tags as unsupported). */
  const HTTP_METHOD_OPTIONS = [
    { value: 'simple',   label: t('Simple') },
    { value: 'regexp',   label: t('Regexp') },
  ];

  /**
   * Remote protocols (`$remoteProtocols`). ZoneMinder's own RTSP capture is
   * gone in 1.39.41; a monitor already saved as rtsp still shows it, marked
   * removed, with the deprecation warning.
   */
  const REMOTE_PROTOCOL_OPTIONS = [
    { value: 'http', label: t('HTTP') },
  ];
  const REMOTE_PROTOCOL_REMOVED = [
    { value: 'rtsp', label: t('RTSP (removed)') },
  ];
  const RTSP_DEPRECATED = t('ZoneMinder’s own RTSP support has been removed in favour of Ffmpeg. This monitor will not capture until you change it to Type Ffmpeg, putting the full rtsp:// URL in Source Path. The capture log names the exact URL to use.');

  /** `SaveJPEGs` is a 0–3 bitmask: bit 0 = capture frames, bit 1 = analysis frames. */
  const SAVE_JPEGS_OPTIONS = [
    { value: 0, label: t('Disabled') },
    { value: 1, label: t('Frames only') },
    { value: 2, label: t('Analysis images only (if available)') },
    { value: 3, label: t('Frames + Analysis images') },
  ];

  /** `VideoWriter`: 0 disabled, 1 re-encode, 2 camera passthrough (FFmpeg sources only). */
  const VIDEO_WRITER_OPTIONS = [
    { value: 0, label: t('Disabled') },
    { value: 1, label: t('Encode') },
    { value: 2, label: t('Camera passthrough') },
  ];

  /** `OutputCodec` is an FFmpeg `AVCodecID`; 0 lets ZoneMinder pick. */
  const OUTPUT_CODEC_OPTIONS = [
    { value: 0,   label: t('Auto') },
    { value: 27,  label: 'h264' },
    { value: 173, label: 'h265/hevc' },
    { value: 167, label: 'vp9' },
    { value: 226, label: 'av1' },
  ];

  const DECODER_OPTIONS = [
    { value: 'auto', label: t('Auto') },
    ...DECODER_NAMES.map((name) => ({ value: name, label: name })),
  ];

  const ENCODER_OPTIONS = [
    { value: 'auto', label: t('Auto') },
    ...ENCODER_NAMES.map((name) => ({ value: name, label: name })),
  ];

  /** Target colourspace (`$Colours`): bytes per pixel. */
  const COLOURS_OPTIONS = [
    { value: 1, label: t('8-bit greyscale') },
    { value: 3, label: t('24-bit colour') },
    { value: 4, label: t('32-bit colour') },
  ];

  /** `Deinterlacing` bit-packed constants (`$deinterlaceopts`). */
  const DEINTERLACE_OPTIONS = [
    { value: 0x00000000, label: t('Disabled') },
    { value: 0x00001E04, label: t('Four field motion adaptive — soft') },
    { value: 0x00001404, label: t('Four field motion adaptive — medium') },
    { value: 0x00000A04, label: t('Four field motion adaptive — hard') },
    { value: 0x00000001, label: t('Discard') },
    { value: 0x00000002, label: t('Linear') },
    { value: 0x00000003, label: t('Blend') },
    { value: 0x00000205, label: t('Blend (25%)') },
  ];

  /** Local (V4L2) sources add the driver-side field modes (`$deinterlaceopts_v4l2`). */
  const DEINTERLACE_V4L2_OPTIONS = [
    ...DEINTERLACE_OPTIONS,
    { value: 0x02000000, label: t('V4L2: capture top field only') },
    { value: 0x03000000, label: t('V4L2: capture bottom field only') },
    { value: 0x07000000, label: t('V4L2: alternate fields (bob)') },
    { value: 0x01000000, label: t('V4L2: progressive') },
    { value: 0x04000000, label: t('V4L2: interlaced') },
  ];

  const V4L_MULTI_BUFFER_OPTIONS = [
    { value: 1, label: t('Yes') },
    { value: 0, label: t('No') },
  ];

  const RTSP2WEB_TYPE_OPTIONS = [
    { value: 'HLS',    label: t('HLS') },
    { value: 'MSE',    label: t('MSE') },
    { value: 'WebRTC', label: t('WebRTC') },
  ];

  const DEFAULT_CODEC_OPTIONS = [
    { value: 'auto',  label: t('Auto') },
    { value: 'MP4',   label: t('MP4') },
    { value: 'MJPEG', label: t('MJPEG') },
  ];

  /**
   * Legacy playback speeds (`config.php` `$rates`), in percent. The legacy
   * list also has reverse speeds (-25 … -1600); the request schema floors
   * `default_rate` at 0, so they are left out.
   */
  const DEFAULT_RATE_OPTIONS = [
    { value: 0,    label: t('Stop') },
    { value: 25,   label: '1/4x' },
    { value: 50,   label: '1/2x' },
    { value: 100,  label: '1x' },
    { value: 200,  label: '2x' },
    { value: 500,  label: '5x' },
    { value: 1000, label: '10x' },
    { value: 1600, label: '16x' },
  ];

  /** Legacy viewer scales (`config.php` `$scales`). Stored as text. */
  const DEFAULT_SCALE_OPTIONS = [
    { value: '0',            label: t('Auto') },
    { value: '100',          label: t('Actual') },
    { value: 'fit_to_width', label: t('Fit to width') },
    { value: '480px',        label: t('Max 480px') },
    { value: '640px',        label: t('Max 640px') },
    { value: '800px',        label: t('Max 800px') },
    { value: '1024px',       label: t('Max 1024px') },
    { value: '1280px',       label: t('Max 1280px') },
    { value: '1600px',       label: t('Max 1600px') },
  ];

  // Libvlc left `MonitorType` in 1.39.41; the editor no longer knows it.
  const STREAMING: FieldVisibility = { types: ['Ffmpeg'] };
  const REMOTE: FieldVisibility = { types: ['Remote'] };
  const LOCAL: FieldVisibility = { types: ['Local'] };
  const NOT_WEBSITE: FieldVisibility = { notTypes: ['WebSite'] };
  const IMAGE_ADJUST_HELP = t('-1 = camera default.');
  // Legacy `monitor.php` offers only General and Source to a Web Site
  // monitor, no Timestamp to a Speaker, and Control only to Control viewers.
  const notWebSite = (d: Record<string, FieldValue>) => d.type !== 'WebSite';
  // monitor.js: the secondary sources wait for a second path, codec and
  // encoder for Encode, the Janus extras for Janus.
  const hasSecondPath = (d: Record<string, FieldValue>) => isSet(d.second_path);
  const encodes = (d: Record<string, FieldValue>) => Number(d.video_writer) === 1;
  const janusOn = (d: Record<string, FieldValue>) => Number(d.janus_enabled) === 1;
  const FPS_CAUTION = t('CAUTION: See the help text');
  const PORT_PATTERN = /^(|\d{1,5})$/;
  const PORT_HELP = t('Port must be a number between 0 and 65535.');
  // zmc runs the event commands as shell commands, so only System editors may
  // change them (upstream GHSA-vcrj-35c6-g97c).
  const SYSTEM_EDIT = { feature: 'system', level: 'Edit', reason: t('Requires System edit permission') } as const;

  return [
    {
      id: 'general',
      label: t('General'),
      description: t('Identity, make and model, and how this monitor relates to the rest of the system.'),
      fields: [
        { kind: 'undelete',  key: 'deleted',      label: t('Restore this deleted monitor'), span: 2,
          visibleIf: (_d, stored) => isSet(stored.deleted),
          help: t('The monitor is soft-deleted. Tick this and save to bring it back.') },
        { kind: 'text',      key: 'name',         label: t('Name'), span: 2, required: true },
        { kind: 'textarea',  key: 'notes',        label: t('Notes'), span: 2,
          help: t('Free-form metadata. ZoneMinder convention: key=value pairs.') },
        { kind: 'select',    key: 'device_class', label: t('Device class'), options: DEVICE_CLASS_OPTIONS,
          help: t('What the device is, as opposed to Source type, which is how it is captured. An IP speaker is still captured over FFmpeg.') },
        { kind: 'select',    key: 'type',         label: t('Source type'), options: MONITOR_TYPE_OPTIONS,
          storedOnlyOptions: MONITOR_TYPE_REMOVED,
          help: t('Backend used to ingest the camera feed. The Source tab changes with it.') },
        { kind: 'select',    key: 'function',     label: t('Function'),
          options: FUNCTION_OPTIONS,
          help: t('Master switch that controls how the monitor captures, analyses, and records.') },
        { kind: 'select',    key: 'importance',   label: t('Importance'), options: IMPORTANCE_OPTIONS },
        { kind: 'toggle',    key: 'decoding_enabled', label: t('Decoding enabled'),
          help: t('Off skips decoding entirely — no live view, no motion detection; passthrough recording still works.') },
        { kind: 'manufacturer-select', key: 'manufacturer_id', label: t('Manufacturer') },
        { kind: 'model-select',        key: 'model_id',        label: t('Model') },
        { kind: 'server-select',       key: 'server_id',       label: t('Server'),
          help: t('Which server in a multi-server install runs this monitor’s capture daemon.') },
        { kind: 'number',    key: 'refresh',      label: t('Refresh (s)'), min: 0, integer: true,
          help: t('Website monitors: how often the page is reloaded.') },
        { kind: 'linked-monitors', key: 'linked_monitors', label: t('Linked monitors'), span: 2,
          help: t('An alarm on any linked monitor also triggers this one.') },
        { kind: 'triggers',  key: '_triggers',    label: t('Triggers'), virtual: true,
          help: t('X10 is the only trigger type ZoneMinder has, and it is not supported here.') },
      ],
    },
    {
      id: 'source',
      label: t('Source'),
      description: t('How the dashboard pulls frames from this camera.'),
      fields: [
        { kind: 'group',     key: '_run',         label: t('Run mode') },
        { kind: 'select',    key: 'capturing',    label: t('Capturing'),  options: RUN_MODE_CAPTURING },
        { kind: 'select',    key: 'decoding',     label: t('Decoding'),   options: DECODING_OPTIONS },

        { kind: 'group',     key: '_endpoint',    label: t('Stream') },

        // Local (V4L2)
        { kind: 'text',      key: 'device',       label: t('Device path'), show: LOCAL, placeholder: '/dev/video0',
          pattern: /^(|\/dev\/[\w/.-]+)$/, patternHelp: t('Device must be a /dev path, e.g. /dev/video0.') },
        { kind: 'select',    key: 'channel',      label: t('Device channel'), show: LOCAL, options: V4L2_CHANNEL_OPTIONS },
        { kind: 'select',    key: 'format',       label: t('Device format'), show: LOCAL, options: V4L2_FORMAT_OPTIONS },
        { kind: 'select',    key: 'palette',      label: t('Capture palette'), show: LOCAL, options: v4l2PaletteOptions(t) },
        { kind: 'select',    key: 'v4l_multi_buffer', label: t('V4L multi-buffer'), show: LOCAL,
          options: V4L_MULTI_BUFFER_OPTIONS, nullOption: t('Use config value') },
        { kind: 'number',    key: 'v4l_captures_per_frame', label: t('V4L captures per frame'), show: LOCAL, min: 1, integer: true },

        // Remote (HTTP / RTSP) and VNC
        { kind: 'select',    key: 'protocol',     label: t('Protocol'), show: REMOTE, options: REMOTE_PROTOCOL_OPTIONS,
          storedOnlyOptions: REMOTE_PROTOCOL_REMOVED, storedOnlyWarning: RTSP_DEPRECATED },
        { kind: 'select',    key: 'method',       label: t('Method'), show: { types: ['Remote'], protocols: ['http', ''] },
          options: HTTP_METHOD_OPTIONS },
        { kind: 'select',    key: 'method',       label: t('Method'), show: { types: ['Remote'], protocols: ['rtsp'] },
          options: RTSP_METHOD_OPTIONS },
        { kind: 'text',      key: 'host',         label: t('Host'), show: { types: ['Remote', 'VNC'] } },
        { kind: 'text',      key: 'port',         label: t('Port'), show: { types: ['Remote', 'VNC'] },
          pattern: PORT_PATTERN, patternHelp: PORT_HELP },
        { kind: 'text',      key: 'path',         label: t('Remote host path'), show: REMOTE, span: 2 },
        { kind: 'text',      key: 'sub_path',     label: t('Remote host sub-path'), show: REMOTE, span: 2,
          help: t('Secondary (low-res) path on the same host, used for analysis.') },

        // FFmpeg / libVLC
        { kind: 'text',      key: 'path',         label: t('Source path'), show: STREAMING, span: 2,
          placeholder: 'rtsp://192.168.1.10:554/Streaming/Channels/101' },
        { kind: 'select',    key: 'method',       label: t('Method'), show: STREAMING, options: FFMPEG_METHOD_OPTIONS,
          help: t('RTSP transport. TCP is the reliable default; UDP has lower latency but drops frames on a busy network.') },
        { kind: 'text',      key: 'options',      label: t('Options'), show: STREAMING, span: 2,
          placeholder: 'rtsp_transport=tcp,stimeout=5000000' },
        { kind: 'text',      key: 'second_path',  label: t('Secondary path'), show: STREAMING, span: 2,
          help: t('Optional low-res stream for analysis while keeping the primary for recording.') },
        { kind: 'select',    key: 'decoder',      label: t('Decoder'), show: STREAMING, options: DECODER_OPTIONS,
          nullOption: t('Default') },
        { kind: 'text',      key: 'decoder_hw_accel_name',   label: t('Decoder hardware acceleration'), show: STREAMING,
          placeholder: 'vaapi', help: t('FFmpeg hwaccel name: vaapi, cuda, qsv, videotoolbox …') },
        { kind: 'text',      key: 'decoder_hw_accel_device', label: t('Decoder hardware device'), show: STREAMING,
          placeholder: '/dev/dri/renderD128' },

        // File / cURL / Website paths
        { kind: 'text',      key: 'path',         label: t('Source path'), show: { types: ['File'] }, span: 2,
          placeholder: '/var/lib/zoneminder/sample.mp4' },
        { kind: 'text',      key: 'path',         label: t('URL'), show: { types: ['cURL'] }, span: 2,
          placeholder: 'http://192.168.1.10/snapshot.jpg' },
        { kind: 'text',      key: 'path',         label: t('Website URL'), show: { types: ['WebSite'] }, span: 2,
          placeholder: 'https://example.net/dashboard' },

        // Credentials (every type that authenticates)
        { kind: 'text',      key: 'user',         label: t('Username'), show: { types: ['Ffmpeg', 'Remote', 'cURL', 'VNC'] } },
        { kind: 'password',  key: 'pass',         label: t('Password'), show: { types: ['Ffmpeg', 'Remote', 'cURL', 'VNC'] } },

        { kind: 'group',     key: '_image',       label: t('Image') },
        { kind: 'select',    key: 'colours',      label: t('Target colourspace'), show: NOT_WEBSITE, options: COLOURS_OPTIONS },
        { kind: 'resolution', key: 'width',       label: t('Capture resolution (px)'), show: NOT_WEBSITE, span: 2 },
        { kind: 'number',    key: 'width',        label: t('Width (px)'), show: { types: ['WebSite'] }, min: 1, integer: true },
        { kind: 'number',    key: 'height',       label: t('Height (px)'), show: { types: ['WebSite'] }, min: 1, integer: true },
        { kind: 'select',    key: 'orientation',  label: t('Orientation'), show: NOT_WEBSITE, options: ORIENTATION_OPTIONS,
          help: t('Rotates / flips the displayed image. Affects live and recorded frames.') },
        { kind: 'select',    key: 'deinterlacing', label: t('Deinterlacing'), show: LOCAL, options: DEINTERLACE_V4L2_OPTIONS },
        { kind: 'select',    key: 'deinterlacing', label: t('Deinterlacing'), show: { notTypes: ['Local', 'WebSite'] },
          options: DEINTERLACE_OPTIONS },
        { kind: 'number',    key: 'max_fps',      label: t('Max FPS'), show: NOT_WEBSITE, min: 0, cautionWhenSet: FPS_CAUTION,
          help: t('0 = unlimited. For streaming IP cameras, set the frame rate in the camera instead. Limiting it here delays live video, skips frames irregularly and misses events.') },
        { kind: 'number',    key: 'alarm_max_fps',label: t('Alarm max FPS'), show: NOT_WEBSITE, min: 0, cautionWhenSet: FPS_CAUTION,
          help: t('0 = unlimited. Overrides Max FPS while in alarm, with the same limitations.') },

        { kind: 'group',     key: '_adjust',      label: t('Image adjustments') },
        { kind: 'number',    key: 'brightness',   label: t('Brightness'), show: NOT_WEBSITE, min: -1, integer: true, help: IMAGE_ADJUST_HELP },
        { kind: 'number',    key: 'contrast',     label: t('Contrast'),   show: NOT_WEBSITE, min: -1, integer: true, help: IMAGE_ADJUST_HELP },
        { kind: 'number',    key: 'hue',          label: t('Hue'),        show: NOT_WEBSITE, min: -1, integer: true, help: IMAGE_ADJUST_HELP },
        { kind: 'number',    key: 'colour',       label: t('Colour'),     show: NOT_WEBSITE, min: -1, integer: true, help: IMAGE_ADJUST_HELP },
      ],
    },
    {
      id: 'analysis',
      visibleIf: notWebSite,
      label: t('Analysis'),
      description: t('Motion-detection tuning.'),
      fields: [
        { kind: 'select', key: 'analysing',           label: t('Analysing'),           options: RUN_MODE_ANALYSING },
        { kind: 'select', key: 'analysis_source',     label: t('Analysis source'),     options: ANALYSIS_SOURCE_OPTIONS,
          visibleIf: hasSecondPath },
        { kind: 'select', key: 'analysis_image',      label: t('Analysis image'),      options: ANALYSIS_IMAGE_OPTIONS },
        { kind: 'number', key: 'analysis_fps_limit',  label: t('Analysis FPS limit'), min: 0,
          help: t('0 = match capture FPS. Lower values reduce CPU at the cost of slower motion detection.') },
        { kind: 'number', key: 'ref_blend_perc',      label: t('Ref image blend %'), min: 0, max: 100, integer: true,
          help: t('How fast the reference frame absorbs new pixels. Higher = adapts faster, misses slower motion.') },
        { kind: 'number', key: 'alarm_ref_blend_perc',label: t('Alarm ref blend %'), min: 0, max: 100, integer: true },
        { kind: 'number', key: 'analysis_update_delay', label: t('Analysis update delay (s)'), min: 0, integer: true },
        { kind: 'toggle', key: 'use_amcrest_api',     label: t('Use Amcrest API'),
          help: t('Poll the Amcrest/Dahua HTTP event API for motion instead of analysing frames.') },
        { kind: 'group',  key: '_audio',              label: t('Audio detection') },
        { kind: 'toggle', key: 'audio_detection',     label: t('Audio detection'), show: { types: ['Ffmpeg'] },
          help: t('Score the monitor on how loud its audio is, alongside motion. FFmpeg sources only.') },
        { kind: 'number', key: 'audio_threshold',     label: t('Audio threshold'), min: 0, max: 100, integer: true,
          show: { types: ['Ffmpeg'] },
          help: t('Level, 0-100, at or above which the monitor alarms. 0 turns audio detection off. Measure the device’s quiet level first and set this above it.') },
        { kind: 'audio-level', key: '_audio_level',   label: t('Current level'), virtual: true,
          show: { types: ['Ffmpeg'] }, visibleIf: monitorExists,
          help: t('Live reading from the capture process, on the same 0-100 scale as the threshold. Watch it while the room is quiet to find the floor, then make some noise to see the range.') },
        { kind: 'number', key: 'audio_alarm_score',   label: t('Audio alarm score'), min: 0, max: 255, integer: true,
          show: { types: ['Ffmpeg'] },
          help: t('Score contributed to a frame while the audio level is over the threshold.') },
      ],
    },
    {
      id: 'recording',
      visibleIf: notWebSite,
      label: t('Recording'),
      description: t('When and how events are written to disk.'),
      fields: [
        { kind: 'select', key: 'recording',          label: t('Recording'),         options: RUN_MODE_RECORDING },
        { kind: 'select', key: 'recording_source',   label: t('Recording source'),  options: RECORDING_SOURCE_OPTIONS,
          visibleIf: hasSecondPath },
        { kind: 'storage-select', key: 'storage_id', label: t('Storage area') },
        { kind: 'select', key: 'video_writer',       label: t('Video writer'), options: VIDEO_WRITER_OPTIONS,
          help: t('Camera passthrough copies the camera’s H.264/H.265 without re-encoding — FFmpeg sources only.') },
        { kind: 'select', key: 'save_jpe_gs',        label: t('Save JPEGs'), options: SAVE_JPEGS_OPTIONS,
          help: t('Stores per-frame JPEGs in addition to the video — large disk cost; needed for some legacy tooling.') },
        { kind: 'toggle', key: 'record_audio',       label: t('Record audio') },
        { kind: 'select', key: 'output_codec',       label: t('Output codec'), options: OUTPUT_CODEC_OPTIONS, visibleIf: encodes },
        { kind: 'select', key: 'encoder',            label: t('Encoder'), options: ENCODER_OPTIONS, nullOption: t('Default'),
          visibleIf: encodes, disabledOption: (v, d) => !encoderFitsCodec(v, d.output_codec),
          help: t('Only the encoders that produce the chosen output codec can be picked.') },
        { kind: 'encoder-template', key: '_encoder_template', label: t('Encoder template'), virtual: true, span: 2,
          visibleIf: (d, s, ctx) => encodes(d) && encoderHasTemplates(d, s, ctx),
          help: t('Merges the template’s settings into the encoder parameters; keys already there take the template’s value.') },
        { kind: 'textarea', key: 'encoder_parameters', label: t('Encoder parameters'), span: 2,
          placeholder: 'crf=23\npreset=veryfast', diagnostic: encoderParamsDiagnostic(t) },
        { kind: 'text',   key: 'encoder_hw_accel_name',   label: t('Encoder hardware acceleration'), visibleIf: encodes,
          placeholder: 'vaapi', help: t('ffmpeg -hwaccel: vaapi for Intel graphics, cuda for NVIDIA.') },
        { kind: 'text',   key: 'encoder_hw_accel_device', label: t('Encoder hardware device'), visibleIf: encodes,
          placeholder: '/dev/dri/renderD128', help: t('ffmpeg -hwaccel_device. Only needed with several GPUs.') },
        { kind: 'select', key: 'output_container',   label: t('Output container'),  options: OUTPUT_CONTAINER_OPTIONS },
        { kind: 'toggle', key: 'wall_clock_timestamps', label: t('Wall-clock timestamps'),
          visibleIf: (d) => !encodes(d),
          help: t('Stamp recorded packets with the time they arrived instead of the camera’s own timestamps.') },
        { kind: 'select', key: 'event_close_mode',   label: t('Event close mode'),  options: EVENT_CLOSE_MODE_OPTIONS },
        { kind: 'text',   key: 'event_prefix',       label: t('Event prefix') },
        { kind: 'number', key: 'section_length',     label: t('Section length (s)'), min: 0, integer: true,
          help: t('Continuous recordings split into events of this length.') },
        { kind: 'toggle', key: 'section_length_warn', label: t('Warn when a section runs long'),
          help: t('Log a warning when an event exceeds the section length.') },
        { kind: 'number', key: 'min_section_length', label: t('Minimum section length (s)'), min: 0, integer: true,
          help: t('Events shorter than this are not closed on schedule.') },
        { kind: 'text',   key: 'event_start_command',label: t('Event start command'), span: 2, requires: SYSTEM_EDIT },
        { kind: 'text',   key: 'event_end_command',  label: t('Event end command'),   span: 2, requires: SYSTEM_EDIT },
      ],
    },
    {
      id: 'buffers',
      visibleIf: notWebSite,
      label: t('Buffers'),
      description: t('Frame buffer sizing — read-most-do-not-touch territory.'),
      fields: [
        { kind: 'number', key: 'image_buffer_count',      label: t('Image buffer size (frames)'), min: 1, integer: true },
        { kind: 'number', key: 'max_image_buffer_count',  label: t('Max image buffer (frames)'), min: 0, integer: true },
        { kind: 'number', key: 'warmup_count',            label: t('Warmup frames'), min: 0, integer: true },
        { kind: 'number', key: 'pre_event_count',         label: t('Pre-event frames'), min: 0, integer: true },
        { kind: 'number', key: 'post_event_count',        label: t('Post-event frames'), min: 0, integer: true },
        { kind: 'number', key: 'stream_replay_buffer',    label: t('Stream replay buffer'), min: 0, integer: true },
        { kind: 'number', key: 'alarm_frame_count',       label: t('Alarm frame count'), min: 1, integer: true },
        { kind: 'ram-estimate', key: '_ram',              label: t('Estimated RAM use'), virtual: true, span: 2,
          help: t('Shared memory for (image buffer + pre-event) frames at the capture size; the packet queue adds up to the max image buffer on top.') },
      ],
    },
    {
      id: 'viewing',
      visibleIf: notWebSite,
      label: t('Viewing'),
      description: t('Player + streaming-server toggles for the live view.'),
      fields: [
        { kind: 'toggle', key: 'rtsp_server',         label: t('RTSP server') },
        { kind: 'text',   key: 'rtsp_stream_name',    label: t('RTSP stream name') },
        { kind: 'toggle', key: 'janus_enabled',       label: t('Janus WebRTC') },
        { kind: 'toggle', key: 'janus_audio_enabled', label: t('Janus audio'), visibleIf: janusOn },
        { kind: 'toggle', key: 'restream',            label: t('Janus RTSP restream'),
          help: t('Janus pulls from ZoneMinder’s RTSP server instead of opening a second connection to the camera.') },
        { kind: 'toggle', key: 'go2rtc_enabled',      label: t('Go2RTC') },
        { kind: 'toggle', key: 'go2rtc_disable_back_channel', label: t('Disable Go2RTC audio backchannel'),
          visibleIf: (d) => Number(d.go2rtc_enabled) === 1,
          help: t('Stops Go2RTC opening the camera’s RTSP audio back channel, which on some cameras (Dahua in particular) stops ONVIF events and recording while someone watches live. Turn it off for two-way audio.') },
        { kind: 'toggle', key: 'rtsp2_web_enabled',   label: t('RTSP-to-Web') },
        { kind: 'select', key: 'rtsp2_web_type',      label: t('RTSP-to-Web type'), options: RTSP2WEB_TYPE_OPTIONS },
        { kind: 'select', key: 'stream_channel',      label: t('Stream source'), options: streamChannelOptions(t),
          visibleIf: streamsThroughServer,
          help: t('What Go2RTC and RTSP-to-Web pull from: ZoneMinder’s restream or the camera directly.') },
        { kind: 'text',   key: 'janus_profile_override', label: t('Janus profile-ID override'), visibleIf: janusOn,
          placeholder: '42e01f',
          help: t('H.264 profile-level-id Janus advertises. Safari needs a baseline/main profile here when the camera sends something exotic.') },
        { kind: 'number', key: 'janus_rtsp_session_timeout', label: t('Janus RTSP session timeout (s)'), min: 0, integer: true,
          visibleIf: janusOn },
        { kind: 'user-select', key: 'rtsp_user',      label: t('RTSP server auth user'),
          visibleIf: (d) => Number(d.restream) === 1,
          help: t('The ZoneMinder user the streaming services authenticate to the RTSP restream as.') },
        { kind: 'select', key: 'default_player',      label: t('Default player'), options: defaultPlayerOptions(t),
          optionShown: playerOffered,
          help: t('Go2RTC, RTSP-to-Web and Janus players are offered once that server is on.') },
        { kind: 'select', key: 'what_display',        label: t('Show'), options: whatDisplayOptions(t),
          help: t('Video, an audio visualization, or both. This interface does not draw the visualization yet; the setting is kept for the PHP views.') },
        { kind: 'select', key: 'default_rate',        label: t('Default rate'), options: DEFAULT_RATE_OPTIONS },
        { kind: 'select', key: 'default_scale',       label: t('Default scale'), options: DEFAULT_SCALE_OPTIONS },
        { kind: 'select', key: 'default_codec',       label: t('Default event view'), options: DEFAULT_CODEC_OPTIONS },
      ],
    },
    {
      id: 'timestamp',
      visibleIf: (d) => notWebSite(d) && d.device_class !== 'Speaker',
      label: t('Timestamp'),
      description: t('On-image timestamp label format and position.'),
      fields: [
        { kind: 'text',   key: 'label_format',        label: t('Timestamp label format'), span: 2,
          placeholder: '%N - %d/%m/%y %H:%M:%S',
          help: t('strftime-style format. %N = monitor name, %f = hundredths of a second, %Q = "show text" overlay.') },
        { kind: 'number', key: 'label_x',             label: t('Timestamp label X'), min: 0, integer: true,
          help: t('Pixel offset from the left edge of the frame.') },
        { kind: 'number', key: 'label_y',             label: t('Timestamp label Y'), min: 0, integer: true,
          help: t('Pixel offset from the top edge of the frame.') },
        { kind: 'select', key: 'label_size',          label: t('Font size'),
          options: LABEL_SIZE_OPTIONS,
          help: t('Bitmap font baked into the capture daemon. "Default" works for most resolutions.') },
      ],
    },
    {
      id: 'onvif',
      visibleIf: notWebSite,
      label: t('ONVIF'),
      description: t('ONVIF camera-side endpoint + credentials. Used for events + PTZ on supported devices.'),
      fields: [
        { kind: 'text',     key: 'onvif_url',            label: t('ONVIF URL'), span: 2,
          placeholder: 'http://192.168.0.10/onvif/device_service',
          help: t('Device-service endpoint — usually shown in the camera’s ONVIF status page.') },
        { kind: 'text',     key: 'onvif_username',       label: t('Username') },
        { kind: 'password', key: 'onvif_password',       label: t('Password') },
        { kind: 'text',     key: 'onvif_options',        label: t('ONVIF options'), span: 2,
          help: t('Free-form key=value pairs passed to the ONVIF client (e.g. ProfileToken=Profile_1).') },
        { kind: 'toggle',   key: 'onvif_event_listener', label: t('ONVIF event listener'),
          help: t('Subscribe to the camera’s ONVIF event push (motion / tamper). Polled if disabled.') },
        { kind: 'toggle',   key: 'soap_wsa_compl',       label: t('SOAP WS-Addressing compliance'),
          help: t('Some cameras need WS-Addressing headers on every SOAP call.') },
        { kind: 'toggle',   key: 'onvif_event_tags',     label: t('Tag events from ONVIF'),
          help: t('Tag events the ONVIF listener raises with what the camera detected (person, vehicle, a doorbell press), or with the alarm topic when it names no object.') },
        { kind: 'text',     key: 'onvif_events_path',    label: t('ONVIF events path'), span: 2,
          placeholder: '/onvif/event_service',
          help: t('Override when the camera’s events service is not at the advertised address.') },
        { kind: 'text',     key: 'onvif_alarm_text',     label: t('ONVIF alarm text'), span: 2,
          placeholder: 'MotionAlarm',
          help: t('Only ONVIF events whose text contains this string raise an alarm. Blank = any event.') },
      ],
    },
    {
      id: 'control',
      visibleIf: (d, can) => notWebSite(d) && can('control', 'View'),
      label: t('Control'),
      description: t('PTZ driver selection, addressing, and motion-tracking behaviour.'),
      fields: [
        { kind: 'toggle',         key: 'controllable',      label: t('Controllable'), span: 2,
          help: t('Master switch — when off, all PTZ inputs on this monitor are disabled.') },
        { kind: 'control-select', key: 'control_id',        label: t('Control type'), span: 2,
          link: { to: '/settings/ptz-controls', label: t('List') },
          editLink: { to: '/settings/ptz-controls', label: t('Edit') },
          help: t('PTZ driver template from the Controls catalogue (Pelco-D, Hikvision, ONVIF …).') },
        { kind: 'text',           key: 'control_device',    label: t('Control device'),
          placeholder: 'Profile_1',
          help: t('Profile token (ONVIF) or serial device path (e.g. /dev/ttyS0).') },
        { kind: 'text',           key: 'control_address',   label: t('Control address'),
          placeholder: 'user:pass@ip',
          help: t('Override address — leave blank to reuse the monitor source credentials.') },
        { kind: 'number',         key: 'auto_stop_timeout', label: t('Auto stop timeout (s)'), min: 0,
          help: t('Stops a continuous PTZ move after N seconds even if no stop command arrives.') },
        { kind: 'toggle',         key: 'track_motion',      label: t('Track motion'),
          help: t('When ON, the head moves to follow detected motion until the return delay elapses.') },
        { kind: 'number',         key: 'track_delay',       label: t('Track delay (s)'), min: 0, integer: true,
          help: t('Seconds between motion-tracking moves.') },
        { kind: 'return-location-select', key: 'return_location', label: t('Return location'),
          help: t('Where the head returns to once tracking ends: none, the Home preset, or a saved preset.') },
        { kind: 'number',         key: 'return_delay',      label: t('Return delay (s)'), min: 0, integer: true,
          help: t('Idle seconds before the head returns to its return location.') },
        { kind: 'toggle',         key: 'modect_during_ptz', label: t('Detect during PTZ'), span: 2,
          help: t('Run motion detection while the head is moving (usually off — produces false alarms).') },
      ],
    },
    {
      id: 'actions',
      visibleIf: notWebSite,
      label: t('Actions'),
      description: t('Lights and sounds this monitor drives on another device when an event or alarm starts or ends.'),
      panel: 'actions',
      fields: [],
    },
    {
      id: 'mqtt',
      visibleIf: notWebSite,
      label: t('MQTT'),
      description: t('Per-monitor MQTT subscriptions. Broker connection settings live in Settings → Config (MQTT).'),
      fields: [
        { kind: 'toggle', key: 'mqtt_enabled',       label: t('MQTT enabled'), span: 2,
          help: t('When ON, this monitor publishes event topics and listens on the subscriptions below.') },
        { kind: 'text',   key: 'mqtt_subscriptions', label: t('MQTT subscriptions'), span: 2,
          placeholder: 'home/sensors/door, alarms/#',
          help: t('Comma-separated topic patterns this monitor will subscribe to. Supports MQTT wildcards (+, #).') },
      ],
    },
    {
      id: 'misc',
      visibleIf: notWebSite,
      label: t('Misc'),
      description: t('Branding, signal checks, motion frame skipping, geolocation, and other low-traffic settings.'),
      fields: [
        { kind: 'color',  key: 'web_colour',          label: t('Web colour'),
          help: t('Colour used in lists / montage to identify this camera.') },
        { kind: 'toggle', key: 'exif',                label: t('Embed EXIF data'),
          help: t('Write capture time and monitor name into saved JPEGs.') },
        { kind: 'number', key: 'signal_check_points', label: t('Signal check points'), min: 0, integer: true,
          help: t('Pixels sampled per frame to detect signal loss. 0 disables the check.') },
        { kind: 'color',  key: 'signal_check_colour', label: t('Signal check colour'),
          help: t('The "no signal" colour the capture card shows when the camera drops.') },
        { kind: 'number', key: 'motion_frame_skip',   label: t('Motion frame skip'), min: 0, integer: true,
          help: t('Frames to skip between those analysed for motion.') },
        { kind: 'number', key: 'fps_report_interval', label: t('FPS report interval (frames)'), min: 0, integer: true },
        { kind: 'number', key: 'startup_delay',       label: t('Startup delay (s)'), min: 0, integer: true,
          help: t('Wait before the capture daemon starts — lets slow cameras boot.') },
        { kind: 'number', key: 'latitude',            label: t('Latitude'), min: -90, max: 90 },
        { kind: 'number', key: 'longitude',           label: t('Longitude'), min: -180, max: 180 },
      ],
    },
  ];
}

/** Tab catalogue in the active language. Rebuilt only when the language changes. */
export function useMonitorTabs(): TabDef[] {
  const { t } = useTranslation();
  return useMemo(() => buildTabs((key) => t(key)), [t]);
}

/**
 * English-only snapshot, for code that needs the tab/field *structure*
 * outside a component (diffing, key lookups). Anything that renders a
 * label must use `useMonitorTabs()` instead.
 */
export const TABS: TabDef[] = buildTabs((key) => key);

/* ------------------------------------------------------------------------ */
/*  Visibility + validation                                                 */
/* ------------------------------------------------------------------------ */

/** Whether a field is shown for the draft's current `type` / `protocol` (and its `visibleIf`). */
export function isFieldVisible(
  f: FieldDef,
  draft: Record<string, FieldValue>,
  stored: Record<string, FieldValue> = draft,
  ctx: FieldContext = NO_FIELD_CONTEXT,
): boolean {
  const s = f.show;
  if (f.visibleIf && !f.visibleIf(draft, stored, ctx)) return false;
  if (!s) return true;
  const type = String(draft.type ?? '');
  if (s.types && !s.types.includes(type)) return false;
  if (s.notTypes && s.notTypes.includes(type)) return false;
  if (s.protocols && !s.protocols.includes(String(draft.protocol ?? ''))) return false;
  return true;
}

/**
 * `monitor.js` greys out the encoders that cannot produce the chosen Output
 * Codec (an FFmpeg `AVCodecID`: 27 h264, 173 hevc, 167 vp9, 226 av1).
 * Auto is always allowed.
 */
export function encoderFitsCodec(encoder: string | number, codec: FieldValue | undefined): boolean {
  const e = String(encoder);
  if (e === 'auto') return true;
  switch (Number(codec)) {
    case 27: return e.includes('264');
    case 167: return e.includes('vp9');
    case 173: return e.includes('hevc') || e.includes('265');
    case 226: return e.includes('av1');
    default: return true;
  }
}

/** Legacy `update_players`: a player is offered only while its streaming server is on. */
export function playerOffered(player: string | number, draft: Record<string, FieldValue>): boolean {
  const p = String(player);
  if (p.includes('go2rtc')) return Number(draft.go2rtc_enabled) === 1;
  if (p.includes('rtsp2web')) return Number(draft.rtsp2_web_enabled) === 1;
  if (p.includes('janus')) return Number(draft.janus_enabled) === 1;
  return true;
}

/** The toggles that change which players are offered. */
export const PLAYER_SERVER_KEYS: readonly string[] = ['go2rtc_enabled', 'rtsp2_web_enabled', 'janus_enabled'];

/** Legacy `$players` (`monitor.php:1443`), in its order; `''` is Auto. */
export function defaultPlayerOptions(t: Translate): Array<{ value: string; label: string }> {
  return [
    { value: '', label: t('Auto') },
    { value: 'zms', label: 'ZMS MJPEG' },
    { value: 'go2rtc', label: 'Go2RTC Auto' },
    { value: 'go2rtc_webrtc', label: 'Go2RTC WEBRTC' },
    { value: 'go2rtc_mse', label: 'Go2RTC MSE' },
    { value: 'go2rtc_hls', label: 'Go2RTC HLS' },
    { value: 'rtsp2web_webrtc', label: 'RTSP2Web WEBRTC' },
    { value: 'rtsp2web_mse', label: 'RTSP2Web MSE' },
    { value: 'rtsp2web_hls', label: 'RTSP2Web HLS' },
    { value: 'janus', label: 'Janus' },
  ];
}

/** `Monitor::getStreamChannelOptions()`. */
export function streamChannelOptions(t: Translate): Array<{ value: string; label: string }> {
  return [
    { value: 'Restream', label: t('Restream') },
    { value: 'CameraDirectPrimary', label: t('Camera Direct Primary') },
    { value: 'CameraDirectSecondary', label: t('Camera Direct Secondary') },
  ];
}

/** `skins/classic/includes/config.php` `$whatDisplay`. */
export function whatDisplayOptions(t: Translate): Array<{ value: string; label: string }> {
  return [
    { value: 'OnlyVideo', label: t('Only video') },
    { value: 'OnlyAudioVisualization', label: t('Only audio visualization') },
    { value: 'VideoAudioVisualization', label: t('Video and audio visualization') },
  ];
}

/** Legacy shows Stream source only while Go2RTC or RTSP2Web is on (`monitor.js`). */
export function streamsThroughServer(d: Record<string, FieldValue>): boolean {
  return Number(d.go2rtc_enabled) === 1 || Number(d.rtsp2_web_enabled) === 1;
}

/** The Encoder Template row shows only when the chosen encoder has templates. */
export function encoderHasTemplates(d: Record<string, FieldValue>, _s: Record<string, FieldValue>, ctx: FieldContext): boolean {
  return ctx.templateEncoders.has(String(d.encoder ?? ''));
}

/** The audio meter reads a running monitor's shared memory, so a new monitor has none. */
export function monitorExists(_d: Record<string, FieldValue>, _s: Record<string, FieldValue>, ctx: FieldContext): boolean {
  return !ctx.isNew;
}

/** Legacy's lint under Encoder Parameters (`runLint`): keys the chosen encoder ignores. */
export function encoderParamsDiagnostic(t: Translate) {
  return (d: Record<string, FieldValue>): string | null => {
    const encoder = String(d.encoder ?? '');
    const keys = unknownParamKeys(d.encoder_parameters == null ? '' : String(d.encoder_parameters), encoder);
    if (!keys.length) return null;
    return t('Note: {{keys}} are not recognised options for {{encoder}} and will be ignored at runtime.')
      .replace('{{keys}}', keys.map((k) => `\`${k}\``).join(', '))
      .replace('{{encoder}}', `\`${encoder}\``);
  };
}

/** The tabs offered for this draft and user. */
export function visibleTabs(
  tabs: TabDef[],
  draft: Record<string, FieldValue>,
  can: (feature: PermFeature, level: PermLevel) => boolean,
): TabDef[] {
  return tabs.filter((tab) => !tab.visibleIf || tab.visibleIf(draft, can));
}

/** True for a non-empty value: a second path is set, a toggle is on. */
export function isSet(v: FieldValue | undefined): boolean {
  return v != null && String(v).trim() !== '' && String(v) !== '0';
}

/**
 * A field's red caution, or null: legacy shows it while the value is set (0
 * counts as unset), except for Local and File sources, which ZoneMinder paces
 * itself.
 */
export function cautionFor(f: FieldDef, draft: Record<string, FieldValue>): string | null {
  if (!f.cautionWhenSet || !isSet(draft[f.key]) || Number(draft[f.key]) === 0) return null;
  return ['Local', 'File'].includes(String(draft.type)) ? null : f.cautionWhenSet;
}

/** The id an {@link FieldDef.editLink} opens: the field's value when it names a record, else null. */
export function editLinkId(value: FieldValue | undefined): number | null {
  const n = Number(value);
  return value != null && value !== '' && Number.isInteger(n) && n > 0 ? n : null;
}

/** True when the signed-in user may not change `f` (see {@link FieldDef.requires}). */
export function isFieldLocked(
  f: FieldDef,
  can: (feature: PermFeature, level: PermLevel) => boolean,
): boolean {
  return !!f.requires && !can(f.requires.feature, f.requires.level);
}

/** Keys of every field in `tabs` the user may not change. */
export function lockedKeys(
  tabs: TabDef[],
  can: (feature: PermFeature, level: PermLevel) => boolean,
): Set<string> {
  return new Set(columnFields(tabs).filter((f) => isFieldLocked(f, can)).map((f) => f.key));
}

/**
 * What Save writes for fields greyed out by `disabledIf`: 0, whatever the
 * draft holds. Only keys whose draft value is not already 0 are returned.
 */
export function disabledSaveValues(tabs: TabDef[], draft: Record<string, FieldValue>): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const f of columnFields(tabs)) {
    if (f.disabledIf?.(draft) && Number(draft[f.key]) !== 0) out[f.key] = 0;
  }
  return out;
}

/** Only the fields of `tab` that apply to the draft (groups whose every field is hidden, or whose own `visibleIf` fails, are dropped too). */
export function visibleFields(
  tab: TabDef,
  draft: Record<string, FieldValue>,
  stored: Record<string, FieldValue> = draft,
  ctx: FieldContext = NO_FIELD_CONTEXT,
): FieldDef[] {
  const out: FieldDef[] = [];
  for (let i = 0; i < tab.fields.length; i++) {
    const f = tab.fields[i];
    if (f.kind === 'group') {
      if (f.visibleIf && !f.visibleIf(draft, stored, ctx)) continue;
      let hasVisible = false;
      for (let j = i + 1; j < tab.fields.length && tab.fields[j].kind !== 'group'; j++) {
        if (isFieldVisible(tab.fields[j], draft, stored, ctx)) { hasVisible = true; break; }
      }
      if (hasVisible) out.push(f);
    } else if (isFieldVisible(f, draft, stored, ctx)) {
      out.push(f);
    }
  }
  return out;
}

/** Every real (non-heading, non-virtual) field of `tabs`, companions included. */
export function columnFields(tabs: TabDef[]): FieldDef[] {
  return tabs
    .flatMap((tab) => tab.fields)
    .flatMap((f) => (f.companion ? [f, f.companion] : [f]))
    .filter((f) => f.kind !== 'group' && !f.virtual);
}

export type FieldErrors = Record<string, string>;

/**
 * Client-side validation over the visible fields: required, numeric bounds,
 * integer-ness, patterns. Returns `{ key: message }`; empty when clean.
 * Messages go through `t` so the builder stays usable from tests with the
 * identity translator.
 */
export function validateDraft(
  tabs: TabDef[],
  draft: Record<string, FieldValue>,
  t: Translate = (k) => k,
): FieldErrors {
  const errors: FieldErrors = {};
  const interpolate = (s: string, vars: Record<string, string | number>) =>
    s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''));
  for (const tab of tabs) {
    for (const f of visibleFields(tab, draft)) {
      if (f.kind === 'group' || f.virtual || errors[f.key]) continue;
      const v = draft[f.key];
      const empty = v == null || String(v).trim() === '';
      if (f.required && empty) {
        errors[f.key] = t('Required.');
        continue;
      }
      if (empty) continue;
      if (f.kind === 'number' || f.kind === 'resolution') {
        const n = Number(v);
        if (!Number.isFinite(n)) { errors[f.key] = t('Must be a number.'); continue; }
        if (f.integer && !Number.isInteger(n)) { errors[f.key] = t('Must be a whole number.'); continue; }
        if (f.min != null && n < f.min) { errors[f.key] = interpolate(t('Must be at least {{min}}.'), { min: f.min }); continue; }
        if (f.max != null && n > f.max) { errors[f.key] = interpolate(t('Must be at most {{max}}.'), { max: f.max }); continue; }
        if (f.kind === 'resolution') {
          const h = Number(draft.height);
          if (!(n >= 1) || !(h >= 1) || !Number.isInteger(n) || !Number.isInteger(h)) {
            errors[f.key] = t('Width and height must be whole numbers of at least 1.');
          }
        }
      }
      if (f.pattern && !f.pattern.test(String(v))) {
        errors[f.key] = f.patternHelp ?? t('Invalid value.');
      }
    }
  }
  return errors;
}

/**
 * zm-api's 422 envelope carries `details` as `[[field, message], …]`;
 * older builds used `[{ field: message }]` or `[{ field, message }]`. Map
 * any of those to `{ field: message }` so the editor can mark the inputs.
 */
export function fieldErrorsFromDetails(details: unknown): FieldErrors {
  const out: FieldErrors = {};
  if (!Array.isArray(details)) return out;
  for (const entry of details) {
    if (Array.isArray(entry) && entry.length >= 2 && typeof entry[0] === 'string') {
      out[entry[0]] = String(entry[1]);
    } else if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      // `{path, message}` points into a zm-next setting, not at the monitor's `path` column.
      if (typeof rec.path === 'string' && 'message' in rec) continue;
      if (typeof rec.field === 'string') {
        out[rec.field] = String(rec.message ?? rec.error ?? rec.reason ?? '');
      } else {
        for (const [k, v] of Object.entries(rec)) out[k] = String(v);
      }
    }
  }
  return out;
}

/** The tab a field lives on (first match), for jumping to a backend error. */
export function tabForField(tabs: TabDef[], key: string): string | undefined {
  return tabs.find((tab) => tab.fields.some((f) => f.key === key || f.companion?.key === key))?.id;
}
