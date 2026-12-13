import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { GoogleGenAI, Modality, ThinkingLevel } from '@google/genai';
import type { LiveServerMessage, Part } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 3000);
const TEXT_MODEL = 'gemini-4-hydrogen';
const CUSTOM_KEY_FALLBACK_MODEL = 'gemini-2.5-flash';
const LIVE_MODEL = 'gemini-4-live';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() ?? '';

const ALLOWED_VOICES = new Set([
  'Charon',
  'Fenrir',
  'Puck',
  'Orus',
  'Zephyr',
  'Kore',
  'Aoede',
  'Leda',
  'Fola',
]);

// Shared server-side Gemini SDK client for standard text, multimodal vision, and streaming
const ai = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Dedicated module-scope v1beta client for Gemini Live API (BidiGenerateContent)
const liveAi = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

interface IncomingTextPart {
  text: string;
}

interface IncomingInlineDataPart {
  inlineData: {
    mimeType: string;
    data: string;
  };
}

type IncomingPart = IncomingTextPart | IncomingInlineDataPart;

function sanitizeCustomKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 10 || trimmed.length > 256) return null;
  if (/\s/.test(trimmed) || /^https?:\/\//i.test(trimmed)) return null;
  return trimmed;
}

function getStandardClient(customKey: string | null): {
  client: GoogleGenAI | null;
  mode: 'custom' | 'server';
} {
  if (customKey) {
    return {
      client: new GoogleGenAI({
        apiKey: customKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
      mode: 'custom',
    };
  }
  return { client: ai, mode: 'server' };
}

function getLiveClient(customKey: string | null): {
  client: GoogleGenAI | null;
  mode: 'custom' | 'server';
} {
  if (customKey) {
    return {
      client: new GoogleGenAI({
        apiKey: customKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
      mode: 'custom',
    };
  }
  return { client: liveAi, mode: 'server' };
}

function extractServerErrorMessage(err: unknown, fallback = 'Gemini API request failed.'): string {
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (rec.error && typeof rec.error === 'object') {
      const nested = extractServerErrorMessage(rec.error, '');
      if (nested) return nested;
    }
    if (typeof rec.message === 'string' && rec.message.trim()) {
      const msg = rec.message.trim();
      // Attempt to unwrap JSON-formatted SDK error payloads
      if (msg.startsWith('{') && msg.endsWith('}')) {
        try {
          const parsed = JSON.parse(msg) as unknown;
          const unwrapped = extractServerErrorMessage(parsed, '');
          if (unwrapped) return unwrapped;
        } catch {
          // keep original message
        }
      }
      return msg;
    }
    if (typeof rec.status === 'string' && rec.status.trim()) {
      return rec.status.trim();
    }
  }
  return fallback;
}

function extractHttpStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const raw = rec.status ?? rec.statusCode ?? rec.code;
    if (typeof raw === 'number' && raw >= 400 && raw <= 599) {
      return raw;
    }
  }
  return 502;
}

function isModelNotFoundError(err: unknown): boolean {
  const status = extractHttpStatus(err);
  const msg = extractServerErrorMessage(err, '');
  return status === 404 || /NOT_FOUND|is not found for API version/i.test(msg);
}

function formatFriendlyApiError(err: unknown): { status: number; message: string } {
  const status = extractHttpStatus(err);
  const rawMessage = extractServerErrorMessage(err);
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMessage)) {
    return {
      status: 429,
      message: `${rawMessage} — You can paste your own Gemini API key in Settings to continue without interruption.`,
    };
  }
  return { status, message: rawMessage };
}

function validateParts(rawParts: unknown): { ok: true; parts: Part[] } | { ok: false; error: string } {
  if (!Array.isArray(rawParts) || rawParts.length === 0) {
    return { ok: false, error: 'Request must include a non-empty parts array.' };
  }
  if (rawParts.length > 20) {
    return { ok: false, error: 'Too many content parts in a single request (max 20).' };
  }

  const sanitized: Part[] = [];
  for (const item of rawParts) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Each content part must be an object.' };
    }
    const candidate = item as Partial<IncomingPart>;
    if ('text' in candidate && typeof candidate.text === 'string') {
      const trimmed = candidate.text.trim();
      if (!trimmed) continue;
      if (trimmed.length > 120_000) {
        return { ok: false, error: 'Text prompt exceeds maximum allowed length.' };
      }
      sanitized.push({ text: trimmed });
      continue;
    }
    if (
      'inlineData' in candidate &&
      candidate.inlineData &&
      typeof candidate.inlineData === 'object'
    ) {
      const mimeType =
        typeof candidate.inlineData.mimeType === 'string'
          ? candidate.inlineData.mimeType.trim()
          : '';
      const data =
        typeof candidate.inlineData.data === 'string' ? candidate.inlineData.data.trim() : '';
      if (!mimeType || !/^(image|audio|text|application\/pdf)[/\w.+-]*$/i.test(mimeType)) {
        return { ok: false, error: 'Unsupported or missing inlineData MIME type.' };
      }
      if (!data || data.length > 12_000_000) {
        return { ok: false, error: 'Invalid or oversized inlineData payload.' };
      }
      sanitized.push({ inlineData: { mimeType, data } });
      continue;
    }
    return { ok: false, error: 'Invalid content part format.' };
  }

  if (sanitized.length === 0) {
    return { ok: false, error: 'Request must include at least one non-empty text or media part.' };
  }
  return { ok: true, parts: sanitized };
}

function resolveVoiceName(requested: unknown, persona: unknown): string {
  if (typeof requested === 'string' && ALLOWED_VOICES.has(requested.trim())) {
    return requested.trim();
  }
  return persona === 'female' ? 'Aoede' : 'Charon';
}

async function probeLiveVoiceHandshake(
  liveClient: GoogleGenAI | null,
  timeoutMs = 6000
): Promise<{ ok: boolean; latencyMs: number; detail: string }> {
  if (!liveClient) {
    return { ok: false, latencyMs: 0, detail: 'Live Voice client not initialized' };
  }
  const startedAt = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    let activeSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;

    const finish = (ok: boolean, detail: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (activeSession) {
        try {
          activeSession.close();
        } catch {
          // ignore cleanup errors
        }
        activeSession = null;
      }
      resolve({ ok, latencyMs: Date.now() - startedAt, detail });
    };

    const timer = setTimeout(() => {
      finish(false, 'Live Voice handshake timed out');
    }, timeoutMs);

    liveClient.live
      .connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Charon' },
            },
          },
        },
        callbacks: {
          onopen: () => {
            finish(true, 'Live Voice handshake verified');
          },
          onmessage: () => {},
          onerror: (err: unknown) => {
            finish(false, extractServerErrorMessage(err, 'Live Voice handshake failed'));
          },
          onclose: (ev: { reason?: string } | undefined) => {
            finish(false, ev?.reason || 'Live Voice session closed during handshake');
          },
        },
      })
      .then((session) => {
        activeSession = session;
        if (settled) {
          try {
            session.close();
          } catch {
            // ignore cleanup
          }
        }
      })
      .catch((err: unknown) => {
        finish(false, extractServerErrorMessage(err, 'Unable to open Live Voice session'));
      });
  });
}

async function startServer() {
  const app = express();
  const serverStartedAt = Date.now();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Health endpoint for frontend status and deployment verification
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(ai),
      model: TEXT_MODEL,
      liveModel: LIVE_MODEL,
    });
  });

  // Safe backend diagnostics snapshot (exposes zero secrets or keys)
  app.get('/api/diagnostics', (_req, res) => {
    res.json({
      ok: true,
      uptimeSeconds: Math.floor((Date.now() - serverStartedAt) / 1000),
      geminiConfigured: Boolean(ai),
      liveClientConfigured: Boolean(liveAi),
      models: {
        textAndVision: TEXT_MODEL,
        liveVoice: LIVE_MODEL,
      },
      voices: Array.from(ALLOWED_VOICES),
      routes: [
        'GET /api/health',
        'GET /api/diagnostics',
        'POST /api/gemini/verify',
        'POST /api/gemini/generate',
        'POST /api/gemini/stream',
        'WS /api/live',
      ],
    });
  });

  // Multi-stage live verification protocol:
  // 1) Key format & syntax validation
  // 2) Live generation check on gemini-4-hydrogen (text/streaming/vision)
  // 3) Live Voice handshake check on gemini-4-live (v1beta)
  app.post('/api/gemini/verify', async (req, res) => {
    const rawHeaderKey = req.header('x-custom-gemini-key');
    const customKey = sanitizeCustomKey(rawHeaderKey);

    if (typeof rawHeaderKey === 'string' && rawHeaderKey.trim().length > 0 && !customKey) {
      res.status(400).json({
        ok: false,
        verified: false,
        mode: 'custom',
        error: 'Invalid API key format. Paste your raw Gemini API key (e.g. AIza...) without spaces or URLs.',
        checks: {
          format: { ok: false, detail: 'Invalid format (spaces, URL, or bad length)' },
          textModel: { ok: false, model: TEXT_MODEL, detail: 'Skipped' },
          liveVoice: { ok: false, model: LIVE_MODEL, detail: 'Skipped' },
        },
      });
      return;
    }

    const { client, mode } = getStandardClient(customKey);
    if (!client) {
      res.status(503).json({
        ok: false,
        verified: false,
        mode,
        error: 'No Gemini API key is configured. Paste your own API key in Settings or set GEMINI_API_KEY in Secrets.',
        checks: {
          format: { ok: false, detail: 'No API key available' },
          textModel: { ok: false, model: TEXT_MODEL, detail: 'Skipped' },
          liveVoice: { ok: false, model: LIVE_MODEL, detail: 'Skipped' },
        },
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const textStartedAt = Date.now();
      let activeModel = TEXT_MODEL;
      let response;
      try {
        response = await client.models.generateContent({
          model: activeModel,
          contents: 'Reply with OK',
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
      } catch (primaryErr) {
        if (mode === 'custom' && isModelNotFoundError(primaryErr)) {
          activeModel = CUSTOM_KEY_FALLBACK_MODEL;
          response = await client.models.generateContent({
            model: activeModel,
            contents: 'Reply with OK',
          });
        } else {
          throw primaryErr;
        }
      }
      const textLatencyMs = Date.now() - textStartedAt;
      const text = (response.text ?? '').trim();
      if (!text) {
        res.status(502).json({
          ok: false,
          verified: false,
          mode,
          error: 'API key responded without output. Please try again.',
          checks: {
            format: { ok: true, detail: 'Key format valid' },
            textModel: { ok: false, model: activeModel, latencyMs: textLatencyMs, detail: 'Empty response' },
            liveVoice: { ok: false, model: LIVE_MODEL, detail: 'Skipped' },
          },
        });
        return;
      }

      const { client: liveClient } = getLiveClient(customKey);
      const liveProbe = await probeLiveVoiceHandshake(liveClient, 6000);

      res.json({
        ok: true,
        verified: true,
        mode,
        model: activeModel,
        liveModel: LIVE_MODEL,
        latencyMs: Date.now() - startedAt,
        checks: {
          format: { ok: true, detail: 'Key format valid' },
          textModel: { ok: true, model: activeModel, latencyMs: textLatencyMs, detail: `Text, vision & streaming ready (${activeModel})` },
          liveVoice: {
            ok: liveProbe.ok,
            model: LIVE_MODEL,
            latencyMs: liveProbe.latencyMs,
            detail: liveProbe.detail,
          },
        },
      });
    } catch (err) {
      const { status, message } = formatFriendlyApiError(err);
      res.status(status).json({
        ok: false,
        verified: false,
        mode,
        error: message,
        checks: {
          format: { ok: true, detail: 'Key format valid' },
          textModel: { ok: false, model: TEXT_MODEL, detail: message },
          liveVoice: { ok: false, model: LIVE_MODEL, detail: 'Skipped after text check failed' },
        },
      });
    }
  });

  // Non-streaming Gemini generate endpoint (chat fallback, vision analysis, dev studio agents)
  app.post('/api/gemini/generate', async (req, res) => {
    const customKey = sanitizeCustomKey(req.header('x-custom-gemini-key'));
    const { client, mode } = getStandardClient(customKey);

    if (!client) {
      res.status(503).json({
        ok: false,
        error: 'Gemini API is not configured on the server. Paste your own API key in Settings or configure GEMINI_API_KEY in Secrets.',
      });
      return;
    }

    const body = req.body as { parts?: unknown; systemInstruction?: unknown } | null;
    const validation = validateParts(body?.parts);
    if (!validation.ok) {
      res.status(400).json({ ok: false, error: validation.error });
      return;
    }

    const systemInstruction =
      typeof body?.systemInstruction === 'string' && body.systemInstruction.trim().length > 0
        ? body.systemInstruction.trim().slice(0, 16_000)
        : undefined;

    try {
      let response;
      try {
        response = await client.models.generateContent({
          model: TEXT_MODEL,
          contents: [{ role: 'user', parts: validation.parts }],
          config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
      } catch (primaryErr) {
        if (mode === 'custom' && isModelNotFoundError(primaryErr)) {
          response = await client.models.generateContent({
            model: CUSTOM_KEY_FALLBACK_MODEL,
            contents: [{ role: 'user', parts: validation.parts }],
            config: systemInstruction ? { systemInstruction } : undefined,
          });
        } else {
          throw primaryErr;
        }
      }

      const reply = (response.text ?? '').trim();
      if (!reply) {
        res.status(502).json({
          ok: false,
          error: 'No text reply was returned by the model. Please try again.',
        });
        return;
      }

      const usage = response.usageMetadata
        ? {
            promptTokens: Number(response.usageMetadata.promptTokenCount ?? 0),
            outputTokens: Number(response.usageMetadata.candidatesTokenCount ?? 0),
          }
        : undefined;

      res.json({ ok: true, reply, usage });
    } catch (err) {
      const { status, message } = formatFriendlyApiError(err);
      res.status(status).json({ ok: false, error: message });
    }
  });

  // Streaming Gemini generate endpoint via Server-Sent Events (SSE)
  app.post('/api/gemini/stream', async (req, res) => {
    const customKey = sanitizeCustomKey(req.header('x-custom-gemini-key'));
    const { client, mode } = getStandardClient(customKey);

    if (!client) {
      res.status(503).json({
        ok: false,
        error: 'Gemini API is not configured on the server. Paste your own API key in Settings or configure GEMINI_API_KEY in Secrets.',
      });
      return;
    }

    const body = req.body as { parts?: unknown; systemInstruction?: unknown } | null;
    const validation = validateParts(body?.parts);
    if (!validation.ok) {
      res.status(400).json({ ok: false, error: validation.error });
      return;
    }

    const systemInstruction =
      typeof body?.systemInstruction === 'string' && body.systemInstruction.trim().length > 0
        ? body.systemInstruction.trim().slice(0, 16_000)
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': stream-open\n\n');

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      let stream;
      try {
        stream = await client.models.generateContentStream({
          model: TEXT_MODEL,
          contents: [{ role: 'user', parts: validation.parts }],
          config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
      } catch (primaryErr) {
        if (mode === 'custom' && isModelNotFoundError(primaryErr)) {
          stream = await client.models.generateContentStream({
            model: CUSTOM_KEY_FALLBACK_MODEL,
            contents: [{ role: 'user', parts: validation.parts }],
            config: systemInstruction ? { systemInstruction } : undefined,
          });
        } else {
          throw primaryErr;
        }
      }

      let fullText = '';
      let promptTokens = 0;
      let outputTokens = 0;

      for await (const chunk of stream) {
        if (clientClosed) break;
        const delta = chunk.text ?? '';
        if (delta) {
          fullText += delta;
          res.write(`data: ${JSON.stringify({ chunk: delta })}\n\n`);
        }
        if (chunk.usageMetadata) {
          promptTokens = Number(chunk.usageMetadata.promptTokenCount ?? promptTokens);
          outputTokens = Number(chunk.usageMetadata.candidatesTokenCount ?? outputTokens);
        }
      }

      if (!clientClosed) {
        if (!fullText.trim()) {
          res.write(
            `data: ${JSON.stringify({
              error: 'No text reply was returned by the model. Please try again.',
            })}\n\n`
          );
        } else {
          res.write(
            `data: ${JSON.stringify({
              done: true,
              usage: { promptTokens, outputTokens },
            })}\n\n`
          );
        }
        res.end();
      }
    } catch (err) {
      const { message } = formatFriendlyApiError(err);
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  // Frontend middleware (Vite in dev, pre-built static dist in production)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  // Handle WebSocket upgrades strictly on /api/live
  server.on('upgrade', (request, socket, head) => {
    let pathname = '';
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      pathname = url.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/api/live') {
      return;
    }

    wss.handleUpgrade(request, socket, head, (clientWs) => {
      wss.emit('connection', clientWs, request);
    });
  });

  // Server-side Gemini Live API bridge (16kHz PCM in, 24kHz PCM + transcripts out)
  wss.on('connection', (clientWs: WebSocket) => {
    let sessionPromise: Promise<Awaited<ReturnType<GoogleGenAI['live']['connect']>>> | null = null;
    let activeSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const connectLiveSession = (setup?: {
      voiceName?: unknown;
      persona?: unknown;
      languageLabel?: unknown;
      systemInstruction?: unknown;
      customApiKey?: unknown;
    }) => {
      if (sessionPromise || closed) return sessionPromise;

      const customKey = sanitizeCustomKey(setup?.customApiKey);
      const { client: liveClient } = getLiveClient(customKey);
      if (!liveClient) {
        sendSafe({
          type: 'error',
          error: 'No Gemini API key is configured. Paste your own API key in Settings or configure GEMINI_API_KEY in Secrets.',
        });
        if (!closed && clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011, 'Missing API key');
        }
        return null;
      }

      const voiceName = resolveVoiceName(setup?.voiceName, setup?.persona);
      const personaName = setup?.persona === 'female' ? 'F.R.I.D.A.Y.' : 'J.A.R.V.I.S.';
      const langHint =
        typeof setup?.languageLabel === 'string' && setup.languageLabel.trim()
          ? setup.languageLabel.trim().slice(0, 64)
          : 'English';
      const customInstruction =
        typeof setup?.systemInstruction === 'string' && setup.systemInstruction.trim()
          ? setup.systemInstruction.trim().slice(0, 4000)
          : `You are ${personaName}, a calm, intelligent personal AI voice assistant. Respond naturally and concisely in the user's spoken language (current preference: ${langHint}), supporting English, Kashmiri (Koshur), Hindi, Hinglish, and Urdu seamlessly.`;

      sessionPromise = liveClient.live
        .connect({
          model: LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: customInstruction,
          },
          callbacks: {
            onopen: () => {
              sendSafe({ type: 'ready', voiceName, model: LIVE_MODEL });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendSafe({
                  type: 'inputTranscript',
                  text: content.inputTranscription.text,
                });
              }
              if (content?.outputTranscription?.text) {
                sendSafe({
                  type: 'outputTranscript',
                  text: content.outputTranscription.text,
                });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendSafe({ type: 'audio', data: part.inlineData.data });
                }
              }
              if (content?.interrupted) {
                sendSafe({ type: 'interrupted' });
              }
              if (content?.turnComplete) {
                sendSafe({ type: 'turnComplete' });
              }
            },
            onerror: (err: unknown) => {
              sendSafe({
                type: 'error',
                error: extractServerErrorMessage(err, 'Gemini Live stream error.'),
              });
            },
            onclose: (ev: { reason?: string } | undefined) => {
              sendSafe({
                type: 'closed',
                reason: ev?.reason || 'Live voice session ended.',
              });
              if (!closed && clientWs.readyState === WebSocket.OPEN) {
                clientWs.close();
              }
            },
          },
        })
        .then((session) => {
          activeSession = session;
          if (closed) {
            try {
              session.close();
            } catch {
              // ignore cleanup errors
            }
          }
          return session;
        })
        .catch((err: unknown) => {
          sendSafe({
            type: 'error',
            error: extractServerErrorMessage(err, 'Unable to connect to Gemini Live API.'),
          });
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.close(1011, 'Live connection failed');
          }
          throw err;
        });

      return sessionPromise;
    };

    clientWs.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'setup') {
        void connectLiveSession(msg)?.catch(() => {});
        return;
      }

      if (type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0 && msg.data.length < 512_000) {
        const promise = sessionPromise ?? connectLiveSession();
        void promise
          ?.then((session) => {
            if (!closed) {
              session.sendRealtimeInput({
                audio: {
                  data: msg.data as string,
                  mimeType: 'audio/pcm;rate=16000',
                },
              });
            }
          })
          .catch(() => {});
        return;
      }

      if (type === 'video' && typeof msg.data === 'string' && msg.data.length > 0 && msg.data.length < 2_000_000) {
        const promise = sessionPromise ?? connectLiveSession();
        void promise
          ?.then((session) => {
            if (!closed) {
              session.sendRealtimeInput({
                video: {
                  data: msg.data as string,
                  mimeType: 'image/jpeg',
                },
              });
            }
          })
          .catch(() => {});
      }
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (activeSession) {
        try {
          activeSession.close();
        } catch {
          // ignore
        }
        activeSession = null;
      } else if (sessionPromise) {
        void sessionPromise
          .then((s) => {
            try {
              s.close();
            } catch {
              // ignore
            }
          })
          .catch(() => {});
      }
    };

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`J.A.R.V.I.S. server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
