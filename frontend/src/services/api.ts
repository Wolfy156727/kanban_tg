import { API_BASE_URL } from '../shared/config/api';

interface RequestOptions extends RequestInit {
  token?: string | null;
}

export async function apiFetch<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { token, headers: customHeaders, ...rest } = options;

  const headers = new Headers(customHeaders);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...rest,
    headers,
  });

  if (!response.ok) {
    const errorData: any = await response.json().catch(() => ({}));
    // Preserve the server's error code (e.g. access_not_granted) and status so
    // callers can react specifically, not just show a generic message.
    const err: any = new Error(errorData.error || errorData.message || `Request failed with status ${response.status}`);
    err.status = response.status;
    err.code = errorData.error;
    throw err;
  }

  return response.json();
}
