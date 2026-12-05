import type { TFunction } from 'i18next';

/**
 * Title for a control drawn disabled because the user can view but not edit.
 * Follows legacy's wording (`views/js/watch.js:985`): the control's own title,
 * then ": disabled because cannot edit Monitors". `feature` is the legacy
 * permission name (Monitors, Events, System, Control), already translated.
 */
export function cannotEditReason(t: TFunction, label: string, feature: string): string {
  return t('{{label}}: disabled because cannot edit {{feature}}', { label, feature });
}
