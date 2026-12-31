/**
 * @file utils/apiClient.ts
 * @description Axios HTTP client with authentication interceptors
 * @domain Design Domain - API Communication
 *
 * ARCHITECTURE:
 * - Singleton axios instance with default config
 * - Request interceptor: Attach Authorization Bearer token
 * - Response interceptor: Handle 401 Unauthorized (token refresh/logout)
 * - Error handling: Structured error responses
 *
 * NON-RÉGRESSION:
 * - Guest mode (no token) = requests without Authorization header
 * - Authenticated mode = automatic header injection
 * - No blocking on network errors (UI handles gracefully)
 */

import axios, { AxiosInstance, AxiosError, AxiosHeaders, AxiosRequestConfig, InternalAxiosRequestConfig, AxiosResponse } from 'axios';
import { API_BASE_URL } from '../config/api.config';
import { useDesignStore } from '../stores/useDesignStore';
import { ensureFreshAccessToken, readStoredAuthDataForSession, refreshStoredSessionAccessToken } from './authSessionService';
import { noteBackendNetworkError, noteBackendResponse } from './backendReachability';

const REFRESH_ENDPOINT = '/api/auth/refresh';

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

/**
 * Create axios instance with base URL
 */
const axiosInstance: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000, // 10 seconds
  // Lot L2 : les cookies HttpOnly (access_token/refresh_token) sont joints aux
  // requêtes — le backend les accepte en fallback du header Bearer.
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

/**
 * Request Interceptor: Attach Authorization Bearer token if available
 */
axiosInstance.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    // QA 2026-12-07 (wave 5) : refresh PROACTIF avant la requête si le JWT expire bientôt —
    // évite les 401 en console en session longue (le navigateur logue tout non-2xx).
    const authData = readStoredAuthDataForSession();
    if (authData?.accessToken && !config.headers.Authorization) {
      const freshToken = await ensureFreshAccessToken();
      config.headers.Authorization = `Bearer ${freshToken ?? authData.accessToken}`;
    }

    const currentRobotId = useDesignStore.getState().currentRobotId;
    if (currentRobotId && !config.headers['X-Robot-Id']) {
      config.headers['X-Robot-Id'] = currentRobotId;
    }

    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  },
);

/**
 * Response Interceptor: Handle 401 Unauthorized
 */
axiosInstance.interceptors.response.use(
  (response: AxiosResponse) => {
    // Toute réponse HTTP (même 4xx/5xx) = le backend répond.
    noteBackendResponse();
    // Success - return as-is
    return response;
  },
  async (error: AxiosError) => {
    // QA 2026-12-07 : pas de réponse HTTP = backend injoignable (down/restart) -> état reachability.
    // On ne loggue PAS ici : le navigateur logue déjà la requête échouée, et les hooks ne doivent
    // plus émettre de requêtes tant que `isBackendDown()` (voir utils/backendReachability.ts).
    if (error.response) {
      noteBackendResponse();
    } else {
      noteBackendNetworkError();
    }

    // Handle 401 Unauthorized — LOG ONLY, pas de destruction de session.
    // Le CdP a choisi la politique "Log, pas logout" pour éviter les wipe agressifs.
    if (error.response?.status === 401) {
      const originalRequest = error.config as RetryableRequestConfig | undefined;
      const storedAuthData = readStoredAuthDataForSession();

      // Lot L2 : après un rechargement, le refreshToken n'est plus en mémoire (cookie HttpOnly) —
      // la condition porte sur accessToken (session restaurée) ; le backend lit le refresh token
      // dans le cookie quand le body est vide (requestAccessTokenRefresh(undefined) + withCredentials).
      if (originalRequest && !originalRequest._retry && originalRequest.url !== REFRESH_ENDPOINT && storedAuthData?.accessToken) {
        originalRequest._retry = true;

        try {
          const newAccessToken = await refreshStoredSessionAccessToken();
          originalRequest.headers =
            originalRequest.headers instanceof AxiosHeaders ? originalRequest.headers : new AxiosHeaders(originalRequest.headers);
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
          return axiosInstance(originalRequest);
        } catch {
          console.warn('[apiClient] Refresh token flow failed.', {
            url: originalRequest.url,
            method: originalRequest.method,
          });
        }
      }

      console.warn('[apiClient] 401 Unauthorized — le token est peut-être expiré.', {
        url: error.config?.url,
        method: error.config?.method,
      });
    }

    // Handle 403 Forbidden
    if (error.response?.status === 403) {
      console.warn('[apiClient] 403 Forbidden - insufficient permissions');
    }

    // Return error for caller to handle
    return Promise.reject(error);
  },
);

/**
 * API Client methods for common operations
 */
export const apiClient = {
  /**
   * GET request
   */
  get: <T = unknown>(url: string, config?: AxiosRequestConfig) => axiosInstance.get<T>(url, config),

  /**
   * POST request
   */
  post: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) => axiosInstance.post<T>(url, data, config),

  /**
   * PUT request
   */
  put: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) => axiosInstance.put<T>(url, data, config),

  /**
   * PATCH request
   */
  patch: <T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig) => axiosInstance.patch<T>(url, data, config),

  /**
   * DELETE request
   */
  delete: <T = unknown>(url: string, config?: AxiosRequestConfig) => axiosInstance.delete<T>(url, config),

  /**
   * Get raw axios instance for advanced usage
   */
  getInstance: () => axiosInstance,
};

export default apiClient;
