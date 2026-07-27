// Domain-agnostic API base: derive it from the current origin so the same
// build works on any host (old nip.io, new kanban.wolfy.ru, future moves)
// without a rebuild. The app is served under /miniappkanban/, so the API sits
// at <origin>/miniappkanban/api/v1. An explicit VITE_API_BASE_URL still wins.
function deriveApiBase(): string {
  const explicit = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (explicit) return explicit;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/miniappkanban/api/v1`;
  }
  return 'https://kanban.wolfy.ru/miniappkanban/api/v1'; // SSR/build-time fallback
}

export const API_BASE_URL = deriveApiBase();

export const BASE_URL = API_BASE_URL.replace('/api/v1', '');
