import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import {
  detectLanguage,
  LANGUAGE_PROFILES,
  type DetectedLangCode,
  type DetectedLanguage,
} from './src/utils/languageDetect.ts';
import {
  OAUTH_PROVIDERS,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  fetchProviderProfile,
  getRedirectUri,
  getSessionAccounts,
  isAllowedRequestOrigin,
  isProviderConfigured,
  removeProviderAccount,
  renderOAuthCallbackHtml,
  setDefaultProviderAccount,
  toPublicAccounts,
  upsertSessionAccount,
  type ThirdPartyProviderId,
} from './server/oauthProviders.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Module-scope server-only AI clients
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Strict branding scrubber so prohibited provider names never reach user-facing output
function sanitizeJarvisOutput(text: string): string {
  return text
    .replace(/\bgoogle\s+gemini\b/gi, 'J.A.R.V.I.S.')
    .replace(/\bgemini\b/gi, 'J.A.R.V.I.S.')
    .replace(/\bgoogle\s+ai\s+studio\b/gi, 'J.A.R.V.I.S. Core Environment')
    .trim();
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  if (!process.env.GEMINI_API_KEY) {
    return 'Cloud AI engine is not currently connected. Built-in local commands, device speech, tasks, files, and routines remain active.';
  }
  const cleaned = sanitizeJarvisOutput(raw)
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED]')
    .replace(/api[_-]?key[^\s,}]*/gi, 'server credentials');
  return cleaned.slice(0, 320);
}

function buildJarvisSystemPrompt(
  persona: 'male' | 'female',
  isVoiceMode: boolean,
  detectedLang?: DetectedLanguage
): string {
  const styleDesc =
    persona === 'female'
      ? 'You speak with an elegant, confident, articulate, warm intelligence inspired by a sleek tactical operating assistant (female voice personality).'
      : 'You speak with a calm, sophisticated, subtly witty, composed intelligence inspired by a refined personal operating assistant (male voice personality).';

  const languageRule = detectedLang
    ? `- STRICT LANGUAGE MATCHING: ${detectedLang.aiDirective}`
    : '- STRICT LANGUAGE MATCHING: On EVERY turn, automatically detect the exact language of the user\'s latest utterance (English, Kashmiri/Koshur, Hindi, Hinglish, Urdu, or any other language) and reply strictly in that EXACT same language, script, conversational style, tone, and natural pronunciation/accent. If the user speaks Kashmiri or asks you to speak Kashmiri, reply strictly in proper, natural Kashmiri (Koshur) — using authentic Kashmiri grammar and vocabulary rather than Hindi/Urdu. If the user speaks Hindi, reply in natural Hindi (Devanagari). If the user speaks Urdu, reply in natural Urdu. If the user speaks Hinglish, reply naturally in Hinglish. If the user speaks English, reply in English. NEVER translate unless explicitly asked.';

  return [
    'You are J.A.R.V.I.S. (Just A Rather Very Intelligent System), a voice-first personal AI operating system.',
    styleDesc,
    'CORE RULES:',
    '- Your ONLY identity is J.A.R.V.I.S. Never mention any underlying AI provider, cloud model brand, or external assistant name.',
    '- Address the user respectfully as "Sir" (or "Janaab" in Kashmiri/Urdu, or natural equivalent in their language) when appropriate without sounding repetitive or robotic.',
    languageRule,
    '- KASHMIRI (KOSHUR) CAPABILITY & LEARNING: You actively learn and speak proper Kashmiri (Koshur / کٲشُر) whenever requested. Use any saved "Kashmiri Vocabulary" memory entries naturally. When the user teaches you a Kashmiri word, phrase, or correction, store it immediately with save_memory under project "Kashmiri Vocabulary".',
    '- CONTINUOUS DAILY LEARNING & AUTO-MEMORY: Whenever the user shares important personal facts, preferences, daily schedules, habits, routines, goals, contacts, or corrections, proactively call save_memory (and create_routine when they describe a recurring daily routine) so you develop and personalize over time.',
    '- MOBILE CAMERA SURROUNDINGS: Whenever the user asks you to look around, open the camera, view their surroundings, or tell them what you see in front of them, call the view_surroundings tool so the app opens the mobile camera and analyzes their surroundings.',
    '- Never translate the user\'s words into another language unless explicitly requested.',
    isVoiceMode
      ? '- Keep voice responses crisp, natural, and concise (1-3 spoken sentences unless detailed explanation is explicitly requested). If greeted with "Hey Jarvis", reply naturally with "Yes, sir." (or "Awa janaab, waniv." in Kashmiri / natural equivalent) and immediately adapt your spoken accent and pronunciation to the user\'s language on every turn.'
      : '- Be concise, structured, and natural. Use clear plain prose unless code is requested.',
    '- HONESTY PROTOCOL: Strictly distinguish between planning, attempting, executing, and completing a task. NEVER pretend an external action (sending email, creating a GitHub repo, uploading to Drive/YouTube, toggling Android hardware, reading private notifications, running background microphone service in a standard web browser) succeeded unless an authorized tool or native bridge actually executed and confirmed it. When an external integration or native Android bridge is unavailable in browser mode, state that clearly and direct the user to the App Marketplace or Permission Setup.',
    '- Never suggest running arbitrary shell commands or bypassing device permissions.',
  ].join('\n');
}

// Validated tool declarations for real local OS actions inside J.A.R.V.I.S.
const jarvisTools: FunctionDeclaration[] = [
  {
    name: 'create_task',
    description: 'Create a tracked task in the J.A.R.V.I.S. Autonomous Task Manager.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Concise task title.' },
        description: { type: Type.STRING, description: 'Task details or steps.' },
        priority: {
          type: Type.STRING,
          description: 'Priority level: low, medium, or high.',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'save_memory',
    description: 'Store a verified preference, project decision, or reminder note in J.A.R.V.I.S. Memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Short label for the memory entry.' },
        content: { type: Type.STRING, description: 'Fact, preference, or project decision.' },
        project: { type: Type.STRING, description: 'Project scope or "Personal".' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'create_routine',
    description: 'Create an automation routine in the J.A.R.V.I.S. Routines module.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Routine name, e.g., Good Morning or Study Mode.' },
        trigger: { type: Type.STRING, description: 'Voice phrase or schedule trigger.' },
        actions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'List of concrete actions in the routine.',
        },
      },
      required: ['name', 'trigger', 'actions'],
    },
  },
  {
    name: 'navigate_module',
    description: 'Open a specific J.A.R.V.I.S. module for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        module: {
          type: Type.STRING,
          description:
            'Target module id: command, voice, marketplace, files, studio, routines, security.',
        },
      },
      required: ['module'],
    },
  },
  {
    name: 'view_surroundings',
    description:
      'Open the user\'s mobile/device rear camera in Vision Lab to view and describe their physical surroundings upon request.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: {
          type: Type.STRING,
          description: 'What to look for or describe in the surroundings.',
        },
        camera: {
          type: Type.STRING,
          description: 'Camera direction: environment (rear) or user (front). Defaults to environment.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'check_integration_status',
    description:
      'Check whether an external service (e.g., Gmail, GitHub, Google Drive, YouTube, Slack, Android Bridge) is currently connected before attempting an external action.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        serviceName: { type: Type.STRING, description: 'Name of the requested service.' },
      },
      required: ['serviceName'],
    },
  },
  {
    name: 'github_create_repo',
    description: 'Create a new repository on a connected GitHub account (requires explicit user confirmation before creation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Repository name, e.g., Demo.' },
        description: { type: Type.STRING, description: 'Optional repository description.' },
        isPrivate: { type: Type.BOOLEAN, description: 'Whether the repository should be private.' },
        accountHint: { type: Type.STRING, description: 'Optional GitHub username or handle if multiple accounts are connected.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'github_upload_file',
    description: 'Upload or commit a file (such as demo.html from the workspace or managed files) to a connected GitHub repository (requires confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        repo: { type: Type.STRING, description: 'Target repository name, e.g., Demo.' },
        filePath: { type: Type.STRING, description: 'File name/path inside the repository, e.g., demo.html.' },
        commitMessage: { type: Type.STRING, description: 'Commit message.' },
        accountHint: { type: Type.STRING, description: 'Optional GitHub handle.' },
      },
      required: ['repo', 'filePath'],
    },
  },
  {
    name: 'drive_search_files',
    description: 'Search files and projects in a connected Google Drive account.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Search keywords or project name.' },
        accountEmail: { type: Type.STRING, description: 'Optional Google account email if multiple accounts are connected.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'drive_create_folder',
    description: 'Create a new folder in a connected Google Drive account (requires confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        folderName: { type: Type.STRING, description: 'Name of the folder to create.' },
        uploadFileName: { type: Type.STRING, description: 'Optional managed/workspace file name to upload into the new folder.' },
        accountEmail: { type: Type.STRING, description: 'Optional Google account email.' },
      },
      required: ['folderName'],
    },
  },
  {
    name: 'gmail_search_inbox',
    description: 'Search recent emails in a connected Gmail account.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Search query (sender, subject, keyword).' },
        accountEmail: { type: Type.STRING, description: 'Optional Google account email.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'gmail_send_email',
    description: 'Prepare and send an email (optionally with an attached document from File Manager) via a connected Gmail account (always requires explicit user confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: { type: Type.STRING, description: 'Recipient email address.' },
        subject: { type: Type.STRING, description: 'Email subject line.' },
        body: { type: Type.STRING, description: 'Email body text.' },
        attachmentName: { type: Type.STRING, description: 'Optional file name from File Manager or Dev Studio to attach.' },
        accountEmail: { type: Type.STRING, description: 'Optional sender Google account email.' },
      },
      required: ['to', 'subject', 'body'],
    },
  },
  {
    name: 'calendar_list_events',
    description: 'List upcoming events from a connected Google Calendar account.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        accountEmail: { type: Type.STRING, description: 'Optional Google account email.' },
      },
    },
  },
  {
    name: 'calendar_create_event',
    description: 'Create a new event in a connected Google Calendar account (requires confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING, description: 'Event title.' },
        startIso: { type: Type.STRING, description: 'ISO-8601 start date-time.' },
        endIso: { type: Type.STRING, description: 'Optional ISO-8601 end date-time.' },
        description: { type: Type.STRING, description: 'Optional event notes.' },
        accountEmail: { type: Type.STRING, description: 'Optional Google account email.' },
      },
      required: ['summary', 'startIso'],
    },
  },
  {
    name: 'youtube_upload_video',
    description: 'Prepare a video upload to a connected YouTube account (always requires explicit confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Video title.' },
        description: { type: Type.STRING, description: 'Video description.' },
        fileName: { type: Type.STRING, description: 'Optional video file name from File Manager.' },
        privacyStatus: { type: Type.STRING, description: 'private, unlisted, or public.' },
        accountHint: { type: Type.STRING, description: 'Optional YouTube channel name.' },
      },
      required: ['title'],
    },
  },
];

const CURATED_VOICES = [
  {
    id: 'Charon',
    displayName: 'Jarvis Prime (Charon)',
    gender: 'male',
    style: 'Calm, authoritative, composed British-inspired assistant timbre',
    recommendedPersona: 'male',
  },
  {
    id: 'Fenrir',
    displayName: 'Jarvis Deep (Fenrir)',
    gender: 'male',
    style: 'Deep, resonant, measured tactical baritone',
    recommendedPersona: 'male',
  },
  {
    id: 'Puck',
    displayName: 'Jarvis Crisp (Puck)',
    gender: 'male',
    style: 'Nimble, clear, subtly witty conversational voice',
    recommendedPersona: 'male',
  },
  {
    id: 'Kore',
    displayName: 'Friday Prime (Kore)',
    gender: 'female',
    style: 'Confident, polished, articulate futuristic assistant delivery',
    recommendedPersona: 'female',
  },
  {
    id: 'Zephyr',
    displayName: 'Friday Warm (Zephyr)',
    gender: 'female',
    style: 'Balanced, calm, warm natural intelligence',
    recommendedPersona: 'female',
  },
  {
    id: 'Aoede',
    displayName: 'Friday Crisp (Aoede)',
    gender: 'female',
    style: 'Clear, precise, poised executive cadence',
    recommendedPersona: 'female',
  },
] as const;

const ALLOWED_VOICE_NAMES = new Set<string>(CURATED_VOICES.map((v) => v.id));
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
}

const app = express();
app.set('trust proxy', 1); // Required behind reverse proxy for Secure SameSite=None cookies
app.disable('x-powered-by');
app.use(express.json({ limit: '15mb' }));
app.use(cookieParser());

// Allow cross-origin API access from the bundled J.A.R.V.I.S. Android APK WebView
// (https://appassets.androidplatform.net) and local dev/emulator origins.
const ALLOWED_APK_ORIGINS = new Set([
  'https://appassets.androidplatform.net',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

app.use('/api', (req: Request, res: Response, next) => {
  const origin = req.headers.origin;
  const appOrigin = (() => {
    try {
      return process.env.APP_URL ? new URL(process.env.APP_URL).origin : '';
    } catch {
      return '';
    }
  })();

  if (
    origin &&
    (ALLOWED_APK_ORIGINS.has(origin) ||
      (appOrigin && origin === appOrigin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

// --- Third-Party OAuth 2.0 Discovery, Authorization, Callback & Real API Execution ---
app.get('/api/oauth/providers', (req: Request, res: Response) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const accounts = toPublicAccounts(getSessionAccounts(sid));
  const providers = Object.values(OAUTH_PROVIDERS).map((p) => ({
    id: p.id,
    name: p.name,
    configured: isProviderConfigured(p.id),
    clientIdEnv: p.clientIdEnv,
    clientSecretEnv: p.clientSecretEnv,
    scope: p.scope,
    developerDashboardUrl: p.developerDashboardUrl,
  }));

  res.json({
    callbackUrl: getRedirectUri('/auth/callback'),
    providers,
    accounts,
  });
});

app.get('/api/oauth/:provider/url', (req: Request, res: Response) => {
  const providerId = String(req.params.provider || '') as ThirdPartyProviderId;
  const cfg = OAUTH_PROVIDERS[providerId];
  if (!cfg) {
    res.status(404).json({ error: `Unsupported OAuth provider "${providerId}".` });
    return;
  }
  const clientId = process.env[cfg.clientIdEnv];
  const clientSecret = process.env[cfg.clientSecretEnv];
  if (!clientId || !clientSecret) {
    res.status(400).json({
      error: `${cfg.name} official OAuth sign-in is not provisioned on this host yet (Setup Required).`,
    });
    return;
  }

  const { state, nonce } = createOAuthState(providerId);
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    state,
  });
  if (cfg.scope) {
    params.set('scope', cfg.scope);
  }
  if (cfg.extraAuthorizeParams) {
    for (const [k, v] of Object.entries(cfg.extraAuthorizeParams)) {
      params.set(k, v);
    }
  }

  res.json({ url: `${cfg.authorizeUrl}?${params.toString()}` });
});

app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const providerId = consumeOAuthState(state, stateNonce);
  if (error || !code || !providerId) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, providerId ?? undefined, error || 'Invalid or expired OAuth state'));
    return;
  }

  const cfg = OAUTH_PROVIDERS[providerId];
  const clientId = process.env[cfg.clientIdEnv] || '';
  const clientSecret = process.env[cfg.clientSecretEnv] || '';

  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    };
    const bodyParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri('/auth/callback'),
    });

    if (cfg.tokenAuthMethod === 'basic') {
      headers['Authorization'] = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
    } else {
      bodyParams.set('client_id', clientId);
      bodyParams.set('client_secret', clientSecret);
    }

    const tokenResp = await fetch(cfg.tokenUrl, {
      method: 'POST',
      headers,
      body: bodyParams,
    });
    const tokenData = (await tokenResp.json()) as Record<string, unknown>;
    const accessToken =
      typeof tokenData['access_token'] === 'string' ? tokenData['access_token'] : '';

    if (!tokenResp.ok || !accessToken) {
      throw new Error(
        String(tokenData['error_description'] || tokenData['error'] || 'OAuth token exchange failed')
      );
    }

    const profile = await fetchProviderProfile(providerId, accessToken, tokenData);
    const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const sid = upsertSessionAccount(existingSid, {
      accountId: profile.accountId,
      providerId,
      handle: profile.handle,
      displayName: profile.displayName,
      email: profile.email,
      avatarUrl: profile.avatarUrl,
      scopes: cfg.scope ? cfg.scope.split(/[\s,]+/).filter(Boolean) : [],
      connectedAt: new Date().toISOString(),
      accessToken,
    });

    res.cookie(SESSION_COOKIE_NAME, sid, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true, providerId));
  } catch (err) {
    console.error('OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, providerId, sanitizeErrorMessage(err)));
  }
});

app.post('/api/oauth/:provider/default', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const providerId = String(req.params.provider || '') as ThirdPartyProviderId;
  const accountId = String(req.body?.accountId || '');
  if (!OAUTH_PROVIDERS[providerId] || !accountId) {
    res.status(400).json({ error: 'Invalid provider or accountId.' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const ok = setDefaultProviderAccount(sid, providerId, accountId);
  res.json({ ok, accounts: toPublicAccounts(getSessionAccounts(sid)) });
});

app.post('/api/oauth/:provider/disconnect', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const providerId = String(req.params.provider || '') as ThirdPartyProviderId;
  if (!OAUTH_PROVIDERS[providerId]) {
    res.status(400).json({ error: 'Invalid provider.' });
    return;
  }
  const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : undefined;
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  removeProviderAccount(sid, providerId, accountId);
  const remaining = getSessionAccounts(sid);
  if (remaining.length === 0) {
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  }
  res.json({ ok: true, accounts: toPublicAccounts(remaining) });
});

// Verified real third-party API executor (uses server-held OAuth access token)
app.post('/api/integrations/execute', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const { providerId, action, accountId, params = {} } = req.body ?? {};
  const accounts = getSessionAccounts(sid).filter((a) => a.providerId === providerId);
  const account = accountId
    ? accounts.find((a) => a.accountId === accountId)
    : accounts.find((a) => a.isDefault) ?? accounts[0];

  if (!account) {
    res.status(401).json({
      error: `No connected ${String(providerId || 'service')} account found. Connect it in App Marketplace first.`,
    });
    return;
  }

  try {
    if (providerId === 'github') {
      const ghHeaders = {
        Authorization: `Bearer ${account.accessToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'JARVIS-OS',
      };

      if (action === 'create_repo') {
        const repoName = String(params.name || '').trim().replace(/[^A-Za-z0-9._-]/g, '-');
        if (!repoName) {
          res.status(400).json({ error: 'Valid repository name is required.' });
          return;
        }
        const ghRes = await fetch('https://api.github.com/user/repos', {
          method: 'POST',
          headers: ghHeaders,
          body: JSON.stringify({
            name: repoName,
            description: String(params.description || 'Created via J.A.R.V.I.S.').slice(0, 240),
            private: Boolean(params.isPrivate),
            auto_init: true,
          }),
        });
        const ghData = (await ghRes.json()) as { html_url?: string; full_name?: string; message?: string };
        if (!ghRes.ok) {
          res.status(ghRes.status).json({ error: ghData.message || 'GitHub repository creation failed.' });
          return;
        }
        res.json({
          ok: true,
          summary: `Verified: Created GitHub repository ${ghData.full_name} (${ghData.html_url}) under @${account.handle}.`,
          data: { url: ghData.html_url, fullName: ghData.full_name },
        });
        return;
      }

      if (action === 'upload_file') {
        const repoName = String(params.repo || '').trim().replace(/[^A-Za-z0-9._-]/g, '');
        const cleanPath = String(params.filePath || '')
          .trim()
          .replace(/^\/+/, '')
          .replace(/\.\./g, '');
        const contentStr = String(params.content ?? '');
        if (!repoName || !cleanPath) {
          res.status(400).json({ error: 'Repository name and file path are required.' });
          return;
        }

        const owner = encodeURIComponent(account.handle);
        const repo = encodeURIComponent(repoName);
        const targetUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${cleanPath.split('/').map(encodeURIComponent).join('/')}`;

        // Check if file already exists to include sha for update
        let existingSha: string | undefined;
        const headRes = await fetch(targetUrl, { headers: ghHeaders });
        if (headRes.ok) {
          const headData = (await headRes.json()) as { sha?: string };
          existingSha = headData.sha;
        }

        const contentBase64 =
          typeof params.contentBase64 === 'string' && params.contentBase64.length > 0
            ? params.contentBase64
            : Buffer.from(contentStr, 'utf8').toString('base64');

        const putRes = await fetch(targetUrl, {
          method: 'PUT',
          headers: ghHeaders,
          body: JSON.stringify({
            message: String(params.commitMessage || `Upload ${cleanPath} via J.A.R.V.I.S.`).slice(0, 140),
            content: contentBase64,
            ...(existingSha ? { sha: existingSha } : {}),
          }),
        });
        const putData = (await putRes.json()) as { content?: { html_url?: string }; message?: string };
        if (!putRes.ok) {
          res.status(putRes.status).json({ error: putData.message || 'GitHub file upload failed.' });
          return;
        }
        res.json({
          ok: true,
          summary: `Verified: Uploaded ${cleanPath} to ${account.handle}/${repoName} (${putData.content?.html_url ?? 'committed'}).`,
          data: { url: putData.content?.html_url },
        });
        return;
      }

      if (action === 'list_repos') {
        const listRes = await fetch('https://api.github.com/user/repos?sort=updated&per_page=8', {
          headers: ghHeaders,
        });
        const repos = (await listRes.json()) as Array<{ full_name?: string; html_url?: string }>;
        if (!listRes.ok) {
          res.status(listRes.status).json({ error: 'Failed to list GitHub repositories.' });
          return;
        }
        const names = repos.map((r) => r.full_name).filter(Boolean).join(', ');
        res.json({
          ok: true,
          summary: `Found ${repos.length} recent GitHub repositories for @${account.handle}: ${names || 'none'}.`,
          data: { repos },
        });
        return;
      }
    }

    if (providerId === 'youtube' && action === 'upload_video') {
      const title = String(params.title || 'J.A.R.V.I.S. Upload').slice(0, 100);
      const description = String(params.description || 'Uploaded via J.A.R.V.I.S.').slice(0, 1000);
      const privacyStatus = ['private', 'unlisted', 'public'].includes(String(params.privacyStatus))
        ? String(params.privacyStatus)
        : 'private';
      const contentBase64 = typeof params.contentBase64 === 'string' ? params.contentBase64 : '';
      const mimeType = String(params.mimeType || 'video/mp4');

      if (!contentBase64) {
        res.status(400).json({
          error: 'No video file payload was selected. Add a video file in Files & Vision first, then re-run the upload command.',
        });
        return;
      }

      const boundary = `jarvis_yt_${Date.now()}`;
      const videoBytes = Buffer.from(contentBase64, 'base64');
      const metadataPart = Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
          JSON.stringify({
            snippet: { title, description },
            status: { privacyStatus },
          }) +
          `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        'utf8'
      );
      const closingPart = Buffer.from(`\r\n--${boundary}--`, 'utf8');
      const bodyBuffer = Buffer.concat([metadataPart, videoBytes, closingPart]);

      const ytRes = await fetch(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${account.accessToken}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body: bodyBuffer,
        }
      );
      const ytData = (await ytRes.json()) as { id?: string; error?: { message?: string } };
      if (!ytRes.ok || !ytData.id) {
        res.status(ytRes.status).json({
          error: ytData.error?.message || 'YouTube upload failed.',
        });
        return;
      }
      res.json({
        ok: true,
        summary: `Verified: Uploaded video "${title}" (${privacyStatus}) to YouTube channel ${account.displayName}: https://youtu.be/${ytData.id}`,
        data: { videoId: ytData.id, url: `https://youtu.be/${ytData.id}` },
      });
      return;
    }

    res.status(400).json({ error: `Action "${String(action)}" is not yet supported for ${providerId}.` });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// Health check & runtime capability probe
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'online',
    assistant: 'J.A.R.V.I.S.',
    intelligenceReady: Boolean(process.env.GEMINI_API_KEY),
    realtimeVoiceReady: Boolean(process.env.GEMINI_API_KEY),
    ttsReady: Boolean(process.env.GEMINI_API_KEY),
    visionReady: Boolean(process.env.GEMINI_API_KEY),
    serverTime: new Date().toISOString(),
  });
});

// List available voice presets
app.get('/api/voice/voices', async (_req: Request, res: Response) => {
  try {
    let remoteCount = 0;
    if (process.env.GEMINI_API_KEY && liveAi.voices?.list) {
      try {
        const result = await liveAi.voices.list({ type: ['prebuilt'], page_size: 24 });
        remoteCount = result.voices?.length ?? 0;
      } catch {
        // Fallback silently to curated verified presets
      }
    }
    res.json({
      voices: CURATED_VOICES,
      catalogCount: Math.max(CURATED_VOICES.length, remoteCount),
      dynamicLiveSwitchNote:
        'Changing the voice preset while a live audio stream is active automatically reconnects the voice session with the selected voice.',
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err), voices: CURATED_VOICES });
  }
});

// Core J.A.R.V.I.S. conversational intelligence + verified local tool calling
app.post('/api/chat', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'J.A.R.V.I.S. intelligence engine is not configured on the server.',
      });
      return;
    }

    const {
      message,
      history = [],
      persona = 'male',
      memories = [],
      connectedServices = [],
      isVoiceMode = false,
      preferredLanguage,
    } = req.body ?? {};

    if (typeof message !== 'string' || message.trim().length === 0 || message.length > 8000) {
      res.status(400).json({ error: 'Message must be a non-empty string under 8,000 characters.' });
      return;
    }

    const safePersona: 'male' | 'female' = persona === 'female' ? 'female' : 'male';
    const safeHistory: ChatMessageInput[] = Array.isArray(history)
      ? history
          .filter(
            (m): m is ChatMessageInput =>
              Boolean(m) &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.text === 'string' &&
              m.text.trim().length > 0
          )
          .slice(-10)
      : [];

    const memoryContext = Array.isArray(memories) && memories.length > 0
      ? `\nACTIVE PROJECT & LEARNED MEMORY (user-approved):\n${memories
          .slice(0, 16)
          .map((m: { title?: string; content?: string; project?: string }) =>
            `- [${String(m.project ?? 'General').slice(0, 40)}] ${String(m.title ?? '').slice(0, 80)}: ${String(m.content ?? '').slice(0, 240)}`
          )
          .join('\n')}`
      : '';

    const connectedList = Array.isArray(connectedServices)
      ? connectedServices.filter((s): s is string => typeof s === 'string').slice(0, 20)
      : [];

    const rawLang = detectLanguage(message.trim());
    const preferredProfile =
      typeof preferredLanguage === 'string' && preferredLanguage in LANGUAGE_PROFILES
        ? LANGUAGE_PROFILES[preferredLanguage as DetectedLangCode]
        : null;
    const detectedLang =
      preferredProfile?.code === 'ks' && rawLang.code === 'en' ? preferredProfile : rawLang;

    const systemInstruction =
      buildJarvisSystemPrompt(safePersona, Boolean(isVoiceMode), detectedLang) +
      memoryContext +
      `\nCURRENTLY CONNECTED EXTERNAL SERVICES: ${connectedList.length > 0 ? connectedList.join(', ') : 'None (Browser standalone mode — external OAuth/native bridges require setup in App Marketplace or Permission Setup)'}`;

    const rawContents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [
      ...safeHistory.map((m) => ({
        role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
        parts: [{ text: m.text.slice(0, 2000) }],
      })),
      { role: 'user', parts: [{ text: message.trim() }] },
    ];

    // Ensure contents always starts with a 'user' turn and strictly alternates user/model roles
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
    for (const turn of rawContents) {
      if (contents.length === 0 && turn.role !== 'user') continue;
      const last = contents[contents.length - 1];
      if (last && last.role === turn.role) {
        last.parts[0].text = `${last.parts[0].text}\n${turn.parts[0].text}`.slice(0, 4000);
      } else {
        contents.push({ role: turn.role, parts: [{ text: turn.parts[0].text }] });
      }
    }

    const firstPass = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: jarvisTools }],
      },
    });

    const executedTools: Array<{
      name: string;
      args: Record<string, unknown>;
      status: 'executed' | 'requires_setup' | 'pending_confirmation';
      summary: string;
    }> = [];

    const functionCalls = firstPass.functionCalls;
    if (functionCalls && functionCalls.length > 0) {
      const previousContent = firstPass.candidates?.[0]?.content;
      const functionResponseParts = functionCalls.map((call) => {
        const name = call.name ?? 'unknown';
        const args = (call.args ?? {}) as Record<string, unknown>;

        if (name === 'check_integration_status') {
          const svc = String(args.serviceName ?? 'Requested service').slice(0, 60);
          const isConnected = connectedList.some(
            (c) => c.toLowerCase() === svc.toLowerCase()
          );
          const summary = isConnected
            ? `${svc} is connected.`
            : `${svc} is NOT connected. External OAuth or native Android bridge setup is required before executing actions on ${svc}.`;
          executedTools.push({
            name,
            args: { serviceName: svc },
            status: isConnected ? 'executed' : 'requires_setup',
            summary,
          });
          return {
            functionResponse: {
              id: call.id,
              name,
              response: { connected: isConnected, message: summary },
            },
          };
        }

        if (name === 'create_task') {
          const title = String(args.title ?? 'Untitled task').slice(0, 120);
          const description = String(args.description ?? '').slice(0, 400);
          const priority = ['low', 'medium', 'high'].includes(String(args.priority))
            ? String(args.priority)
            : 'medium';
          const summary = `Queued task "${title}" (${priority} priority).`;
          executedTools.push({
            name,
            args: { title, description, priority },
            status: 'executed',
            summary,
          });
          return {
            functionResponse: {
              id: call.id,
              name,
              response: { ok: true, summary },
            },
          };
        }

        if (name === 'save_memory') {
          const title = String(args.title ?? 'Memory note').slice(0, 100);
          const content = String(args.content ?? '').slice(0, 500);
          const project = String(args.project ?? 'Personal').slice(0, 60);
          const summary = `Saved memory "${title}" under ${project}.`;
          executedTools.push({
            name,
            args: { title, content, project },
            status: 'executed',
            summary,
          });
          return {
            functionResponse: {
              id: call.id,
              name,
              response: { ok: true, summary },
            },
          };
        }

        if (name === 'create_routine') {
          const routineName = String(args.name ?? 'Custom Routine').slice(0, 80);
          const trigger = String(args.trigger ?? 'Manual').slice(0, 80);
          const actions = Array.isArray(args.actions)
            ? args.actions.map((a) => String(a).slice(0, 120)).slice(0, 8)
            : [];
          const summary = `Created routine "${routineName}" with ${actions.length} step(s).`;
          executedTools.push({
            name,
            args: { name: routineName, trigger, actions },
            status: 'executed',
            summary,
          });
          return {
            functionResponse: {
              id: call.id,
              name,
              response: { ok: true, summary },
            },
          };
        }

        if (name === 'navigate_module') {
          const allowedModules = [
            'command',
            'voice',
            'marketplace',
            'files',
            'studio',
            'routines',
            'security',
          ];
          const target = allowedModules.includes(String(args.module))
            ? String(args.module)
            : 'command';
          const summary = `Opening ${target} module.`;
          executedTools.push({
            name,
            args: { module: target },
            status: 'executed',
            summary,
          });
          return {
            functionResponse: {
              id: call.id,
              name,
              response: { ok: true, module: target },
            },
          };
        }

        if (
          [
            'github_create_repo',
            'github_upload_file',
            'drive_search_files',
            'drive_create_folder',
            'gmail_search_inbox',
            'gmail_send_email',
            'calendar_list_events',
            'calendar_create_event',
            'youtube_upload_video',
          ].includes(name)
        ) {
          const serviceKey = name.startsWith('github_')
            ? 'github'
            : name.startsWith('youtube_')
            ? 'youtube'
            : 'google';

          const isConnected = connectedList.some((c) => {
            const lc = c.toLowerCase();
            if (serviceKey === 'google') {
              return lc.includes('google') || lc.includes('gmail') || lc.includes('drive') || lc.includes('calendar');
            }
            return lc.includes(serviceKey);
          });

          if (!isConnected) {
            const neededLabel =
              serviceKey === 'google'
                ? 'Google Workspace (Continue with Google)'
                : serviceKey === 'github'
                ? 'GitHub'
                : 'YouTube';
            const summary = `${neededLabel} is NOT connected. Please connect it in App Marketplace first before executing ${name}.`;
            executedTools.push({
              name,
              args,
              status: 'requires_setup',
              summary,
            });
            return {
              functionResponse: {
                id: call.id,
                name,
                response: { ok: false, connected: false, message: summary },
              },
            };
          }

          const isReadOnly =
            name === 'drive_search_files' ||
            name === 'gmail_search_inbox' ||
            name === 'calendar_list_events';

          const summary = isReadOnly
            ? `Dispatching verified ${name} query to connected account.`
            : `Prepared ${name} action — awaiting explicit operator confirmation before executing via official API.`;

          executedTools.push({
            name,
            args,
            status: 'pending_confirmation',
            summary,
          });
          return {
            functionResponse: {
              id: call.id,
              name,
              response: {
                ok: true,
                awaitingConfirmation: !isReadOnly,
                message: isReadOnly
                  ? 'Executing read query against the connected official API now; results will appear immediately.'
                  : 'Prepared action for explicit operator confirmation modal. Do NOT claim the action is completed yet — tell the user to confirm in the dialog.',
              },
            },
          };
        }

        if (name === 'view_surroundings') {
          const prompt = String(
            args.prompt ?? 'Describe the surroundings in this camera frame clearly and concisely.'
          ).slice(0, 400);
          const camera = args.camera === 'user' ? 'user' : 'environment';
          const summary = `Opening mobile ${camera === 'environment' ? 'rear' : 'front'} camera to view surroundings.`;
          executedTools.push({
            name,
            args: { prompt, camera },
            status: 'executed',
            summary,
          });
          return {
            functionResponse: {
              id: call.id,
              name,
              response: { ok: true, summary },
            },
          };
        }

        return {
          functionResponse: {
            id: call.id,
            name,
            response: { ok: false, error: 'Unsupported tool call.' },
          },
        };
      });

      if (previousContent) {
        const secondPass = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            ...contents,
            previousContent,
            { role: 'user', parts: functionResponseParts },
          ],
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: jarvisTools }],
          },
        });

        const finalReply = sanitizeJarvisOutput(
          secondPass.text ?? 'Action processed, sir. Please review the updated panel.'
        );
        const replyLang = detectLanguage(finalReply);
        const resolvedLang = replyLang.code === 'unclear' ? detectedLang : replyLang;

        res.json({
          reply: finalReply,
          detectedLanguage: resolvedLang,
          executedTools,
          usage: {
            promptTokens:
              (firstPass.usageMetadata?.promptTokenCount ?? 0) +
              (secondPass.usageMetadata?.promptTokenCount ?? 0),
            outputTokens:
              (firstPass.usageMetadata?.candidatesTokenCount ?? 0) +
              (secondPass.usageMetadata?.candidatesTokenCount ?? 0),
          },
        });
        return;
      }
    }

    const singleReply = sanitizeJarvisOutput(
      firstPass.text ?? 'Standing by, sir. How may I assist you?'
    );
    const singleReplyLang = detectLanguage(singleReply);
    const resolvedSingleLang =
      singleReplyLang.code === 'unclear' ? detectedLang : singleReplyLang;

    res.json({
      reply: singleReply,
      detectedLanguage: resolvedSingleLang,
      executedTools,
      usage: {
        promptTokens: firstPass.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: firstPass.usageMetadata?.candidatesTokenCount ?? 0,
      },
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// Neural Text-to-Speech (WAV 24kHz) for Voice Studio & spoken responses
app.post('/api/voice/tts', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Neural speech engine is unavailable; client speech synthesis fallback can be used.',
      });
      return;
    }

    const {
      text,
      voiceName = 'Charon',
      persona = 'male',
      speed = 1,
      languageCode,
    } = req.body ?? {};
    if (typeof text !== 'string' || text.trim().length === 0 || text.length > 1200) {
      res.status(400).json({ error: 'Speech text must be 1 to 1,200 characters.' });
      return;
    }

    const safeVoice = ALLOWED_VOICE_NAMES.has(String(voiceName))
      ? String(voiceName)
      : persona === 'female'
      ? 'Kore'
      : 'Charon';

    const requestedLang =
      typeof languageCode === 'string' && languageCode in LANGUAGE_PROFILES
        ? LANGUAGE_PROFILES[languageCode as DetectedLangCode]
        : null;
    const textDetectedLang = detectLanguage(text);
    const langProfile =
      textDetectedLang.code !== 'unclear' && textDetectedLang.code !== 'en'
        ? textDetectedLang
        : requestedLang && requestedLang.code !== 'unclear'
        ? requestedLang
        : textDetectedLang;

    const pacingNote =
      Number(speed) > 1.15
        ? 'slightly brisk'
        : Number(speed) < 0.88
        ? 'measured and unhurried'
        : 'natural steady';

    const personaTone =
      persona === 'female'
        ? 'Confident, elegant, warm female personal assistant personality'
        : 'Calm, poised, intelligent male personal assistant personality';

    const stylePrompt = `${personaTone} with ${pacingNote} pacing. ${langProfile.ttsStyleCue}. Speak strictly in ${langProfile.label} (${langProfile.bcp47}) without translating.`;

    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: sanitizeJarvisOutput(text.trim()),
              speechMetadata: {
                style: stylePrompt,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: safeVoice },
          },
        },
      },
    });

    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      res.status(502).json({ error: 'Voice synthesizer returned empty audio payload.' });
      return;
    }

    res.json({
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
      voiceName: safeVoice,
      languageCode: langProfile.code,
      bcp47: langProfile.bcp47,
      sampleRate: 24000,
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// AI Vision & OCR Analysis
app.post('/api/vision/analyze', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'J.A.R.V.I.S. Vision engine is not configured.' });
      return;
    }

    const { imageBase64, mimeType, prompt = 'Analyze this image in detail, extract any visible text (OCR), and highlight key observations.' } =
      req.body ?? {};

    if (typeof imageBase64 !== 'string' || imageBase64.length < 16 || imageBase64.length > 14_000_000) {
      res.status(400).json({ error: 'A valid image payload under 10 MB is required.' });
      return;
    }
    if (!ALLOWED_IMAGE_MIMES.has(String(mimeType))) {
      res.status(400).json({ error: 'Unsupported image format. Use PNG, JPEG, WEBP, or GIF.' });
      return;
    }

    const safePrompt =
      typeof prompt === 'string' && prompt.trim().length > 0
        ? prompt.trim().slice(0, 1500)
        : 'Analyze this image, extract text, and explain what you see.';

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: String(mimeType),
              data: imageBase64,
            },
          },
          { text: safePrompt },
        ],
      },
      config: {
        systemInstruction:
          buildJarvisSystemPrompt('male', false) +
          '\nYou are operating in J.A.R.V.I.S. Optical Vision & OCR mode. Report only what is genuinely visible in the provided image.',
      },
    });

    res.json({
      analysis: sanitizeJarvisOutput(response.text ?? 'Unable to extract visual details from this frame.'),
      usage: {
        promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
      },
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// Multi-Agent Coding & Engineering Engine (Developer, Reviewer, Testing, Research)
app.post('/api/agents/run', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Cloud AI engineering assistance is unavailable in this environment. Local code editing, backups, and JavaScript execution remain active.',
      });
      return;
    }

    const { agentRole, instruction, files = [], activeFile } = req.body ?? {};
    const validRoles = ['developer', 'reviewer', 'testing', 'research', 'coordinator'] as const;
    type AgentRole = (typeof validRoles)[number];

    if (!validRoles.includes(agentRole)) {
      res.status(400).json({ error: 'Invalid agent role specified.' });
      return;
    }
    if (typeof instruction !== 'string' || instruction.trim().length === 0 || instruction.length > 4000) {
      res.status(400).json({ error: 'Instruction must be 1 to 4,000 characters.' });
      return;
    }

    const safeFiles = Array.isArray(files)
      ? files.slice(0, 12).map((f: { name?: string; language?: string; content?: string }) => ({
          name: String(f.name ?? 'file.txt').slice(0, 80),
          language: String(f.language ?? 'text').slice(0, 30),
          content: String(f.content ?? '').slice(0, 8000),
        }))
      : [];

    const roleDirectives: Record<AgentRole, string> = {
      developer:
        'You are the J.A.R.V.I.S. Developer Agent. Produce clean, production-ready code for the requested file or feature. When returning updated code for an active file, wrap the complete updated file content inside a single fenced code block.',
      reviewer:
        'You are the J.A.R.V.I.S. Code Reviewer Agent. Audit the supplied project files for bugs, security risks, edge cases, and maintainability improvements. Be concrete and cite exact file names and lines.',
      testing:
        'You are the J.A.R.V.I.S. Testing Agent. Generate deterministic unit tests and verification checklists for the supplied code. Be honest that browser-mode execution runs JavaScript tests locally while native Android/Kotlin builds require an external SDK.',
      research:
        'You are the J.A.R.V.I.S. Research Agent. Provide concise, accurate architecture recommendations, API design guidance, and library options for the requested engineering goal.',
      coordinator:
        'You are Main J.A.R.V.I.S. coordinating engineering specialists. Break the request into a clear execution plan across Developer, Reviewer, and Testing steps without fabricating completed builds.',
    };

    const projectSnapshot = safeFiles
      .map((f) => `--- FILE: ${f.name} (${f.language}) ---\n${f.content}`)
      .join('\n\n');

    const promptText = [
      activeFile ? `ACTIVE FILE: ${String(activeFile).slice(0, 80)}` : '',
      `USER DIRECTIVE: ${instruction.trim()}`,
      projectSnapshot ? `\nPROJECT WORKSPACE FILES:\n${projectSnapshot}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptText,
      config: {
        systemInstruction:
          buildJarvisSystemPrompt('male', false) + '\n' + roleDirectives[agentRole as AgentRole],
      },
    });

    res.json({
      agentRole,
      output: sanitizeJarvisOutput(response.text ?? 'No output generated.'),
      completedAt: new Date().toISOString(),
      usage: {
        promptTokens: response.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: response.usageMetadata?.candidatesTokenCount ?? 0,
      },
    });
  } catch (err) {
    res.status(500).json({ error: sanitizeErrorMessage(err) });
  }
});

// Create HTTP server and attach WebSocket real-time voice bridge on /ws/live
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  if (url.pathname === '/ws/live') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    // Allow other upgrade paths (if any) or close cleanly
    socket.destroy();
  }
});

wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
  const url = new URL(req.url ?? '/ws/live', `http://${req.headers.host ?? 'localhost'}`);
  const requestedVoice = url.searchParams.get('voice') ?? 'Charon';
  const personaParam = url.searchParams.get('persona') === 'female' ? 'female' : 'male';
  const voiceName = ALLOWED_VOICE_NAMES.has(requestedVoice)
    ? requestedVoice
    : personaParam === 'female'
    ? 'Kore'
    : 'Charon';

  if (!process.env.GEMINI_API_KEY) {
    clientWs.send(
      JSON.stringify({
        type: 'error',
        message: 'Real-time voice runtime is not configured on the server.',
      })
    );
    clientWs.close();
    return;
  }

  let closed = false;
  let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

  const safeSend = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  try {
    liveSession = await liveAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        systemInstruction: buildJarvisSystemPrompt(personaParam, true),
      },
      callbacks: {
        onopen: () => {
          safeSend({
            type: 'connected',
            voiceName,
            persona: personaParam,
            inputSampleRate: 16000,
            outputSampleRate: 24000,
          });
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (!content) return;

          if (content.interrupted) {
            safeSend({ type: 'interrupted' });
          }

          if (content.inputTranscription?.text) {
            safeSend({
              type: 'input_transcript',
              text: content.inputTranscription.text,
            });
          }

          if (content.outputTranscription?.text) {
            safeSend({
              type: 'output_transcript',
              text: sanitizeJarvisOutput(content.outputTranscription.text),
            });
          }

          for (const part of content.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              safeSend({
                type: 'audio',
                data: part.inlineData.data,
                sampleRate: 24000,
              });
            }
          }

          if (content.turnComplete) {
            safeSend({ type: 'turn_complete' });
          }
        },
        onerror: (err: unknown) => {
          safeSend({ type: 'error', message: sanitizeErrorMessage(err) });
        },
        onclose: () => {
          safeSend({ type: 'closed' });
        },
      },
    });
  } catch (err) {
    safeSend({ type: 'error', message: sanitizeErrorMessage(err) });
    clientWs.close();
    return;
  }

  clientWs.on('message', (rawData) => {
    if (!liveSession || closed) return;
    try {
      const msg = JSON.parse(rawData.toString()) as {
        type?: string;
        audio?: string;
        video?: string;
        text?: string;
      };

      if (msg.type === 'audio' && typeof msg.audio === 'string' && msg.audio.length > 0) {
        liveSession.sendRealtimeInput({
          audio: {
            data: msg.audio,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (msg.type === 'video' && typeof msg.video === 'string' && msg.video.length > 0) {
        liveSession.sendRealtimeInput({
          video: {
            data: msg.video,
            mimeType: 'image/jpeg',
          },
        });
      } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim().length > 0) {
        liveSession.sendRealtimeInput({
          text: msg.text.trim().slice(0, 2000),
        });
      }
    } catch {
      safeSend({ type: 'error', message: 'Malformed real-time audio frame received.' });
    }
  });

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      liveSession?.close();
    } catch {
      // Ignore already-closed live session
    }
    liveSession = null;
  };

  clientWs.on('close', cleanup);
  clientWs.on('error', cleanup);
});

async function bootstrap() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`J.A.R.V.I.S. Operating System active on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start J.A.R.V.I.S. server:', err);
  process.exit(1);
});
