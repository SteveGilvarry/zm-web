import type { TFunction } from 'i18next';

/** The pages legacy offers as a home view (`user.php` `$homeview_options`), in its order. */
export const HOME_VIEWS = ['console', 'events', 'map', 'montage', 'montagereview', 'watch'] as const;

/** The `ZM_WEB_HOMEVIEW` choices. */
export function siteHomeViewOptions(t: TFunction): { value: string; label: string }[] {
  const label: Record<(typeof HOME_VIEWS)[number], string> = {
    console: t('Console'),
    events: t('Events'),
    map: t('Map'),
    montage: t('Montage'),
    montagereview: t('Montage Review'),
    watch: t('Watch'),
  };
  return HOME_VIEWS.map((v) => ({ value: v, label: label[v] }));
}

/**
 * A user's choices: '' is Default, the site's `ZM_WEB_HOMEVIEW`. A saved
 * view the list does not offer stays selectable, or saving the form would
 * reset it.
 */
export function userHomeViewOptions(t: TFunction, saved: string | null | undefined): { value: string; label: string }[] {
  const options = [{ value: '', label: t('Default') }, ...siteHomeViewOptions(t)];
  if (saved && !options.some((o) => o.value === saved)) options.push({ value: saved, label: saved });
  return options;
}
