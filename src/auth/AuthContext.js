import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { currentUserRequest, loginRequest, verifyLoginCode } from '../services/authApi';
import {
  SESSION_EXPIRED, TOKENS_CHANGED, clearTokens as clearStoredToken, getAccessToken as getStoredToken, getDeviceToken,
  installAuthFetch, keepSignedIn, refreshSession, saveDeviceToken, saveTokens, staysSignedIn, tokenExpiry,
} from '../services/session';

installAuthFetch();

const AuthContext = createContext(null);
const REFRESH_MARGIN_MS = 60 * 1000;

// Predefined administrator, checked in the browser without the database.
const LOCAL_ADMIN = { username: 'admin', password: '123' };
const LOCAL_ADMIN_KEY = 'assurance-local-admin';
const LOCAL_ADMIN_USER = { name: 'Admin', username: 'Admin', lieu: null, role: 'admin', isAdmin: true };

function hasLocalAdminSession() {
  return Boolean(window.localStorage.getItem(LOCAL_ADMIN_KEY) || window.sessionStorage.getItem(LOCAL_ADMIN_KEY));
}

function normalizeUser(user) {
  if (!user || !user.username) throw new Error('Le serveur a renvoye un profil utilisateur invalide.');
  const role = typeof user.role === 'string' ? user.role.toLowerCase() : null;
  return {
    name: user.username,
    username: user.username,
    lieu: user.lieu ?? null,
    role: role === 'admin' || role === 'member' ? role : null,
    isAdmin: String(user.username).trim().toLowerCase() === 'admin',
  };
}

export function AuthProvider({ children }) {
  // accessToken: the session's token as the modules see it. It stays the same when the session is renewed (every
  // 14 minutes): every request to the API is sent with the current token anyway (session.js), and a token that changed
  // would make every open window and état load again (and the server log it again, e.g. a new « Impression »).
  // liveToken: the current token, to schedule the next renewal.
  const [accessToken, setAccessToken] = useState(getStoredToken);
  const [liveToken, setLiveToken] = useState(getStoredToken);
  const [user, setUser] = useState(hasLocalAdminSession() ? LOCAL_ADMIN_USER : null);
  const [isLoading, setIsLoading] = useState((Boolean(getStoredToken()) || staysSignedIn()) && !hasLocalAdminSession());

  useEffect(() => {
    let active = true;
    if (hasLocalAdminSession() || (!getStoredToken() && !staysSignedIn())) {
      setIsLoading(false);
      return () => { active = false; };
    }

    // no session in this tab but a trusted browser that stays signed in: a new session from its device token
    (getStoredToken() ? Promise.resolve(getStoredToken()) : refreshSession())
      .then((token) => {
        if (!token) throw new Error('no session');
        if (active) { setAccessToken(token); setLiveToken(token); }
        return currentUserRequest(token);
      })
      .then((response) => {
        if (active) setUser(normalizeUser(response));
      })
      .catch(() => {
        clearStoredToken();
        if (active) {
          setAccessToken(null);
          setLiveToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => { active = false; };
  }, []);

  // Keep the in-memory token in sync when the session is refreshed, and drop the user if the refresh token is rejected.
  useEffect(() => {
    const sync = () => {
      const token = getStoredToken();
      setLiveToken(token);
      // a renewal keeps the session token; signing in (none before) or out (none now) changes it
      setAccessToken((current) => (current && token ? current : token));
    };
    const expire = () => { setAccessToken(null); setLiveToken(null); setUser(null); };
    window.addEventListener(TOKENS_CHANGED, sync);
    window.addEventListener(SESSION_EXPIRED, expire);
    return () => {
      window.removeEventListener(TOKENS_CHANGED, sync);
      window.removeEventListener(SESSION_EXPIRED, expire);
    };
  }, []);

  // Refresh shortly before the access token expires so the user never gets signed out while working.
  useEffect(() => {
    if (!liveToken) return undefined;
    const expiry = tokenExpiry(liveToken);
    if (!expiry) return undefined;
    const timer = window.setTimeout(refreshSession, Math.max(expiry - Date.now() - REFRESH_MARGIN_MS, 5000));
    return () => window.clearTimeout(timer);
  }, [liveToken]);

  // A session given by the server (password on a trusted browser, or the email code): this browser stays signed in.
  function openSession(response, admin) {
    if (!response.access_token || (!admin && !response.user)) throw new Error('Reponse de connexion incomplete.');
    saveDeviceToken(response.device_token);
    keepSignedIn(Boolean(response.device_token));
    saveTokens({ accessToken: response.access_token, refreshToken: response.refresh_token }, true);
    const signedInUser = admin ? LOCAL_ADMIN_USER : normalizeUser(response.user);
    if (admin) window.localStorage.setItem(LOCAL_ADMIN_KEY, '1');
    setAccessToken(response.access_token);
    setLiveToken(response.access_token);
    setUser(signedInUser);
    return signedInUser;
  }

  // The user, or { otp: { challenge, email, admin } } when this browser must first give the code sent by email (verifyCode).
  async function login({ username, password }) {
    window.localStorage.removeItem(LOCAL_ADMIN_KEY);
    window.sessionStorage.removeItem(LOCAL_ADMIN_KEY);
    const admin = username.trim().toLowerCase() === LOCAL_ADMIN.username && password === LOCAL_ADMIN.password;
    let response;
    try {
      response = await loginRequest(username.trim(), password, getDeviceToken());
    } catch (error) {
      if (!admin || !/joindre l'API/.test(error.message)) throw error;
      // Predefined admin while the server cannot be reached: signs in without the database, as before.
      clearStoredToken();
      window.sessionStorage.setItem(LOCAL_ADMIN_KEY, '1');
      setAccessToken(null);
      setLiveToken(null);
      setUser(LOCAL_ADMIN_USER);
      return LOCAL_ADMIN_USER;
    }
    if (response.otp_required) return { otp: { challenge: response.challenge, email: response.email, admin } };
    return openSession(response, admin);
  }

  async function verifyCode({ challenge, code, admin }) {
    return openSession(await verifyLoginCode(challenge, code.trim()), admin);
  }

  // Ends the session; the browser stays trusted (the next connection asks the password, not the code).
  function logout() {
    keepSignedIn(false);
    clearStoredToken();
    window.localStorage.removeItem(LOCAL_ADMIN_KEY);
    window.sessionStorage.removeItem(LOCAL_ADMIN_KEY);
    setAccessToken(null);
    setLiveToken(null);
    setUser(null);
  }

  // login, verifyCode and logout only use the setters: the same functions whatever the render
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(() => ({ accessToken, user, isLoading, login, verifyCode, logout }), [accessToken, user, isLoading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
