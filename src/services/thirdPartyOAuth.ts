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
  return typeof window !== 'undefined' && origin === window.location.origin;
}

export async function fetchOAuthOverview(): Promise<OAuthOverviewResponse> {
  return {
    callbackUrl: '',
    providers: [],
    accounts: [],
  };
}

export async function startThirdPartyOAuthPopup(
  _providerId: string
): Promise<{ ok: boolean; error?: string }> {
  return {
    ok: false,
    error: 'Third-party OAuth providers are not provisioned on this deployment.',
  };
}

export async function switchThirdPartyDefaultAccount(
  _providerId: string,
  _accountId: string
): Promise<boolean> {
  return false;
}

export async function disconnectThirdPartyAccount(
  _providerId: string,
  _accountId?: string
): Promise<boolean> {
  return false;
}

export async function executeThirdPartyAction(_payload: {
  providerId: string;
  action: string;
  accountId?: string;
  params: Record<string, unknown>;
}): Promise<{ ok: boolean; summary: string; data?: Record<string, unknown>; error?: string }> {
  const errMsg = 'External third-party OAuth actions are not provisioned on this deployment.';
  return {
    ok: false,
    summary: errMsg,
    error: errMsg,
  };
}
