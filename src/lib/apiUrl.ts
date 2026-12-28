function normalizeApiBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export function shouldUseSameOriginApi(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  // In AI Studio preview/shared containers and local dev, always hit the local Express server
  return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.run.app');
}

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!API_BASE_URL || shouldUseSameOriginApi()) {
    return normalizedPath;
  }
  if (typeof window !== 'undefined' && API_BASE_URL === window.location.origin) {
    return normalizedPath;
  }
  return `${API_BASE_URL}${normalizedPath}`;
}

export function resolveSupabaseEdgeFunction(
  functionName: string
): { url: string; anonKey: string } | null {
  const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!rawUrl || anonKey.length < 20) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    const cleanName = functionName.replace(/^\/+/, '');
    if (!cleanName) return null;
    return {
      url: `${parsed.origin}/functions/v1/${cleanName}`,
      anonKey,
    };
  } catch {
    return null;
  }
}
