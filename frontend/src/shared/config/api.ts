const DEFAULT_API_BASE_URL = 'https://45.8.230.12.nip.io/miniappkanban/api/v1';

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || DEFAULT_API_BASE_URL;

export const BASE_URL = API_BASE_URL.replace('/api/v1', '');
