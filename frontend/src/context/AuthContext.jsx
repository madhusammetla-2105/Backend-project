import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest, getSessionToken, setSessionToken } from '../api/index';

const AuthContext = createContext(null);
const signedOut = { token: '', user: null, checking: false };

function tokenExpiry(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

export function AuthProvider({ children }) {
  const [state, setState] = useState(() => {
    const token = getSessionToken();
    return token ? { token, user: null, checking: true } : signedOut;
  });
  const generation = useRef(0);
  const verifying = useRef(null);
  const signingOut = useRef(false);

  const clearSession = useCallback(() => {
    generation.current += 1;
    setSessionToken('');
    setState(signedOut);
  }, []);

  const logout = useCallback(async () => {
    const token = getSessionToken();
    if (!token) { clearSession(); return; }
    if (signingOut.current) return;
    signingOut.current = true;
    generation.current += 1;
    setState((current) => ({ ...current, checking: true }));
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 5000);
    try {
      // Revoke the current bearer on the server before dropping it locally.
      await apiRequest('/api/auth/logout', { method: 'POST', signal: abort.signal });
    } catch {
      // A network failure or already-revoked token must never prevent local sign-out.
    } finally {
      clearTimeout(timeout);
      signingOut.current = false;
      if (getSessionToken() === token) clearSession();
    }
  }, [clearSession]);

  const verifySession = useCallback(async () => {
    const token = getSessionToken();
    if (!token || signingOut.current) return;
    if (tokenExpiry(token) <= Date.now()) {
      clearSession();
      return;
    }
    if (verifying.current === token) return;
    const version = generation.current;
    verifying.current = token;
    try {
      const data = await apiRequest('/api/auth/me');
      if (!data?.user?.id || !data.user.pharmacyId) throw new Error('Invalid session');
      if (generation.current === version && getSessionToken() === token) {
        setState({ token, user: data.user, checking: false });
      }
    } catch {
      // Fail closed if a session cannot be confirmed with the server.
      if (generation.current === version && getSessionToken() === token) clearSession();
    } finally {
      if (verifying.current === token) verifying.current = null;
    }
  }, [clearSession]);

  useEffect(() => {
    setSessionToken(getSessionToken()); // Remove legacy localStorage credentials.
    window.addEventListener('auth:unauthorized', clearSession);
    window.addEventListener('auth:revalidate', verifySession);
    window.addEventListener('focus', verifySession);
    const timer = setInterval(() => {
      if (getSessionToken()) verifySession();
    }, 60_000);
    verifySession();
    return () => {
      clearInterval(timer);
      window.removeEventListener('auth:unauthorized', clearSession);
      window.removeEventListener('auth:revalidate', verifySession);
      window.removeEventListener('focus', verifySession);
    };
  }, [clearSession, verifySession]);

  useEffect(() => {
    if (!state.token) return;
    const untilExpiry = tokenExpiry(state.token) - Date.now();
    if (untilExpiry <= 0) {
      clearSession();
      return;
    }
    const timer = setTimeout(clearSession, untilExpiry);
    return () => clearTimeout(timer);
  }, [state.token, clearSession]);

  async function authenticate(endpoint, payload) {
    const version = ++generation.current;
    setSessionToken('');
    setState(signedOut);
    const data = await apiRequest(endpoint, {
      method: 'POST',
      body: JSON.stringify(payload),
      authenticated: false,
    });
    if (generation.current !== version) throw new Error('Sign-in was cancelled');
    // An existing-pharmacy registration creates an approval request, not a session.
    if (endpoint === '/api/auth/register' && data?.pending === true) return data;
    if (!data?.token || !data.user?.id || !data.user.pharmacyId || tokenExpiry(data.token) <= Date.now()) {
      throw new Error('Invalid sign-in response');
    }
    setSessionToken(data.token);
    setState({ token: data.token, user: data.user, checking: false });
    return data;
  }

  const login = (email, password) => authenticate('/api/auth/login', { email, password });
  const register = (userData) => authenticate('/api/auth/register', userData);

  return (
    <AuthContext.Provider value={{ ...state, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
