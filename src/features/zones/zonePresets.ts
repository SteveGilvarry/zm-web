import type { ZonePreset } from '@/api/zones';

/**
 * The presets ZoneMinder ships (`zm_create.sql`), which legacy will neither
 * overwrite nor delete. The API does not mark them, so the same rule legacy
 * uses stands in: these names, or one of the seven ids they are seeded with.
 */
const BUILTIN_NAMES = [
  'Default',
  'Fast, low sensitivity', 'Fast, medium sensitivity', 'Fast, high sensitivity',
  'Best, low sensitivity', 'Best, medium sensitivity', 'Best, high sensitivity',
];
const LAST_BUILTIN_ID = 7;

export function isBuiltinPresetName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return BUILTIN_NAMES.some((b) => b.toLowerCase() === n);
}

export function isBuiltinPreset(preset: Pick<ZonePreset, 'id' | 'name'>): boolean {
  return preset.id <= LAST_BUILTIN_ID || isBuiltinPresetName(preset.name);
}
