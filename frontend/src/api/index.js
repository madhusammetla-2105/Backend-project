export const API_BASE = import.meta.env.VITE_API_URL || '';

function authHeaders(extra = {}, isFormData = false) {
  const token = localStorage.getItem('token');
  return {
    ...(!isFormData && { 'Content-Type': 'application/json' }),
    ...(token && { Authorization: `Bearer ${token}` }),
    ...extra,
  };
}

function handleUnauthorized(endpoint, status) {
  if (status === 401 && !endpoint.startsWith('/api/auth/')) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.dispatchEvent(new Event('auth:unauthorized'));
  }
}

export async function apiRequest(endpoint, options = {}) {
  const isFormData = options.body instanceof FormData;
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: authHeaders(options.headers, isFormData),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    handleUnauthorized(endpoint, res.status);
    const err = new Error(data.message || 'Request failed');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function apiDownload(endpoint, filename) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: authHeaders({}, true),
  });
  if (!res.ok) {
    handleUnauthorized(endpoint, res.status);
    throw new Error('Download failed');
  }

  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.URL.revokeObjectURL(url);
}
