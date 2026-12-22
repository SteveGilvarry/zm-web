import { describe, expect, it } from 'vitest';
import { CLASSIC_TABS, encoderFitsCodec, estimatedRamUse } from './classicFields';
import { disabledSaveValues, visibleFields, visibleTabs, type FieldValue } from './fields';

const allow = () => true;
const labelsOf = (tabId: string, draft: Record<string, FieldValue>, stored: Record<string, FieldValue> = draft) => {
  const tab = CLASSIC_TABS.find((t) => t.id === tabId)!;
  return visibleFields(tab, draft, stored).map((f) => f.label);
};

/**
 * Labels per tab as `monitor.php` renders them for an Ffmpeg camera
 * (captured `monitor_mid_2.html` from the 1.39.41 box), group headings
 * included. Encoder Template is missing because it shows only when the
 * encoder has templates (none are loaded here), Stream source because
 * neither Go2RTC nor RTSP2Web is on. monitor.js then hides, at load, Audio
 * Threshold and Audio Alarm Score (Audio Detection is off) and Use RTSP
 * Restream (RTSP Server is off), so those are left out too.
 */
const LEGACY_FFMPEG: Record<string, string[]> = {
  general: ['Name', 'Notes', 'Device Class', 'Manufacturer', 'Model', 'Server', 'Source Type', 'Groups', 'Triggers'],
  source: [
    'Capturing', 'Source Path', 'Username', 'Password', 'Method', 'Options', 'Decoding', 'Source Second Path',
    'Decoder', 'Decoder HW Accel Name', 'Decoder HW Accel Device', 'Target colorspace', 'Capture Resolution (pixels)',
    'Orientation', 'Deinterlacing', 'Maximum FPS', 'Alarm Maximum FPS',
  ],
  analysis: [
    'Motion detection', 'Motion Detection', 'Analysis Image', 'Analysis FPS', 'Reference Image Blend %ge',
    'Alarm Reference Image Blend %ge', 'Audio detection', 'Audio Detection', 'Current Level',
    'Other', 'Linked Monitors', 'Use Amcrest API',
  ],
  recording: [
    'Recording', 'Storage Area', 'Save JPEGs', 'Video Writer', 'Optional Encoder Parameters',
    'Encoder HW Accel Name', 'Encoder HW Accel Device', 'Output Container', 'Use Wallclock Timestamps',
    'Whether to store the audio stream when saving an event.', 'Event Start Command', 'Event End Command',
  ],
  viewing: [
    'Show', 'RTSP Server', 'RTSP Stream Name', 'Go2RTC Live Stream', 'RTSP2Web Live Stream', 'Janus Live Stream',
    'Default Player', 'Default Rate', 'Default Scale', 'Default Method For Event View',
  ],
  onvif: [
    'ONVIF URL', 'ONVIF Events Path', 'Username', 'Password', 'ONVIF Options', 'ONVIF Alarm Text',
    'SOAP WSA Compliance', 'ONVIF Event Listener', 'Tag Events From ONVIF',
  ],
  timestamp: ['Timestamp Label Format', 'Timestamp Label X', 'Timestamp Label Y', 'Font Size'],
  buffers: [
    'Image Buffer Size (frames)', 'Maximum Image Buffer Size (frames)', 'Warmup Frames', 'Pre Event Image Count',
    'Post Event Image Count', 'Stream Replay Image Buffer', 'Alarm Frame Count', 'Estimated Ram Use',
  ],
  control: [
    'Controllable', 'Control Type', 'Control Device', 'Control Address', 'Do motion detection during PTZ motion',
    'Auto Stop Timeout', 'Track Motion', 'Track Delay', 'Return Location', 'Return Delay',
  ],
  misc: [
    'Event Prefix', 'Section length', 'Minimum section length', 'Event Close Mode', 'Motion Frame Skip',
    'Analysis Update Delay', 'FPS Report Interval', 'Signal Check Points', 'Signal Check Colour', 'Web Colour',
    'Embed EXIF data into image', 'Importance', 'Startup Delay',
  ],
  mqtt: ['MQTT Enabled', 'MQTT Subscriptions'],
};

// Monitor 2 on the box: Ffmpeg, no second path, VideoWriter passthrough, Janus off.
const ffmpeg: Record<string, FieldValue> = {
  type: 'Ffmpeg', device_class: 'Camera', video_writer: 2, janus_enabled: 0, deleted: 0, analysing: 'Always', audio_detection: 0,
};

describe('classic catalogue follows monitor.php', () => {
  it('has the legacy tabs in the legacy order', () => {
    expect(visibleTabs(CLASSIC_TABS, ffmpeg, allow).map((t) => t.label)).toEqual([
      'General', 'Source', 'Analysis', 'Recording', 'Viewing', 'ONVIF', 'Timestamp', 'Buffers', 'Control', 'Actions', 'Misc', 'Zones', 'MQTT',
    ]);
  });

  for (const [tab, labels] of Object.entries(LEGACY_FFMPEG)) {
    it(`${tab}: the rendered labels, in order`, () => {
      expect(labelsOf(tab, ffmpeg)).toEqual(labels);
    });
  }

  it('Web Site gets General and Source only; Source is URL, size and refresh', () => {
    const site = { ...ffmpeg, type: 'WebSite' };
    expect(visibleTabs(CLASSIC_TABS, site, allow).map((t) => t.id)).toEqual(['general', 'source']);
    expect(labelsOf('source', site)).toEqual([
      'Capturing', 'Website URL', 'Width (pixels)', 'Height (pixels)', 'Web Site Refresh (Optional)', 'Decoding',
      'Maximum FPS', 'Alarm Maximum FPS',
    ]);
  });

  it('a Speaker loses Timestamp and Zones, and the picture-only analysis rows', () => {
    const speaker = { ...ffmpeg, device_class: 'Speaker' };
    const ids = visibleTabs(CLASSIC_TABS, speaker, allow).map((t) => t.id);
    expect(ids).not.toContain('timestamp');
    expect(ids).not.toContain('zones');
    expect(labelsOf('analysis', speaker)).not.toContain('Analysis Image');
    expect(labelsOf('analysis', speaker)).not.toContain('Reference Image Blend %ge');
  });

  it('Disable Go2RTC audio backchannel follows Go2RTC Live Stream (monitor.js manageGo2RTCDisableBackChannel)', () => {
    expect(labelsOf('viewing', { ...ffmpeg, go2rtc_enabled: 0 })).not.toContain('Disable Go2RTC audio backchannel');
    const on = labelsOf('viewing', { ...ffmpeg, go2rtc_enabled: 1 });
    expect(on.indexOf('Disable Go2RTC audio backchannel')).toBe(on.indexOf('Go2RTC Live Stream') + 1);
  });

  it('Control needs the Control view permission', () => {
    const noControl = (f: string) => f !== 'control';
    expect(visibleTabs(CLASSIC_TABS, ffmpeg, noControl).map((t) => t.id)).not.toContain('control');
  });

  it('per-type Source rows: Local, Remote, VNC, File', () => {
    expect(labelsOf('source', { ...ffmpeg, type: 'Local' })).toEqual([
      'Capturing', 'Device Path', 'Device Channel', 'Device Format', 'Capture Palette', 'Multi Buffering',
      'Captures Per Frame', 'Decoding', 'Target colorspace', 'Capture Resolution (pixels)', 'Orientation',
      'Deinterlacing', 'Maximum FPS', 'Alarm Maximum FPS',
    ]);
    expect(labelsOf('source', { ...ffmpeg, type: 'Remote', protocol: 'http' }).slice(0, 8)).toEqual([
      'Capturing', 'Username', 'Password', 'Protocol', 'Method', 'Host Name', 'Port', 'Path',
    ]);
    expect(labelsOf('source', { ...ffmpeg, type: 'VNC' }).slice(0, 5)).toEqual(['Capturing', 'Host Name', 'Port', 'Username', 'Password']);
    expect(labelsOf('source', { ...ffmpeg, type: 'File' }).slice(0, 3)).toEqual(['Capturing', 'Source Path', 'Decoding']);
  });

  it('the secondary sources appear once a second path exists', () => {
    const two = { ...ffmpeg, second_path: 'rtsp://cam/sub' };
    expect(labelsOf('analysis', two)).toContain('Analysis Source');
    expect(labelsOf('recording', two)).toContain('Recording Source');
  });

  it('Output Codec and Encoder only for Encode; the Janus extras only with Janus on', () => {
    expect(labelsOf('recording', { ...ffmpeg, video_writer: 1 })).toEqual(expect.arrayContaining(['Output Codec', 'Encoder']));
    expect(labelsOf('viewing', { ...ffmpeg, janus_enabled: 1 })).toEqual(expect.arrayContaining([
      'Janus Live Stream Audio', 'Janus Profile-ID Override', 'Janus RTSP Session Timeout Override',
    ]));
    expect(labelsOf('viewing', { ...ffmpeg, rtsp_server: 1, janus_enabled: 1, restream: 1 })).toContain('User for RTSP Server Auth');
  });

  it('Motion Detection None hides the analysis rows and audio detection (monitor.js Analysing_onChange)', () => {
    const none = labelsOf('analysis', { ...ffmpeg, analysing: 'None', audio_detection: 1 });
    for (const label of [
      'Analysis Image', 'Analysis FPS', 'Reference Image Blend %ge', 'Alarm Reference Image Blend %ge',
      'Audio detection', 'Audio Detection', 'Audio Threshold', 'Audio Alarm Score',
    ]) expect(none).not.toContain(label);
    expect(none).toEqual(expect.arrayContaining(['Motion Detection', 'Current Level', 'Linked Monitors']));
  });

  it('Audio Threshold and Audio Alarm Score show once Audio Detection is ticked (monitor.js AudioDetection_onChange)', () => {
    expect(labelsOf('analysis', ffmpeg)).not.toContain('Audio Threshold');
    const on = labelsOf('analysis', { ...ffmpeg, audio_detection: 1 });
    expect(on.slice(on.indexOf('Audio Detection'))).toEqual(
      ['Audio Detection', 'Audio Threshold', 'Current Level', 'Audio Alarm Score', 'Other', 'Linked Monitors', 'Use Amcrest API'],
    );
    // Not Ffmpeg: legacy posts the box as a hidden input, which is never checked.
    expect(labelsOf('analysis', { ...ffmpeg, type: 'Local', audio_detection: 1 })).not.toContain('Audio Threshold');
  });

  it('Use RTSP Restream needs RTSP Server and a streaming service on (monitor.js updateRestreamVisibility)', () => {
    expect(labelsOf('viewing', { ...ffmpeg, rtsp_server: 1 })).not.toContain('Use RTSP Restream');
    expect(labelsOf('viewing', { ...ffmpeg, go2rtc_enabled: 1 })).not.toContain('Use RTSP Restream');
    for (const service of ['janus_enabled', 'go2rtc_enabled', 'rtsp2_web_enabled']) {
      expect(labelsOf('viewing', { ...ffmpeg, rtsp_server: 1, [service]: 1 })).toContain('Use RTSP Restream');
    }
    // The auth user follows the restream row as well as its own box.
    expect(labelsOf('viewing', { ...ffmpeg, restream: 1 })).not.toContain('User for RTSP Server Auth');
  });

  it('Undelete shows on a monitor stored as deleted, and stays while it is being undeleted', () => {
    expect(labelsOf('general', ffmpeg)).not.toContain('Monitor is Deleted, Undelete?');
    expect(labelsOf('general', { ...ffmpeg, deleted: 0 }, { ...ffmpeg, deleted: 1 })[0]).toBe('Monitor is Deleted, Undelete?');
  });
});

describe('encoderFitsCodec (monitor.js OutputCodec onchange)', () => {
  it('keeps only the encoders that produce the chosen codec', () => {
    expect(encoderFitsCodec('libx264', 27)).toBe(true);
    expect(encoderFitsCodec('hevc_vaapi', 27)).toBe(false);
    expect(encoderFitsCodec('libx265', 173)).toBe(true);
    expect(encoderFitsCodec('libvpx-vp9', 167)).toBe(true);
    expect(encoderFitsCodec('av1_nvenc', 226)).toBe(true);
    expect(encoderFitsCodec('libx264', 226)).toBe(false);
    expect(encoderFitsCodec('auto', 27)).toBe(true);
    expect(encoderFitsCodec('libx264', 0)).toBe(true);
  });
});

describe('estimatedRamUse (monitor.js update_estimated_ram_use)', () => {
  it('is (buffers + pre-event) frames, plus the packet queue when it has a limit', () => {
    const base = { width: 1920, height: 1080, colours: 4, image_buffer_count: 3, pre_event_count: 5 };
    expect(estimatedRamUse({ ...base, max_image_buffer_count: 0 })).toEqual({ min: '63.28MB', max: null });
    expect(estimatedRamUse({ ...base, max_image_buffer_count: 121 })).toEqual({ min: '63.28MB', max: '1GB' });
    expect(estimatedRamUse({ ...base, width: null })).toBeNull();
  });
});

describe('disabledSaveValues (a disabled box is not posted; actions/monitor.php fills it with 0)', () => {
  it('writes the back channel as 0 on a monitor that is not a camera, whether or not the row shows', () => {
    expect(disabledSaveValues(CLASSIC_TABS, { device_class: 'Speaker', go2rtc_enabled: 0, go2rtc_disable_back_channel: 1 }))
      .toEqual({ go2rtc_disable_back_channel: 0 });
    expect(disabledSaveValues(CLASSIC_TABS, { device_class: 'Speaker', go2rtc_disable_back_channel: 0 })).toEqual({});
    expect(disabledSaveValues(CLASSIC_TABS, { device_class: 'Camera', go2rtc_disable_back_channel: 1 })).toEqual({});
  });
});
