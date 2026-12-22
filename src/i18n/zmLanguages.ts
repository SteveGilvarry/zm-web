/**
 * ZoneMinder's own language list (`web/lang/<file>.php`), as legacy
 * `getLanguages()` offers it for `ZM_LANG_DEFAULT` and a user's Language:
 * in file name order, each named in its own language with its region.
 */
const ZM_LANGUAGE_FILES = [
  'ba_ba', 'big5_big5', 'cs_cz', 'de_de', 'dk_dk', 'en_gb', 'en_us', 'es_ar', 'es_es', 'es_la', 'et_ee', 'fr_fr',
  'he_il', 'hu_hu', 'it_it', 'ja_jp', 'nl_nl', 'no_nb', 'pl_pl', 'pt_br', 'ro_ro', 'ru_ru', 'se_se', 'tr_tr',
  'zh_cn', 'zh_tw',
];

/** File names that are not a locale (legacy `langLocale()`). */
const FILE_LOCALE: Record<string, string> = {
  ba_ba: 'bs-BA',
  big5_big5: 'zh-TW',
  dk_dk: 'da-DK',
  es_la: 'es-419',
  no_nb: 'nb-NO',
  se_se: 'sv-SE',
};

function localeOf(file: string): string {
  const [language, region] = file.split('_');
  return FILE_LOCALE[file] ?? `${language}-${region.toUpperCase()}`;
}

/** `Bosanski (Bosna i Hercegovina)`: PHP's `mb_ucfirst(Locale::getDisplayName($l, $l))`. */
function nameOf(file: string): string {
  const locale = localeOf(file);
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language', languageDisplay: 'standard' }).of(locale);
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : file;
  } catch {
    return file;
  }
}

let cache: { value: string; label: string }[] | null = null;

/** A fresh array each call, so a caller may add to it. */
export function zmLanguageOptions(): { value: string; label: string }[] {
  cache ??= ZM_LANGUAGE_FILES.map((file) => ({
    value: file,
    // Two files share the zh_TW locale; the code tells them apart.
    label: file === 'big5_big5' ? `${nameOf(file)} (${file})` : nameOf(file),
  }));
  return [...cache];
}
