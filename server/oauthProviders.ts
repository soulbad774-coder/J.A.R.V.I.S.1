import crypto from 'node:crypto';

export type ThirdPartyProviderId =
  | 'github'
  | 'gitlab'
  | 'bitbucket'
  | 'youtube'
  | 'dropbox'
  | 'onedrive'
  | 'notion'
  | 'trello'
  | 'slack'
  | 'discord'
  | 'canva'
  | 'instagram'
  | 'facebook';

export interface OAuthProviderConfig {
  id: ThirdPartyProviderId;
  name: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  tokenAuthMethod: 'body' | 'basic';
  extraAuthorizeParams?: Record<string, string>;
  developerDashboardUrl: string;
}

export interface ConnectedProviderAccount {
  accountId: string;
  providerId: ThirdPartyProviderId;
  handle: string;
  displayName: string;
  email?: string;
  avatarUrl?: string;
  scopes: string[];
  connectedAt: string;
  isDefault: boolean;
  accessToken: string;
}

export interface PublicConnectedAccount {
  accountId: string;
  providerId: ThirdPartyProviderId;
  handle: string;
  displayName: string;
  email?: string;
  avatarUrl?: string;
  scopes: string[];
  connectedAt: string;
  isDefault: boolean;
}

export const OAUTH_PROVIDERS: Record<ThirdPartyProviderId, OAuthProviderConfig> = {
  github: {
    id: 'github',
    name: 'GitHub',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'repo read:user user:email',
    clientIdEnv: 'GITHUB_CLIENT_ID',
    clientSecretEnv: 'GITHUB_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    developerDashboardUrl: 'https://github.com/settings/developers',
  },
  gitlab: {
    id: 'gitlab',
    name: 'GitLab',
    authorizeUrl: 'https://gitlab.com/oauth/authorize',
    tokenUrl: 'https://gitlab.com/oauth/token',
    scope: 'api read_user',
    clientIdEnv: 'GITLAB_CLIENT_ID',
    clientSecretEnv: 'GITLAB_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    developerDashboardUrl: 'https://gitlab.com/-/user_settings/applications',
  },
  bitbucket: {
    id: 'bitbucket',
    name: 'Bitbucket',
    authorizeUrl: 'https://bitbucket.org/site/oauth2/authorize',
    tokenUrl: 'https://bitbucket.org/site/oauth2/access_token',
    scope: 'account repository repository:write',
    clientIdEnv: 'BITBUCKET_CLIENT_ID',
    clientSecretEnv: 'BITBUCKET_CLIENT_SECRET',
    tokenAuthMethod: 'basic',
    developerDashboardUrl: 'https://bitbucket.org/account/settings/app-passwords/',
  },
  youtube: {
    id: 'youtube',
    name: 'YouTube',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/userinfo.email',
    clientIdEnv: 'YOUTUBE_CLIENT_ID',
    clientSecretEnv: 'YOUTUBE_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    extraAuthorizeParams: {
      access_type: 'offline',
      prompt: 'select_account consent',
    },
    developerDashboardUrl: 'https://console.cloud.google.com/apis/credentials',
  },
  dropbox: {
    id: 'dropbox',
    name: 'Dropbox',
    authorizeUrl: 'https://www.dropbox.com/oauth2/authorize',
    tokenUrl: 'https://api.dropboxapi.com/oauth2/token',
    scope: 'files.content.read files.content.write account_info.read',
    clientIdEnv: 'DROPBOX_CLIENT_ID',
    clientSecretEnv: 'DROPBOX_CLIENT_SECRET',
    tokenAuthMethod: 'basic',
    extraAuthorizeParams: {
      token_access_type: 'offline',
    },
    developerDashboardUrl: 'https://www.dropbox.com/developers/apps',
  },
  onedrive: {
    id: 'onedrive',
    name: 'Microsoft OneDrive',
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'Files.ReadWrite User.Read offline_access',
    clientIdEnv: 'ONEDRIVE_CLIENT_ID',
    clientSecretEnv: 'ONEDRIVE_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    extraAuthorizeParams: {
      prompt: 'select_account',
    },
    developerDashboardUrl: 'https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  },
  notion: {
    id: 'notion',
    name: 'Notion',
    authorizeUrl: 'https://api.notion.com/v1/oauth/authorize',
    tokenUrl: 'https://api.notion.com/v1/oauth/token',
    scope: '',
    clientIdEnv: 'NOTION_CLIENT_ID',
    clientSecretEnv: 'NOTION_CLIENT_SECRET',
    tokenAuthMethod: 'basic',
    extraAuthorizeParams: {
      owner: 'user',
    },
    developerDashboardUrl: 'https://www.notion.so/profile/integrations',
  },
  trello: {
    id: 'trello',
    name: 'Trello',
    authorizeUrl: 'https://auth.atlassian.com/authorize',
    tokenUrl: 'https://auth.atlassian.com/oauth/token',
    scope: 'read:me',
    clientIdEnv: 'TRELLO_CLIENT_ID',
    clientSecretEnv: 'TRELLO_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    extraAuthorizeParams: {
      audience: 'api.atlassian.com',
      prompt: 'consent',
    },
    developerDashboardUrl: 'https://developer.atlassian.com/console/myapps/',
  },
  slack: {
    id: 'slack',
    name: 'Slack',
    authorizeUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scope: 'channels:read,chat:write,users:read',
    clientIdEnv: 'SLACK_CLIENT_ID',
    clientSecretEnv: 'SLACK_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    developerDashboardUrl: 'https://api.slack.com/apps',
  },
  discord: {
    id: 'discord',
    name: 'Discord',
    authorizeUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    scope: 'identify guilds email',
    clientIdEnv: 'DISCORD_CLIENT_ID',
    clientSecretEnv: 'DISCORD_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    extraAuthorizeParams: {
      prompt: 'consent',
    },
    developerDashboardUrl: 'https://discord.com/developers/applications',
  },
  canva: {
    id: 'canva',
    name: 'Canva',
    authorizeUrl: 'https://www.canva.com/api/oauth/authorize',
    tokenUrl: 'https://api.canva.com/rest/v1/oauth/token',
    scope: 'design:meta:read asset:read profile:read',
    clientIdEnv: 'CANVA_CLIENT_ID',
    clientSecretEnv: 'CANVA_CLIENT_SECRET',
    tokenAuthMethod: 'basic',
    developerDashboardUrl: 'https://www.canva.com/developers/',
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram',
    authorizeUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scope: 'instagram_basic,pages_show_list',
    clientIdEnv: 'META_CLIENT_ID',
    clientSecretEnv: 'META_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    developerDashboardUrl: 'https://developers.facebook.com/apps/',
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook',
    authorizeUrl: 'https://www.facebook.com/v21.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v21.0/oauth/access_token',
    scope: 'public_profile,pages_show_list',
    clientIdEnv: 'META_CLIENT_ID',
    clientSecretEnv: 'META_CLIENT_SECRET',
    tokenAuthMethod: 'body',
    developerDashboardUrl: 'https://developers.facebook.com/apps/',
  },
};

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 2000;

interface PendingStateEntry {
  providerId: ThirdPartyProviderId;
  nonceHash: string;
  expiresAt: number;
}

interface SessionRecord {
  accounts: ConnectedProviderAccount[];
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __jarvisOAuthPendingStates?: Map<string, PendingStateEntry>;
  __jarvisOAuthSessions?: Map<string, SessionRecord>;
};

const pendingStates = (globalStore.__jarvisOAuthPendingStates ??= new Map());
const sessions = (globalStore.__jarvisOAuthSessions ??= new Map());

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  const expected = getExpectedOrigin();
  if (originHeader === expected) return true;
  // Allow localhost dev verification when APP_URL is not overridden
  if (
    expected.startsWith('http://localhost:') &&
    (originHeader === 'http://localhost:3000' || originHeader === 'http://127.0.0.1:3000')
  ) {
    return true;
  }
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function isProviderConfigured(providerId: ThirdPartyProviderId): boolean {
  const cfg = OAUTH_PROVIDERS[providerId];
  return Boolean(process.env[cfg.clientIdEnv] && process.env[cfg.clientSecretEnv]);
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(providerId: ThirdPartyProviderId): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    providerId,
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): ThirdPartyProviderId | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return null;
  }
  return entry.providerId;
}

function pruneSessions() {
  const now = Date.now();
  for (const [key, rec] of sessions.entries()) {
    if (rec.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}

export function upsertSessionAccount(
  existingSessionId: string | undefined,
  account: Omit<ConnectedProviderAccount, 'isDefault'>
): string {
  pruneSessions();
  const sid = existingSessionId && sessions.has(existingSessionId)
    ? existingSessionId
    : crypto.randomBytes(32).toString('hex');

  const existing: ConnectedProviderAccount[] = sessions.get(sid)?.accounts ?? [];
  const hasSameProvider = existing.some((a: ConnectedProviderAccount) => a.providerId === account.providerId);
  const filtered = existing.filter(
    (a: ConnectedProviderAccount) => !(a.providerId === account.providerId && a.accountId === account.accountId)
  );
  const nextAccounts: ConnectedProviderAccount[] = [
    ...filtered,
    {
      ...account,
      isDefault:
        !hasSameProvider ||
        existing.some((a: ConnectedProviderAccount) => a.accountId === account.accountId && a.isDefault),
    },
  ];
  sessions.set(sid, { accounts: nextAccounts, expiresAt: Date.now() + SESSION_TTL_MS });
  return sid;
}

export function getSessionAccounts(sessionId: string | undefined): ConnectedProviderAccount[] {
  if (!sessionId) return [];
  const rec = sessions.get(sessionId);
  if (!rec) return [];
  if (rec.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return [];
  }
  return rec.accounts;
}

export function toPublicAccounts(accounts: ConnectedProviderAccount[]): PublicConnectedAccount[] {
  return accounts.map(({ accessToken: _secret, ...pub }) => pub);
}

export function setDefaultProviderAccount(
  sessionId: string | undefined,
  providerId: ThirdPartyProviderId,
  accountId: string
): boolean {
  if (!sessionId) return false;
  const rec = sessions.get(sessionId);
  if (!rec) return false;
  let found = false;
  rec.accounts = rec.accounts.map((a: ConnectedProviderAccount) => {
    if (a.providerId !== providerId) return a;
    if (a.accountId === accountId) {
      found = true;
      return { ...a, isDefault: true };
    }
    return { ...a, isDefault: false };
  });
  return found;
}

export function removeProviderAccount(
  sessionId: string | undefined,
  providerId: ThirdPartyProviderId,
  accountId?: string
): boolean {
  if (!sessionId) return false;
  const rec = sessions.get(sessionId);
  if (!rec) return false;
  const before = rec.accounts.length;
  rec.accounts = rec.accounts.filter((a: ConnectedProviderAccount) => {
    if (a.providerId !== providerId) return true;
    if (!accountId) return false;
    return a.accountId !== accountId;
  });
  // Ensure one remaining account for this provider is marked default
  const remainingForProvider = rec.accounts.filter(
    (a: ConnectedProviderAccount) => a.providerId === providerId
  );
  if (
    remainingForProvider.length > 0 &&
    !remainingForProvider.some((a: ConnectedProviderAccount) => a.isDefault)
  ) {
    remainingForProvider[0].isDefault = true;
  }
  return rec.accounts.length !== before;
}

export async function fetchProviderProfile(
  providerId: ThirdPartyProviderId,
  accessToken: string,
  tokenData: Record<string, unknown>
): Promise<{ accountId: string; handle: string; displayName: string; email?: string; avatarUrl?: string }> {
  try {
    if (providerId === 'github') {
      const resp = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'JARVIS-OS',
        },
      });
      if (resp.ok) {
        const u = (await resp.json()) as {
          id?: number;
          login?: string;
          name?: string;
          email?: string;
          avatar_url?: string;
        };
        return {
          accountId: String(u.id ?? u.login ?? Date.now()),
          handle: u.login ?? 'github-user',
          displayName: u.name || u.login || 'GitHub Account',
          email: u.email ?? undefined,
          avatarUrl: u.avatar_url ?? undefined,
        };
      }
    } else if (providerId === 'gitlab') {
      const resp = await fetch('https://gitlab.com/api/v4/user', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.ok) {
        const u = (await resp.json()) as { id?: number; username?: string; name?: string; email?: string; avatar_url?: string };
        return {
          accountId: String(u.id ?? Date.now()),
          handle: u.username ?? 'gitlab-user',
          displayName: u.name || u.username || 'GitLab Account',
          email: u.email,
          avatarUrl: u.avatar_url,
        };
      }
    } else if (providerId === 'youtube') {
      const resp = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          items?: Array<{ id?: string; snippet?: { title?: string; customUrl?: string; thumbnails?: { default?: { url?: string } } } }>;
        };
        const ch = data.items?.[0];
        if (ch) {
          return {
            accountId: String(ch.id ?? Date.now()),
            handle: ch.snippet?.customUrl || ch.snippet?.title || 'youtube-channel',
            displayName: ch.snippet?.title || 'YouTube Channel',
            avatarUrl: ch.snippet?.thumbnails?.default?.url,
          };
        }
      }
    } else if (providerId === 'discord') {
      const resp = await fetch('https://discord.com/api/users/@me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.ok) {
        const u = (await resp.json()) as { id?: string; username?: string; global_name?: string; email?: string };
        return {
          accountId: String(u.id ?? Date.now()),
          handle: u.username ?? 'discord-user',
          displayName: u.global_name || u.username || 'Discord Account',
          email: u.email,
        };
      }
    } else if (providerId === 'dropbox') {
      const resp = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.ok) {
        const u = (await resp.json()) as { account_id?: string; email?: string; name?: { display_name?: string } };
        return {
          accountId: String(u.account_id ?? Date.now()),
          handle: u.email ?? 'dropbox-user',
          displayName: u.name?.display_name || u.email || 'Dropbox Account',
          email: u.email,
        };
      }
    } else if (providerId === 'onedrive') {
      const resp = await fetch('https://graph.microsoft.com/v1.0/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.ok) {
        const u = (await resp.json()) as { id?: string; displayName?: string; userPrincipalName?: string; mail?: string };
        return {
          accountId: String(u.id ?? Date.now()),
          handle: u.mail || u.userPrincipalName || 'onedrive-user',
          displayName: u.displayName || 'OneDrive Account',
          email: u.mail || u.userPrincipalName,
        };
      }
    } else if (providerId === 'notion') {
      const workspaceName = String(tokenData['workspace_name'] ?? 'Notion Workspace');
      const workspaceId = String(tokenData['workspace_id'] ?? Date.now());
      return {
        accountId: workspaceId,
        handle: workspaceName,
        displayName: workspaceName,
      };
    } else if (providerId === 'slack') {
      const team = tokenData['team'] as { id?: string; name?: string } | undefined;
      return {
        accountId: String(team?.id ?? Date.now()),
        handle: team?.name ?? 'slack-workspace',
        displayName: team?.name ?? 'Slack Workspace',
      };
    }
  } catch {
    // Fall back to verified token metadata if profile lookup fails transiently
  }

  return {
    accountId: `${providerId}-${crypto.randomBytes(6).toString('hex')}`,
    handle: `${providerId}-connected`,
    displayName: `${OAUTH_PROVIDERS[providerId].name} Account`,
  };
}

export function renderOAuthCallbackHtml(
  success: boolean,
  providerId?: string,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', providerId: providerId ?? '' }
    : { type: 'OAUTH_AUTH_ERROR', providerId: providerId ?? '', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Account connected to J.A.R.V.I.S. This window will close automatically.'
    : 'Authorization could not be completed. You may close this window.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>J.A.R.V.I.S. Authorization</title></head>
  <body style="font-family:system-ui,sans-serif;background:#050811;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
