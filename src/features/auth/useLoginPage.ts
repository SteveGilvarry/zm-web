import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { login, LoginError } from '@/api/auth';
import { useAuthStore } from '@/stores/auth';
import { safeRedirectTarget } from './redirect';
import { homeViewRoute } from './homeView';
import { useMe } from './useMe';
import { useZmConfigTable } from '@/features/config/useZmConfig';

/** How long a fresh sign-in waits to learn its home page before settling for the console. */
const HOME_VIEW_WAIT_MS = 3000;

/** Why the user landed here, from `?reason=`; only `expired` has a message today. */
export type LoginReason = 'expired' | null;

export function parseLoginReason(raw: unknown): LoginReason {
  return raw === 'expired' ? 'expired' : null;
}

/**
 * Login form state. Once the auth store is populated, goes to
 * `?redirect=<path>` when that is a same-app path, else to the operator's own
 * Home View, else to whatever `ZM_WEB_HOMEVIEW` names, else the console.
 * `?reason=expired` shows the session-expired notice (the auth store
 * clears tokens when refresh fails; whoever bounces to /login sets it).
 */
export function useLoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { redirect } = useSearch({ from: '/login' });
  const loose = useSearch({ strict: false }) as { reason?: unknown };
  const reason = parseLoginReason(loose.reason);
  const { setTokens, isAuthenticated } = useAuthStore();
  // Where this operator, or this installation, wants to land. Neither can be
  // read before the sign-in, so the way on waits for both; an error counts as
  // an answer. A `?redirect=` always wins: it is the page they asked for.
  const target = safeRedirectTarget(redirect);
  const me = useMe();
  const configs = useZmConfigTable();
  const [waited, setWaited] = useState(false);
  const landing = target
    ?? ((!me.isPending && !configs.isPending) || waited
      ? homeViewRoute(me.data?.home_view, configs.data?.ZM_WEB_HOMEVIEW)
      : null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server refused the username or password (401), as opposed to a
  // lockout, an outage or a network error.
  const [badCredentials, setBadCredentials] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = setTimeout(() => setWaited(true), HOME_VIEW_WAIT_MS);
    return () => clearTimeout(timer);
  }, [isAuthenticated]);

  // Just signed in, or already was (back button, second tab): skip the form.
  useEffect(() => {
    if (isAuthenticated && landing) void navigate({ href: landing, replace: true });
  }, [isAuthenticated, landing, navigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBadCredentials(false);
    setIsLoading(true);

    try {
      const response = await login({ username, password });
      setTokens(response.access_token, response.refresh_token);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Login failed'));
      setBadCredentials(err instanceof LoginError && err.status === 401);
    } finally {
      setIsLoading(false);
    }
  };

  const notice = reason === 'expired' ? t('Your session has expired. Please sign in again.') : null;

  return {
    reason,
    notice,
    username,
    setUsername,
    password,
    setPassword,
    showPassword,
    toggleShowPassword: () => setShowPassword((v) => !v),
    isLoading: isLoading || isAuthenticated,
    error,
    badCredentials,
    handleSubmit,
  };
}
