/**
 * The project's site, documentation and forums: legacy's navbar brand
 * dropdown when `ZM_HOME_ABOUT` is on (`getNavBrandHTML`, functions.php:1105).
 * Labels are legacy's literal captions; a shell translates them if it wants.
 */
export const HELP_LINKS = [
  { href: 'https://zoneminder.com/', label: 'ZoneMinder' },
  { href: 'https://zoneminder.readthedocs.io/en/stable/', label: 'Documentation' },
  { href: 'https://forums.zoneminder.com/', label: 'Support' },
] as const;

/** `ZM_HOME_ABOUT` from the config table: the help links show only when it is 1. */
export function homeAboutOn(configs: Record<string, string> | undefined): boolean {
  return configs?.ZM_HOME_ABOUT === '1';
}
