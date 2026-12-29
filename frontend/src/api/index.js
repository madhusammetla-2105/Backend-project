export const API_BASE = import.meta.env.VITE_API_URL || '';
const TOKEN_KEY = 'batchtracker.session';

export const getSessionToken = () => sessionStorage.getItem(TOKEN_KEY) || '';

export function setSessionToken(token) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
  // Prior releases persisted unverified role data and long-lived tokens.
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}

function requestHeaders(extra, isFormData, token, hasBody) {
  const headers = new Headers(extra);
  if (hasBody && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return headers;
}

function handleAccessFailure(status, token, endpoint) {
  // A response from a previously signed-in account must not invalidate a new one.
  if (!token || token !== getSessionToken()) return;
  if (status === 401) {
    setSessionToken('');
    window.dispatchEvent(new Event('auth:unauthorized'));
  } else if (status === 403 && endpoint !== '/api/auth/me') {
    window.dispatchEvent(new Event('auth:revalidate'));
  }
}

async function responseError(res, token, endpoint) {
  const data = await res.json().catch(() => ({}));
  handleAccessFailure(res.status, token, endpoint);
  const err = new Error(data.message || 'Request failed');
  err.status = res.status;
  err.data = data;
  return err;
}

export async function apiRequest(endpoint, { authenticated = true, ...options } = {}) {
  const token = authenticated ? getSessionToken() : '';
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    cache: 'no-store',
    headers: requestHeaders(options.headers, options.body instanceof FormData, token, Boolean(options.body)),
  });
  if (!res.ok) throw await responseError(res, token, endpoint);
  return res.status === 204 ? {} : res.json();
}

export async function apiDownload(endpoint, filename) {
  const token = getSessionToken();
  const res = await fetch(`${API_BASE}${endpoint}`, {
    cache: 'no-store',
    headers: requestHeaders({}, true, token, false),
  });
  if (!res.ok) throw await responseError(res, token, endpoint);

  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}
