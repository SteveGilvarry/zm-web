import type { LoginRequest, TokenResponse } from '@/types';
import { useAuthStore } from '@/stores/auth';
import i18next from '@/i18n';

import { API_BASE, discardBody } from '@/api/base';

/** A refused sign-in, with the HTTP status so a page can tell a wrong password (401) from a lockout or outage. */
export class LoginError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'LoginError';
    this.status = status;
  }
}

export async function login(credentials: LoginRequest): Promise<TokenResponse> {
  const response = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(credentials),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: '' }));
    throw new LoginError(error.message || i18next.t('Login failed'), response.status);
  }

  return response.json();
}

/**
 * Server-side logout. The OpenAPI route is `GET /auth/logout` (POST → 405).
 * Takes the token from the store; callers still clear local auth themselves.
 */
export async function logout(token?: string): Promise<void> {
  const bearer = token ?? useAuthStore.getState().accessToken;
  if (!bearer) return;
  const response = await fetch(`${API_BASE}/auth/logout`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${bearer}` },
  });
  await discardBody(response);
}

export async function refreshToken(refreshToken: string): Promise<TokenResponse> {
  // Backend's RefreshTokenRequest schema wants {token: ...} — the
  // previous {refresh_token: ...} shape returned 422 silently.
  const response = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token: refreshToken }),
  });

  if (!response.ok) {
    await discardBody(response);
    throw new Error(i18next.t('Token refresh failed'));
  }

  return response.json();
}
