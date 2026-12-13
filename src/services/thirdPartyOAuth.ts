import { getTrustedServerOrigins, resolveApiUrl } from '../utils/serverConfig';

export interface ThirdPartyProviderInfo {
  id: string;
  name: string;
  configured: boolean;
  clientIdEnv: string;
  clientSecretEnv: string;
  scope: string;
  developerDashboardUrl: string;
}

export interface ThirdPartyAccount {
  accountId: string;
  providerId: string;
  handle: string;
  displayName: string;
  email?: string;
  avatarUrl?: string;
  scopes: string[];
  connectedAt: string;
  isDefault: boolean;
}

export interface OAuthOverviewResponse {
  callbackUrl: string;
  providers: ThirdPartyProviderInfo[];
  accounts: ThirdPartyAccount[];
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return getTrustedServerOrigins().includes(origin);
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

export async function fetchOAuthOverview(): Promise<OAuthOverviewResponse> {
  const res = await fetch(resolveApiUrl('/api/oauth/providers'), { credentials: 'include' });
  const data = await parseJsonSafe<OAuthOverviewResponse>(res);
  if (!res.ok || !data) {
    throw new Error('Failed to load third-party OAuth provider status.');
  }
  return data;
}

export async function startThirdPartyOAuthPopup(
  providerId: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(resolveApiUrl(`/api/oauth/${encodeURIComponent(providerId)}/url`), {
    credentials: 'include',
  });
  const data = (await parseJsonSafe<{ url?: string; error?: string }>(res)) ?? {};
  if (!res.ok || !data.url) {
    return { ok: false, error: data.error || 'Provider OAuth is not configured on the server.' };
  }

  const popup = window.open(
    data.url,
    `jarvis_oauth_${providerId}`,
    'width=600,height=720,noopener=no'
  );
  if (!popup) {
    return {
      ok: false,
      error: 'Popup was blocked by the browser. Allow popups for this site and try again.',
    };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      window.clearInterval(pollTimer);
      resolve(result);
    };

    const onMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (event.source !== popup) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        finish({ ok: true });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        finish({ ok: false, error: String(event.data?.error || 'Authorization cancelled or failed.') });
      }
    };

    window.addEventListener('message', onMessage);

    const pollTimer = window.setInterval(async () => {
      if (!popup.closed) return;
      // Re-check status in case COOP severed window.opener
      try {
        const overview = await fetchOAuthOverview();
        const hasAccount = overview.accounts.some((a) => a.providerId === providerId);
        finish(
          hasAccount
            ? { ok: true }
            : { ok: false, error: 'Authorization window closed before completing sign-in.' }
        );
      } catch {
        finish({ ok: false, error: 'Authorization window closed.' });
      }
    }, 500);
  });
}

export async function switchThirdPartyDefaultAccount(
  providerId: string,
  accountId: string
): Promise<boolean> {
  const res = await fetch(resolveApiUrl(`/api/oauth/${encodeURIComponent(providerId)}/default`), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
  });
  return res.ok;
}

export async function disconnectThirdPartyAccount(
  providerId: string,
  accountId?: string
): Promise<boolean> {
  const res = await fetch(resolveApiUrl(`/api/oauth/${encodeURIComponent(providerId)}/disconnect`), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
  });
  return res.ok;
}

export async function executeThirdPartyAction(payload: {
  providerId: string;
  action: string;
  accountId?: string;
  params: Record<string, unknown>;
}): Promise<{ ok: boolean; summary: string; data?: Record<string, unknown>; error?: string }> {
  const res = await fetch(resolveApiUrl('/api/integrations/execute'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<{
    ok?: boolean;
    summary?: string;
    data?: Record<string, unknown>;
    error?: string;
  }>(res);
  if (!res.ok || !data) {
    const errMsg = data?.error || 'External API action failed.';
    return {
      ok: false,
      summary: errMsg,
      error: errMsg,
    };
  }
  return {
    ok: Boolean(data.ok),
    summary: data.summary ?? 'Action completed.',
    data: data.data,
    error: data.error,
  };
}
