import axios from 'axios';

let csrfToken = '';
let refreshPromise = null;

export function setCsrfToken(token) {
  csrfToken = token || '';
}

export function getCsrfToken() {
  return csrfToken;
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || '/api',
  withCredentials: true, // Crucial for sending and receiving HTTP-only cookies
  timeout: 25000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach in-memory CSRF token on state-changing requests
api.interceptors.request.use((config) => {
  const method = (config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch', 'delete'].includes(method) && csrfToken) {
    config.headers['X-CSRF-Token'] = csrfToken;
  }
  return config;
});

const AUTH_SKIP_REFRESH_PATHS = ['/auth/refresh', '/auth/login', '/auth/register', '/auth/google', '/auth/me'];

// Response interceptor: capture CSRF token, handle transparent 401 refresh rotation, and format errors
api.interceptors.response.use(
  (response) => {
    const nextCsrf = response.data?.data?.csrfToken;
    if (nextCsrf) {
      setCsrfToken(nextCsrf);
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config || {};
    const status = error.response?.status;
    const reqUrl = originalRequest.url || '';
    const shouldSkipRefresh = AUTH_SKIP_REFRESH_PATHS.some((p) => reqUrl.includes(p));

    if (status === 401 && !originalRequest._retry && !shouldSkipRefresh) {
      originalRequest._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = api.post('/auth/refresh').finally(() => {
            refreshPromise = null;
          });
        }
        await refreshPromise;
        return api(originalRequest);
      } catch {
        setCsrfToken('');
      }
    }

    const message =
      error.response?.data?.message ||
      error.message ||
      'An unexpected network error occurred';
    return Promise.reject({ ...error, message, status });
  }
);

export default api;
