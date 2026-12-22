import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';

import { fieldClasses } from '@/components/common/styles';
import { useZmConfig } from '@/features/config/useZmConfig';
import { renderQrSvg, zmNgPortalUrl, zmNgProfileName, zmNgQrPayload } from './zmNgProfile';

/**
 * Legacy `user.php`'s "zmNg Mobile App QR Code" fieldset: a QR the zmNinjaNg
 * app scans to add this server as a profile, with the user's name filled in.
 * The caller decides who sees it.
 *
 * As in legacy, a password typed here goes into the code. It lives in this
 * component's state and the drawn code only: it is not stored, logged or
 * sent, and it is gone when the editor closes. The field has no `name`, so
 * the form around it never submits it.
 */
export function MobileAppQr({ username }: { username: string }) {
  const { t } = useTranslation();
  const webTitle = useZmConfig('ZM_WEB_TITLE', '');
  const homeUrl = useZmConfig('ZM_HOME_URL', '');
  const [svg, setSvg] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [revealed, setRevealed] = useState(false);
  const passwordId = useId();

  const payload = zmNgQrPayload({
    name: zmNgProfileName(webTitle, homeUrl),
    portalUrl: zmNgPortalUrl(window.location.origin),
    username,
    password,
  });

  useEffect(() => {
    let cancelled = false;
    renderQrSvg(payload).then(
      (out) => { if (!cancelled) setSvg(out); },
      () => { if (!cancelled) setSvg(null); },
    );
    return () => { cancelled = true; };
  }, [payload]);

  const scanHint = t('Scan this QR code with the zmNg app to add this profile');

  return (
    <fieldset className="rounded border border-border-subtle p-3" data-testid="zmng-qr">
      <legend className="px-1 text-xs font-medium text-fg-muted">{t('zmNg Mobile App QR Code')}</legend>
      <div className="flex flex-col items-center gap-3 text-center">
        {/* A QR needs dark modules on a light ground whatever the scheme. */}
        <div className="inline-block rounded bg-white p-3 shadow-sm">
          {svg ? (
            <img
              src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
              alt={scanHint}
              width={200}
              height={200}
              className="block"
            />
          ) : (
            <div className="h-[200px] w-[200px]" aria-hidden="true" />
          )}
        </div>
        <p className="text-xs text-fg-dim">{scanHint}</p>
        <div className="flex items-center gap-2">
          <label htmlFor={passwordId} className="text-sm text-fg-muted">{t('Password')}</label>
          <input
            id={passwordId}
            type={revealed ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('Optional')}
            autoComplete="off"
            className={fieldClasses('sm')}
          />
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? t('Hide password') : t('Show password')}
            className="p-1 text-fg-dim hover:text-fg"
          >
            {revealed ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
          </button>
        </div>
        <p className="text-xs text-fg-dim">{t('Enter password to include it in the QR code')}</p>
      </div>
    </fieldset>
  );
}
