/**
 * Configurable backend server URL management for J.A.R.V.I.S.
 * Allows the standalone Android APK or web client to point to any deployed
 * J.A.R.V.I.S. backend server without API keys or rebuilding the APK.
 */

export const SERVER_URL_STORAGE_KEY = 'jarvis_server_url_v1';

export type ServerUrlValidationResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?(\/|$)/i;

/**
 * Validates and normalizes a user-supplied server URL.
 * - Empty input returns { ok: true, url: '' } (use default same-origin / offline mode).
 * - Rejects non-HTTP(S) schemes (e.g. javascript:, file:, data:) and embedded credentials.
 * - Strips trailing slashes and accidental /api/... suffixes.
 */
export function normalizeServerUrl(raw: string): ServerUrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }

  // Reject obvious dangerous schemes immediately before auto-prefixing
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return {
      ok: false,
      error: 'Server URL must start with https:// or http://.',
    };
  }

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `${LOCAL_HOST_RE.test(trimmed) ? 'http' : 'https'}://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return {
      ok: false,
      error: 'Enter a valid server URL, such as https://your-jarvis-server.run.app.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      error: 'Server URL must use https:// or http://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'Do not include credentials in the server URL.',
    };
  }

  if (!parsed.hostname || parsed.hostname.includes(' ')) {
    return {
      ok: false,
      error: 'Server URL must contain a valid hostname.',
    };
  }

  // Strip trailing slashes and accidental /api/... or /ws/... suffixes
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  cleanPath = cleanPath.replace(/\/(api|ws)(\/.*)?$/i, '');

  return {
    ok: true,
    url: `${parsed.origin}${cleanPath}`,
  };
}

export function getSavedServerUrl(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    const stored = window.localStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (!stored) return '';
    const normalized = normalizeServerUrl(stored);
    return normalized.ok ? normalized.url : '';
  } catch {
    return '';
  }
}

export function saveServerUrl(raw: string): ServerUrlValidationResult {
  const normalized = normalizeServerUrl(raw);
  if (!normalized.ok) return normalized;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (normalized.url) {
        window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized.url);
      } else {
        window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore restricted WebView storage errors gracefully
  }

  return normalized;
}

export function clearServerUrl(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

/**
 * Resolves an API path like '/api/chat' against the saved custom server URL
 * (or returns the relative path when no custom server URL is configured).
 */
export function resolveApiUrl(apiPath: string, overrideBaseUrl?: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const rawBase = overrideBaseUrl !== undefined ? overrideBaseUrl : getSavedServerUrl();
  if (!rawBase) return cleanPath;
  const normalized = normalizeServerUrl(rawBase);
  if (!normalized.ok || !normalized.url) return cleanPath;
  return `${normalized.url}${cleanPath}`;
}

/**
 * Resolves the Live Voice WebSocket URL ('/ws/live') against either the
 * configured server URL or the current browser origin.
 */
export function resolveLiveWsUrl(
  voiceName: string,
  persona: string,
  overrideBaseUrl?: string
): string {
  const query = `?voice=${encodeURIComponent(voiceName)}&persona=${encodeURIComponent(persona)}`;
  const rawBase = overrideBaseUrl !== undefined ? overrideBaseUrl : getSavedServerUrl();
  if (rawBase) {
    const normalized = normalizeServerUrl(rawBase);
    if (normalized.ok && normalized.url) {
      const parsed = new URL(normalized.url);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      const basePath = parsed.pathname.replace(/\/+$/, '');
      return `${wsProto}//${parsed.host}${basePath}/ws/live${query}`;
    }
  }

  if (typeof window !== 'undefined' && window.location?.host) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/live${query}`;
  }

  return `wss://localhost/ws/live${query}`;
}

/**
 * Returns trusted origins for OAuth postMessage verification (current origin + configured server origin).
 */
export function getTrustedServerOrigins(overrideBaseUrl?: string): string[] {
  const origins = new Set<string>();
  if (typeof window !== 'undefined' && window.location?.origin) {
    origins.add(window.location.origin);
  }
  const rawBase = overrideBaseUrl !== undefined ? overrideBaseUrl : getSavedServerUrl();
  if (rawBase) {
    const normalized = normalizeServerUrl(rawBase);
    if (normalized.ok && normalized.url) {
      try {
        origins.add(new URL(normalized.url).origin);
      } catch {
        // Ignore invalid origin
      }
    }
  }
  return Array.from(origins);
}

/**
 * Fetch wrapper with AbortController timeout and safe JSON parsing so an unreachable
 * or misconfigured server URL never hangs or crashes the APK UI.
 */
export async function fetchApiJson<T = Record<string, unknown>>(
  apiPath: string,
  options?: RequestInit & { timeoutMs?: number; overrideBaseUrl?: string }
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const { timeoutMs = 15000, overrideBaseUrl, ...fetchInit } = options ?? {};
  const url = resolveApiUrl(apiPath, overrideBaseUrl);

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(url, {
      ...fetchInit,
      signal: fetchInit.signal ?? controller?.signal,
    });
    const text = await res.text();
    let parsed: T | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as T;
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const serverErr =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? String((parsed as Record<string, unknown>).error)
          : `Server responded with HTTP ${res.status}.`;
      return { ok: false, status: res.status, data: parsed, error: serverErr };
    }

    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: null,
      error: isAbort
        ? 'Connection timed out while contacting the J.A.R.V.I.S. server.'
        : err instanceof Error
        ? err.message
        : 'Unable to reach the configured server URL.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Probes /api/health on the given candidate server URL (or current default).
 */
export async function testServerConnection(candidateUrl: string): Promise<{
  ok: boolean;
  intelligenceReady: boolean;
  latencyMs: number;
  resolvedUrl: string;
  detail: string;
}> {
  const normalized = normalizeServerUrl(candidateUrl);
  if (!normalized.ok) {
    return {
      ok: false,
      intelligenceReady: false,
      latencyMs: 0,
      resolvedUrl: candidateUrl,
      detail: normalized.error,
    };
  }

  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const res = await fetchApiJson<{
    status?: string;
    ok?: boolean;
    intelligenceReady?: boolean;
    mode?: string;
  }>('/api/health', {
    timeoutMs: 8000,
    overrideBaseUrl: normalized.url,
    cache: 'no-store',
  });
  const elapsed = Math.max(
    1,
    Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started)
  );

  const healthUrl = resolveApiUrl('/api/health', normalized.url);

  if (!res.ok || !res.data) {
    return {
      ok: false,
      intelligenceReady: false,
      latencyMs: elapsed,
      resolvedUrl: healthUrl,
      detail: res.error || 'Server did not return a valid J.A.R.V.I.S. health response.',
    };
  }

  if (res.data.mode === 'android-standalone') {
    return {
      ok: true,
      intelligenceReady: false,
      latencyMs: elapsed,
      resolvedUrl: healthUrl,
      detail: 'Standalone Android offline mode active. Enter a deployed server URL for cloud intelligence.',
    };
  }

  const healthy = res.data.status === 'online' || Boolean(res.data.ok);
  if (!healthy) {
    return {
      ok: false,
      intelligenceReady: false,
      latencyMs: elapsed,
      resolvedUrl: healthUrl,
      detail: 'Endpoint responded, but it does not look like a J.A.R.V.I.S. backend server.',
    };
  }

  return {
    ok: true,
    intelligenceReady: Boolean(res.data.intelligenceReady),
    latencyMs: elapsed,
    resolvedUrl: healthUrl,
    detail: res.data.intelligenceReady
      ? `Connected to J.A.R.V.I.S. server in ${elapsed} ms (Cloud AI & Voice ready).`
      : `Connected to J.A.R.V.I.S. server in ${elapsed} ms (Local/limited server mode).`,
  };
}
