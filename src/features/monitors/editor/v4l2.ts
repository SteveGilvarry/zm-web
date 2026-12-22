/**
 * The V4L2 lists `monitor.php` offers a Local source (Device Format and
 * Capture Palette), for both skins' catalogues.
 */
import type { Translate } from './fields';

/** `fourcc('G','R','E','Y')`: the palette ids `monitor.php` builds. */
const fourcc = (code: string) =>
  code.charCodeAt(0) | (code.charCodeAt(1) << 8) | (code.charCodeAt(2) << 16) | (code.charCodeAt(3) << 24);

const FORMATS: ReadonlyArray<[number, string]> = [
  [0x000000ff, 'PAL'], [0x0000b000, 'NTSC'], [0x00000001, 'PAL B'], [0x00000002, 'PAL B1'], [0x00000004, 'PAL G'],
  [0x00000008, 'PAL H'], [0x00000010, 'PAL I'], [0x00000020, 'PAL D'], [0x00000040, 'PAL D1'], [0x00000080, 'PAL K'],
  [0x00000100, 'PAL M'], [0x00000200, 'PAL N'], [0x00000400, 'PAL Nc'], [0x00000800, 'PAL 60'], [0x00001000, 'NTSC M'],
  [0x00002000, 'NTSC M JP'], [0x00004000, 'NTSC 443'], [0x00008000, 'NTSC M KR'], [0x00010000, 'SECAM B'],
  [0x00020000, 'SECAM D'], [0x00040000, 'SECAM G'], [0x00080000, 'SECAM H'], [0x00100000, 'SECAM K'],
  [0x00200000, 'SECAM K1'], [0x00400000, 'SECAM L'], [0x00800000, 'SECAM LC'], [0x01000000, 'ATSC 8 VSB'],
  [0x02000000, 'ATSC 16 VSB'],
];

type Options = Array<{ value: number; label: string }>;
const toOptions = (list: ReadonlyArray<[number, string]>): Options => list.map(([value, label]) => ({ value, label }));

export const V4L2_CHANNEL_OPTIONS: Options = Array.from({ length: 32 }, (_, i) => ({ value: i, label: String(i) }));
export const V4L2_FORMAT_OPTIONS: Options = toOptions(FORMATS);

export const v4l2PaletteOptions = (t: Translate): Options => toOptions([
  [0, t('Auto')], [fourcc('GREY'), t('Grey')], [fourcc('BGR4'), 'BGR32'], [fourcc('RGB4'), 'RGB32'],
  [fourcc('BGR3'), 'BGR24'], [fourcc('RGB3'), 'RGB24'], [fourcc('YUYV'), '*YUYV'], [fourcc('JPEG'), '*JPEG'],
  [fourcc('MJPG'), '*MJPEG'], [fourcc('RGB1'), 'RGB332'], [fourcc('R444'), '*RGB444'], [fourcc('RGBO'), '*RGB555'],
  [fourcc('RGBP'), '*RGB565'], [fourcc('UYVY'), '*UYVY'], [fourcc('422P'), '*YUV422P'], [fourcc('411P'), '*YUV411P'],
  [fourcc('Y444'), '*YUV444'], [fourcc('NV12'), 'NV12'], [fourcc('YUV9'), '*YUV410'], [fourcc('YU12'), '*YUV420'],
]);
