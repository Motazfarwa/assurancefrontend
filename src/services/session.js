import { API_BASE_URL } from './apiBase';
import { showToast, submissionMessage } from './toast';
export const ACCESS_KEY = 'assurance-access-token';
export const REFRESH_KEY = 'assurance-refresh-token';
export const TOKENS_CHANGED = 'auth:tokens';
export const SESSION_EXPIRED = 'auth:expired';
// Double authentication: each account verified once by the email code on this browser keeps its device token here, so
// its next connections ask the password only, never the code again (until the administrator resets its browsers).
export const DEVICES_KEY = 'assurance-device-tokens';
const key = (username) => String(username || '').trim().toLowerCase();

function devices() {
  try { return JSON.parse(window.localStorage.getItem(DEVICES_KEY)) || {}; } catch { return {}; }
}
export const getDeviceToken = (username) => devices()[key(username)] || null;
export function saveDeviceToken(username, token) {
  if (!token || !key(username)) return;
  window.localStorage.setItem(DEVICES_KEY, JSON.stringify({ ...devices(), [key(username)]: token }));
}

// Every account is signed out each day at 18:00 Tunisian time (UTC+1, no summer time), as the server does.
const TUNIS_OFFSET_MS = 60 * 60 * 1000;
const DAILY_LOGOUT_HOUR = 18;
const DAY_MS = 24 * 60 * 60 * 1000;
// The last 18:00 in Tunis at or before now, and the next one (ms).
export function lastDailyLogout(now = Date.now()) {
  const tunis = now + TUNIS_OFFSET_MS;
  let cutoff = Math.floor(tunis / DAY_MS) * DAY_MS + DAILY_LOGOUT_HOUR * 60 * 60 * 1000;
  if (cutoff > tunis) cutoff -= DAY_MS;
  return cutoff - TUNIS_OFFSET_MS;
}
export const nextDailyLogout = (now = Date.now()) => lastDailyLogout(now) + DAY_MS;
// A session opened before the last 18:00 has ended.
export function endedAtDailyLogout(token, now = Date.now()) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.iat === 'number' && payload.iat * 1000 < lastDailyLogout(now);
  } catch {
    return false;
  }
}

const stores = () => [window.localStorage, window.sessionStorage];

export function getAccessToken() {
  return window.localStorage.getItem(ACCESS_KEY) || window.sessionStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken() {
  return window.localStorage.getItem(REFRESH_KEY) || window.sessionStorage.getItem(REFRESH_KEY);
}

export function clearTokens() {
  stores().forEach((store) => { store.removeItem(ACCESS_KEY); store.removeItem(REFRESH_KEY); });
}

// remember = true keeps the session across browser restarts (localStorage), otherwise for the tab only.
export function saveTokens({ accessToken, refreshToken }, remember) {
  const useLocal = remember ?? Boolean(window.localStorage.getItem(ACCESS_KEY));
  clearTokens();
  const store = useLocal ? window.localStorage : window.sessionStorage;
  store.setItem(ACCESS_KEY, accessToken);
  if (refreshToken) store.setItem(REFRESH_KEY, refreshToken);
}

export function tokenExpiry(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

const originalFetch = window.fetch.bind(window);
let refreshing = null;

// Single-flight refresh: concurrent 401s share one request. Resolves to the new access token, or null.
export function refreshSession() {
  if (refreshing) return refreshing;
  const refreshToken = getRefreshToken();
  if (!refreshToken) return Promise.resolve(null);
  refreshing = (async () => {
    try {
      const response = await originalFetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (response.status === 401 || response.status === 403) {
        clearTokens();
        window.dispatchEvent(new Event(SESSION_EXPIRED));
        return null;
      }
      if (!response.ok) return null;
      const body = await response.json();
      saveTokens({ accessToken: body.access_token, refreshToken: body.refresh_token });
      window.dispatchEvent(new Event(TOKENS_CHANGED));
      return body.access_token;
    } catch {
      return null; // network error: keep the session, the next call will retry
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

let installed = false;

// Transparently refreshes the access token and replays an API request that came back 401.
// A request to the API made with a token renewed since (a window opened before the renewal) goes with the current one.
function withCurrentToken(input, init) {
  const url = typeof input === 'string' ? input : input?.url;
  if (!url || !url.startsWith(API_BASE_URL)) return [input, init];
  const headers = new Headers(init?.headers || (typeof input === 'string' ? undefined : input.headers));
  const sent = headers.get('Authorization');
  const stored = getAccessToken();
  if (!sent?.startsWith('Bearer ') || !stored || sent === `Bearer ${stored}`) return [input, init];
  headers.set('Authorization', `Bearer ${stored}`);
  return [typeof input === 'string' ? input : new Request(input, { headers }), { ...init, headers }];
}

async function authFetch(originalInput, originalInit) {
  const [input, init] = withCurrentToken(originalInput, originalInit);
  const response = await originalFetch(input, init);
  const url = typeof input === 'string' ? input : input.url;
  if (response.status !== 401 || !url.startsWith(API_BASE_URL) || /\/api\/auth\/(login|refresh)/.test(url)) return response;

  const headers = new Headers(init?.headers || (typeof input === 'string' ? undefined : input.headers));
  const sent = headers.get('Authorization');
  if (!sent?.startsWith('Bearer ')) return response;

  const stored = getAccessToken();
  const fresh = stored && `Bearer ${stored}` !== sent ? stored : await refreshSession();
  if (!fresh) return response;

  headers.set('Authorization', `Bearer ${fresh}`);
  return originalFetch(typeof input === 'string' ? input : new Request(input, { headers }), { ...init, headers });
}

// ... and shows the success toast after every submission (save, change, delete) the API accepted, in all modules.
export function installAuthFetch() {
  if (installed) return;
  installed = true;
  window.fetch = async (input, init) => {
    const response = await authFetch(input, init);
    const url = String(typeof input === 'string' ? input : input?.url || input);
    if (response.ok && url.startsWith(API_BASE_URL)) showToast(submissionMessage(url, init?.method || (typeof input === 'string' ? 'GET' : input?.method)));
    return response;
  };
}
