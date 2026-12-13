/**
 * Client-side helper for J.A.R.V.I.S. server-backed Gemini API routes:
 * - POST /api/gemini/verify (live verification for default server key or user fallback key)
 * - POST /api/gemini/generate (chat, vision, coding agents)
 * - POST /api/gemini/stream (SSE streaming chat responses)
 * - GET  /api/health (backend readiness check)
 */

export const CUSTOM_KEY_STORAGE_KEY = 'jarvis_custom_gemini_key';

export interface GeminiTextPart {
  text: string;
}

export interface GeminiInlineDataPart {
  inlineData: {
    mimeType: string;
    data: string;
  };
}

export type GeminiPart = GeminiTextPart | GeminiInlineDataPart;

export interface GeminiServerResult {
  ok: boolean;
  status: number;
  reply: string | null;
  error?: string;
  usage?: {
    promptTokens: number;
    outputTokens: number;
  };
}

export interface ServerHealthSnapshot {
  ok: boolean;
  geminiConfigured: boolean;
  mode?: string;
  nativeGeminiBridge?: boolean;
  model?: string;
  liveModel?: string;
}

export interface VerificationCheckItem {
  ok: boolean;
  model?: string;
  latencyMs?: number;
  detail?: string;
}

export interface VerifyKeyChecks {
  format: VerificationCheckItem;
  textModel: VerificationCheckItem;
  liveVoice: VerificationCheckItem;
}

export interface VerifyKeyResult {
  ok: boolean;
  verified: boolean;
  mode?: 'custom' | 'server';
  model?: string;
  liveModel?: string;
  latencyMs?: number;
  checks?: VerifyKeyChecks;
  error?: string;
}

export interface ParsedSseEvent {
  chunk?: string;
  done?: boolean;
  error?: string;
  usage?: {
    promptTokens: number;
    outputTokens: number;
  };
}

export type KeyFormatValidation =
  | { ok: true; key: string }
  | { ok: false; error: string };

/**
 * Safely converts any unknown error/payload (including structured `{ code, message, status }`
 * or `{ error: { code, message, status } }` objects) into a plain React-safe string.
 */
export function toDisplayString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Error) return value.message || fallback;
  if (Array.isArray(value)) {
    for (const item of value) {
      const resolved = toDisplayString(item, '');
      if (resolved) return resolved;
    }
    return fallback;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if ('error' in record && record.error !== undefined && record.error !== value) {
      const nested = toDisplayString(record.error, '');
      if (nested) return nested;
    }
    if (typeof record.message === 'string' && record.message.trim().length > 0) {
      return record.message.trim();
    }
    if (typeof record.status === 'string' && record.status.trim().length > 0) {
      const codePrefix =
        typeof record.code === 'number' || typeof record.code === 'string'
          ? `HTTP ${record.code} `
          : '';
      return `${codePrefix}${record.status.trim()}`;
    }
    try {
      const json = JSON.stringify(value);
      if (json && json !== '{}') return json;
    } catch {
      // ignore circular JSON
    }
  }
  return fallback;
}

export function validateApiKeyFormat(raw: string): KeyFormatValidation {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please paste your API key before verifying.' };
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, error: 'API key cannot contain spaces or line breaks.' };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { ok: false, error: 'Paste your raw Gemini API key (e.g., AIza...), not a URL.' };
  }
  if (trimmed.length < 10 || trimmed.length > 256) {
    return { ok: false, error: 'API key length looks invalid. Paste the complete key.' };
  }
  return { ok: true, key: trimmed };
}

export function getCustomApiKey(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    const raw = window.localStorage.getItem(CUSTOM_KEY_STORAGE_KEY);
    if (!raw) return '';
    const check = validateApiKeyFormat(raw);
    return check.ok ? check.key : '';
  } catch {
    return '';
  }
}

export function saveCustomApiKey(raw: string): KeyFormatValidation {
  const check = validateApiKeyFormat(raw);
  if (!check.ok) return check;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CUSTOM_KEY_STORAGE_KEY, check.key);
    }
  } catch {
    // Ignore storage restriction
  }
  return check;
}

export function clearCustomApiKey(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(CUSTOM_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return 'Default server key';
  if (trimmed.length <= 10) return '••••••••••';
  return `${trimmed.slice(0, 6)}••••••••${trimmed.slice(-4)}`;
}

function buildRequestHeaders(overrideKey?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const effectiveCustom = overrideKey !== undefined ? overrideKey.trim() : getCustomApiKey();
  if (effectiveCustom) {
    headers['X-Custom-Gemini-Key'] = effectiveCustom;
  }
  return headers;
}

export function parseSseEventLine(line: string): ParsedSseEvent | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return null;
  const payload = trimmed.slice(5).trim();
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    return {
      chunk: typeof parsed.chunk === 'string' ? parsed.chunk : undefined,
      done: Boolean(parsed.done),
      error: parsed.error ? toDisplayString(parsed.error, 'Stream error.') : undefined,
      usage:
        parsed.usage && typeof parsed.usage === 'object'
          ? {
              promptTokens: Number((parsed.usage as { promptTokens?: number }).promptTokens ?? 0),
              outputTokens: Number((parsed.usage as { outputTokens?: number }).outputTokens ?? 0),
            }
          : undefined,
    };
  } catch {
    return null;
  }
}

const nativeGeminiPending = new Map<
  string,
  { resolve: (raw: string) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
>();
let nativeGeminiSeq = 0;

export function isNativeAndroidGeminiBridgeAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = window.JarvisAndroidBridge;
  return Boolean(
    bridge &&
      typeof bridge.verifyGeminiKeyAsync === 'function' &&
      typeof bridge.generateGeminiAsync === 'function'
  );
}

function ensureNativeGeminiCallbackRegistered(): void {
  if (typeof window === 'undefined') return;
  if (!window.__jarvisOnNativeGeminiResult) {
    window.__jarvisOnNativeGeminiResult = (requestId: string, resultJson: string) => {
      const entry = nativeGeminiPending.get(requestId);
      if (!entry) return;
      clearTimeout(entry.timer);
      nativeGeminiPending.delete(requestId);
      entry.resolve(resultJson);
    };
  }
}

function dispatchNativeGeminiBridge(
  invoker: (requestId: string) => boolean,
  timeoutMs = 45_000
): Promise<Record<string, unknown>> {
  ensureNativeGeminiCallbackRegistered();
  const requestId = `native-gemini-${Date.now()}-${++nativeGeminiSeq}`;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      nativeGeminiPending.delete(requestId);
      reject(new Error(`Native Android Gemini request timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    nativeGeminiPending.set(requestId, {
      resolve: (raw: string) => {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          resolve(parsed);
        } catch {
          reject(new Error('Native Android Gemini bridge returned malformed JSON.'));
        }
      },
      reject,
      timer,
    });

    try {
      const dispatched = invoker(requestId);
      if (!dispatched) {
        clearTimeout(timer);
        nativeGeminiPending.delete(requestId);
        reject(new Error('Native Android Gemini bridge rejected the request.'));
      }
    } catch (err) {
      clearTimeout(timer);
      nativeGeminiPending.delete(requestId);
      reject(err instanceof Error ? err : new Error('Unable to invoke native Android Gemini bridge.'));
    }
  });
}

export async function checkServerHealth(): Promise<ServerHealthSnapshot> {
  if (isNativeAndroidGeminiBridgeAvailable()) {
    return {
      ok: true,
      geminiConfigured: Boolean(getCustomApiKey()),
      mode: 'android-standalone',
      nativeGeminiBridge: true,
      model: 'gemini-4-hydrogen',
    };
  }
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) {
      return { ok: false, geminiConfigured: false };
    }
    const data = (await res.json()) as Partial<ServerHealthSnapshot>;
    return {
      ok: Boolean(data.ok),
      geminiConfigured: Boolean(data.geminiConfigured),
      mode: data.mode,
      nativeGeminiBridge: Boolean(data.nativeGeminiBridge),
      model: data.model,
      liveModel: data.liveModel,
    };
  } catch {
    return { ok: false, geminiConfigured: false };
  }
}

function parseVerifyChecks(raw: unknown): VerifyKeyChecks | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const parseItem = (val: unknown): VerificationCheckItem => {
    if (!val || typeof val !== 'object') return { ok: false };
    const item = val as Record<string, unknown>;
    return {
      ok: Boolean(item.ok),
      model: typeof item.model === 'string' ? item.model : undefined,
      latencyMs: typeof item.latencyMs === 'number' ? item.latencyMs : undefined,
      detail: typeof item.detail === 'string' ? item.detail : undefined,
    };
  };
  return {
    format: parseItem(rec.format),
    textModel: parseItem(rec.textModel),
    liveVoice: parseItem(rec.liveVoice),
  };
}

export function formatVerificationSummary(result: VerifyKeyResult, sourceLabel: string): string {
  const latency = typeof result.latencyMs === 'number' ? ` · ${result.latencyMs}ms` : '';
  if (!result.ok || !result.verified) {
    return `${sourceLabel} failed: ${toDisplayString(result.error, 'Verification failed.')}`;
  }
  if (result.checks) {
    const textTag = result.checks.textModel.ok ? 'Text & Vision OK' : 'Text check failed';
    const liveTag = result.checks.liveVoice.ok ? 'Live Voice OK' : 'Live Voice unavailable';
    return `${sourceLabel} verified (${textTag} · ${liveTag}${latency}).`;
  }
  return `${sourceLabel} verified (${result.model ?? 'gemini-4-hydrogen'}${latency}).`;
}

/**
 * Live-verifies either a candidate user API key (if provided) or the active key
 * (custom saved key if present, otherwise default server key) via POST /api/gemini/verify.
 */
export async function verifyGeminiApiKey(candidateKey?: string): Promise<VerifyKeyResult> {
  if (candidateKey !== undefined) {
    const formatCheck = validateApiKeyFormat(candidateKey);
    if (!formatCheck.ok) {
      return {
        ok: false,
        verified: false,
        error: formatCheck.error,
        checks: {
          format: { ok: false, detail: formatCheck.error },
          textModel: { ok: false, detail: 'Skipped' },
          liveVoice: { ok: false, detail: 'Skipped' },
        },
      };
    }
  }

  if (isNativeAndroidGeminiBridgeAvailable()) {
    const keyToVerify = candidateKey !== undefined ? candidateKey.trim() : getCustomApiKey();
    if (!keyToVerify) {
      return {
        ok: false,
        verified: false,
        mode: 'custom',
        error: 'Paste your personal Gemini API key above and tap Verify & Save to activate Gemini AI inside the Android APK.',
        checks: {
          format: { ok: false, detail: 'No API key saved yet' },
          textModel: { ok: false, detail: 'Skipped' },
          liveVoice: { ok: false, detail: 'Skipped' },
        },
      };
    }

    try {
      const parsed = await dispatchNativeGeminiBridge(
        (reqId) => Boolean(window.JarvisAndroidBridge?.verifyGeminiKeyAsync?.(reqId, keyToVerify)),
        30_000
      );
      const checks = parseVerifyChecks(parsed.checks);
      if (!parsed.ok || !parsed.verified) {
        return {
          ok: false,
          verified: false,
          mode: 'custom',
          checks,
          error: toDisplayString(parsed.error ?? parsed, 'API key verification failed.'),
        };
      }
      return {
        ok: true,
        verified: true,
        mode: 'custom',
        model: typeof parsed.model === 'string' ? parsed.model : undefined,
        latencyMs: typeof parsed.latencyMs === 'number' ? parsed.latencyMs : undefined,
        checks,
      };
    } catch (err) {
      return {
        ok: false,
        verified: false,
        mode: 'custom',
        error: err instanceof Error ? err.message : 'Unable to verify API key on Android.',
      };
    }
  }

  try {
    const res = await fetch('/api/gemini/verify', {
      method: 'POST',
      headers: buildRequestHeaders(candidateKey),
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    const checks = parseVerifyChecks(parsed?.checks);

    if (!res.ok || !parsed?.ok) {
      return {
        ok: false,
        verified: false,
        mode: parsed?.mode === 'custom' || parsed?.mode === 'server' ? parsed.mode : undefined,
        checks,
        error: toDisplayString(parsed?.error ?? parsed, `Verification failed (HTTP ${res.status}).`),
      };
    }

    return {
      ok: true,
      verified: true,
      mode: parsed.mode === 'custom' ? 'custom' : 'server',
      model: typeof parsed.model === 'string' ? parsed.model : undefined,
      liveModel: typeof parsed.liveModel === 'string' ? parsed.liveModel : undefined,
      latencyMs: typeof parsed.latencyMs === 'number' ? parsed.latencyMs : undefined,
      checks,
    };
  } catch (err) {
    return {
      ok: false,
      verified: false,
      error: err instanceof Error ? err.message : 'Unable to reach verification server.',
    };
  }
}

export async function callGeminiServer(options: {
  parts: GeminiPart[];
  systemInstruction?: string;
  timeoutMs?: number;
}): Promise<GeminiServerResult> {
  const timeoutMs = options.timeoutMs ?? 45000;

  if (isNativeAndroidGeminiBridgeAvailable()) {
    const customKey = getCustomApiKey();
    if (!customKey) {
      return {
        ok: false,
        status: 401,
        reply: null,
        error: 'Paste and verify your personal Gemini API key in Settings to use Gemini AI in the Android APK.',
      };
    }

    try {
      const payloadJson = JSON.stringify({
        parts: options.parts,
        systemInstruction: options.systemInstruction,
      });
      const parsed = await dispatchNativeGeminiBridge(
        (reqId) => Boolean(window.JarvisAndroidBridge?.generateGeminiAsync?.(reqId, customKey, payloadJson)),
        timeoutMs
      );
      const status = typeof parsed.status === 'number' ? parsed.status : parsed.ok ? 200 : 502;
      if (!parsed.ok) {
        return {
          ok: false,
          status,
          reply: null,
          error: toDisplayString(parsed.error ?? parsed, 'Gemini request failed.'),
        };
      }
      const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
      if (!reply) {
        return {
          ok: false,
          status,
          reply: null,
          error: 'No text reply was returned by the model. Please try again.',
        };
      }
      const usageMeta = parsed.usage as { promptTokens?: number; outputTokens?: number } | undefined;
      return {
        ok: true,
        status,
        reply,
        usage: usageMeta
          ? {
              promptTokens: Number(usageMeta.promptTokens ?? 0),
              outputTokens: Number(usageMeta.outputTokens ?? 0),
            }
          : undefined,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        reply: null,
        error: err instanceof Error ? err.message : 'Native Android Gemini request failed.',
      };
    }
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch('/api/gemini/generate', {
      method: 'POST',
      headers: buildRequestHeaders(),
      body: JSON.stringify({
        parts: options.parts,
        systemInstruction: options.systemInstruction,
      }),
      signal: controller?.signal,
    });

    const rawText = await res.text();
    let parsed: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    if (!res.ok || !parsed?.ok) {
      const apiErr = toDisplayString(parsed?.error ?? parsed, '');
      return {
        ok: false,
        status: res.status,
        reply: null,
        error: apiErr || `Server returned HTTP ${res.status}.`,
      };
    }

    const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
    const usageMeta = parsed.usage as
      | { promptTokens?: number; outputTokens?: number }
      | undefined;

    if (!reply) {
      return {
        ok: false,
        status: res.status,
        reply: null,
        error: 'No text reply was returned by the model. Please try again.',
      };
    }

    return {
      ok: true,
      status: res.status,
      reply,
      usage: usageMeta
        ? {
            promptTokens: Number(usageMeta.promptTokens ?? 0),
            outputTokens: Number(usageMeta.outputTokens ?? 0),
          }
        : undefined,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      reply: null,
      error: isAbort
        ? `Request timed out after ${Math.round(timeoutMs / 1000)}s.`
        : err instanceof Error
        ? err.message
        : 'Network error contacting the J.A.R.V.I.S. server.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function streamGeminiServer(options: {
  parts: GeminiPart[];
  systemInstruction?: string;
  timeoutMs?: number;
  onChunk?: (accumulatedText: string, delta: string) => void;
}): Promise<GeminiServerResult> {
  if (isNativeAndroidGeminiBridgeAvailable()) {
    const result = await callGeminiServer({
      parts: options.parts,
      systemInstruction: options.systemInstruction,
      timeoutMs: options.timeoutMs,
    });
    if (result.ok && result.reply) {
      options.onChunk?.(result.reply, result.reply);
    }
    return result;
  }

  const timeoutMs = options.timeoutMs ?? 60000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch('/api/gemini/stream', {
      method: 'POST',
      headers: buildRequestHeaders(),
      body: JSON.stringify({
        parts: options.parts,
        systemInstruction: options.systemInstruction,
      }),
      signal: controller?.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
      const rawText = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }
      const apiErr = toDisplayString(parsed?.error ?? parsed, '');
      return {
        ok: false,
        status: res.status,
        reply: null,
        error: apiErr || `Server stream returned HTTP ${res.status}.`,
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let streamError: string | undefined;
    let usage: { promptTokens: number; outputTokens: number } | undefined;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const evt = parseSseEventLine(line);
        if (!evt) continue;
        if (evt.error) {
          streamError = evt.error;
        }
        if (evt.chunk) {
          fullText += evt.chunk;
          options.onChunk?.(fullText, evt.chunk);
        }
        if (evt.usage) {
          usage = evt.usage;
        }
      }
    }

    if (buffer.trim()) {
      const evt = parseSseEventLine(buffer);
      if (evt?.error) streamError = evt.error;
      if (evt?.chunk) {
        fullText += evt.chunk;
        options.onChunk?.(fullText, evt.chunk);
      }
      if (evt?.usage) usage = evt.usage;
    }

    if (streamError) {
      return {
        ok: false,
        status: res.status,
        reply: fullText.trim() || null,
        error: streamError,
      };
    }

    const reply = fullText.trim();
    if (!reply) {
      return {
        ok: false,
        status: res.status,
        reply: null,
        error: 'No text reply was returned by the model. Please try again.',
      };
    }

    return {
      ok: true,
      status: res.status,
      reply,
      usage,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      reply: null,
      error: isAbort
        ? `Stream timed out after ${Math.round(timeoutMs / 1000)}s.`
        : err instanceof Error
        ? err.message
        : 'Network error streaming from the J.A.R.V.I.S. server.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function buildJarvisChatPrompt(params: {
  message: string;
  persona: 'male' | 'female';
  languageLabel: string;
  languageCode: string;
  isVoiceMode: boolean;
  memories: Array<{ title: string; content: string; project?: string }>;
  history: Array<{ role: string; text: string }>;
}): string {
  const personaName = params.persona === 'female' ? 'F.R.I.D.A.Y.' : 'J.A.R.V.I.S.';
  const sections: string[] = [
    `You are ${personaName}, an intelligent, calm, composed personal AI assistant.`,
    `Always respond in the user's exact language (${params.languageLabel}, code: ${params.languageCode}). Match English, Kashmiri (Koshur), Hindi, Hinglish, or Urdu naturally without switching languages unless requested.`,
    params.isVoiceMode
      ? 'Keep your reply concise and natural for spoken voice playback (2-4 clear sentences unless asked for detail).'
      : 'Keep your reply clear, structured, and helpful.',
  ];

  if (params.memories.length > 0) {
    const memLines = params.memories
      .slice(0, 12)
      .map((m) => `- ${m.title}: ${m.content}`)
      .join('\n');
    sections.push(`Known user memory:\n${memLines}`);
  }

  if (params.history.length > 0) {
    const histLines = params.history
      .slice(-6)
      .map((h) => `${h.role === 'user' ? 'User' : personaName}: ${h.text}`)
      .join('\n');
    sections.push(`Recent conversation:\n${histLines}`);
  }

  sections.push(`User: ${params.message}\n${personaName}:`);
  return sections.join('\n\n');
}
