/**
 * Signing in to Home Assistant.
 *
 * Two ways in, both ending in a `Session` the rest of the app treats the same:
 *
 * - **OAuth** (the normal one). Home Assistant's own login page opens in an
 *   in-app browser and hands back a code, which is exchanged for a short-lived
 *   access token plus a refresh token. HA follows IndieAuth: the `client_id` is
 *   a URL, and because our `redirect_uri` (`justpet://auth-callback`) is not on
 *   that URL's host, HA fetches the `client_id` page and looks for
 *   `<link rel="redirect_uri" href="justpet://auth-callback">` on it. That page
 *   is `web-auth/index.html` in this folder and has to be hosted somewhere HA
 *   can reach; its address is `extra.haClientId` in app.json.
 *   The custom scheme only exists in a real build (dev client or TestFlight),
 *   not in Expo Go.
 *
 * - **Long-lived access token**, created under the HA user's profile. No
 *   refresh, no hosted page, works in Expo Go. Meant for development.
 *
 * Whatever the user may do is decided by Home Assistant for the user they
 * signed in as; the app never holds more than that user's token.
 */
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import i18n from '../lib/i18n';

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(`auth.errors.${key}`, opts ?? {});

export const REDIRECT_URI = 'justpet://auth-callback';
const SESSION_KEY = 'justpet.session.v1';

/** Refresh this long before the token actually expires. */
const EXPIRY_MARGIN_MS = 60_000;

export interface Session {
  /** `https://ha.example.com` -- no trailing slash. */
  baseUrl: string;
  accessToken: string;
  kind: 'oauth' | 'token';
  refreshToken?: string;
  /** Epoch ms; absent for a long-lived token. */
  expiresAt?: number;
}

export class AuthError extends Error {
  /**
   * True when trying again later may succeed: HA was unreachable or answered
   * with a server error. Only HA refusing the refresh token itself (400/401)
   * ends a session -- a phone waking up without network must not.
   */
  constructor(message: string, readonly transient = false) {
    super(message);
  }
}

export function clientId(): string {
  const id = Constants.expoConfig?.extra?.haClientId;
  if (typeof id !== 'string' || !/^https?:\/\//.test(id)) {
    throw new AuthError(t('missingClientId'));
  }
  return id;
}

/** `ha.local:8123` -> `https://ha.local:8123`, trailing slashes dropped. */
export function normalizeBaseUrl(input: string): string {
  let url = input.trim();
  if (!url) throw new AuthError(t('enterUrl'));
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/+$/, '');
  try {
    // eslint-disable-next-line no-new
    new URL(url);
  } catch {
    throw new AuthError(t('invalidUrl', { url: input }));
  }
  return url;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  token_type: string;
}

async function tokenRequest(baseUrl: string, form: Record<string, string>): Promise<TokenResponse> {
  const body = Object.entries(form)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/auth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (e) {
    throw new AuthError(t('unreachable', { reason: String(e) }), true);
  }
  if (!res.ok) {
    // 400 `invalid_grant` is HA saying the refresh token is gone (revoked, or
    // unused for 90 days). Anything else -- a 5xx, a proxy's 502, Nabu Casa
    // waking up -- is HA not answering properly right now.
    throw new AuthError(t('rejected', { status: res.status }), res.status !== 400 && res.status !== 401);
  }
  try {
    return (await res.json()) as TokenResponse;
  } catch (e) {
    throw new AuthError(t('unreachable', { reason: String(e) }), true);
  }
}

function randomState(): string {
  let s = '';
  for (let i = 0; i < 4; i++) s += Math.random().toString(36).slice(2);
  return s;
}

/** Opens HA's login page; resolves with a session, or null if the user backed out. */
export async function loginWithOAuth(baseInput: string): Promise<Session | null> {
  const baseUrl = normalizeBaseUrl(baseInput);
  const cid = clientId();
  const state = randomState();
  const authUrl =
    `${baseUrl}/auth/authorize?response_type=code` +
    `&client_id=${encodeURIComponent(cid)}` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&state=${state}`;

  const result = await WebBrowser.openAuthSessionAsync(authUrl, REDIRECT_URI);
  if (result.type !== 'success') return null;

  const params = new URL(result.url).searchParams;
  if (params.get('state') !== state) throw new AuthError(t('stateMismatch'));
  const code = params.get('code');
  if (!code) throw new AuthError(params.get('error') ?? t('noCode'));

  const tok = await tokenRequest(baseUrl, {
    grant_type: 'authorization_code',
    code,
    client_id: cid,
  });
  const session: Session = {
    baseUrl,
    kind: 'oauth',
    accessToken: tok.access_token,
    refreshToken: tok.refresh_token,
    expiresAt: Date.now() + tok.expires_in * 1000,
  };
  await saveSession(session);
  return session;
}

/** Checks the token against `/api/` before keeping it. */
export async function loginWithToken(baseInput: string, token: string): Promise<Session> {
  const baseUrl = normalizeBaseUrl(baseInput);
  const accessToken = token.trim();
  if (!accessToken) throw new AuthError(t('enterToken'));
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/`, { headers: { Authorization: `Bearer ${accessToken}` } });
  } catch (e) {
    throw new AuthError(t('unreachable', { reason: String(e) }));
  }
  if (res.status === 401) throw new AuthError(t('tokenRejected'));
  if (!res.ok) throw new AuthError(t('unexpected', { status: res.status }));
  const session: Session = { baseUrl, accessToken, kind: 'token' };
  await saveSession(session);
  return session;
}

export function isExpired(session: Session): boolean {
  return session.expiresAt !== undefined && Date.now() > session.expiresAt - EXPIRY_MARGIN_MS;
}

/**
 * A session whose access token is good for at least another minute. `force`
 * refreshes even a token that looks valid -- HA just refused it, so the
 * phone's clock or the stored expiry is not to be trusted.
 */
export async function ensureFresh(session: Session, force = false): Promise<Session> {
  if (!force && !isExpired(session)) return session;
  if (!session.refreshToken) {
    if (force && session.expiresAt === undefined) return session; // long-lived: nothing to refresh
    throw new AuthError(t('expired'));
  }
  const tok = await tokenRequest(session.baseUrl, {
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: clientId(),
  });
  const next: Session = {
    ...session,
    accessToken: tok.access_token,
    expiresAt: Date.now() + tok.expires_in * 1000,
  };
  await saveSession(next);
  return next;
}

export async function loadSession(): Promise<Session | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

async function saveSession(session: Session): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session));
}

/** Forgets the session and, for OAuth, revokes the refresh token at HA. */
export async function logout(session: Session | null): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
  if (session?.kind === 'oauth' && session.refreshToken) {
    await fetch(`${session.baseUrl}/auth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `token=${encodeURIComponent(session.refreshToken)}`,
    }).catch(() => undefined);
  }
}
