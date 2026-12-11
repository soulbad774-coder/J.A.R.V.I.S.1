import React, { useState, useMemo } from 'react';
import {
  Search,
  Plug,
  Puzzle,
  CheckCircle2,
  Lock,
  Smartphone,
  Info,
  X,
  Plus,
  LogOut,
  Settings2,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  MARKETPLACE_CATEGORIES,
  searchMarketplaceServices,
  searchPluginsByTask,
} from '../data/marketplaceCatalog';
import { MarketplaceCategory, MarketplaceService, PluginEntry } from '../types/jarvis';
import { GoogleConnectedAccount } from '../services/googleWorkspace';
import {
  OAuthOverviewResponse,
  ThirdPartyAccount,
  ThirdPartyProviderInfo,
  startThirdPartyOAuthPopup,
  switchThirdPartyDefaultAccount,
  disconnectThirdPartyAccount,
} from '../services/thirdPartyOAuth';

interface MarketplaceHubProps {
  googleAccounts: GoogleConnectedAccount[];
  oauthOverview: OAuthOverviewResponse | null;
  oauthLoading: boolean;
  onConnectGoogle: () => Promise<void>;
  onSetDefaultGoogle: (email: string) => void;
  onDisconnectGoogle: (email?: string) => Promise<void>;
  onRefreshOAuth: () => Promise<void>;
  onLogActivity: (action: string, detail: string, outcome: 'success' | 'blocked' | 'info') => void;
}

const SERVICE_MONOGRAMS: Record<string, string> = {
  gmail: 'GM',
  'google-drive': 'GD',
  'google-docs': 'DC',
  'google-sheets': 'SH',
  'google-calendar': 'CL',
  'google-contacts': 'CT',
  youtube: 'YT',
  github: 'GH',
  gitlab: 'GL',
  bitbucket: 'BB',
  dropbox: 'DB',
  onedrive: 'OD',
  notion: 'NT',
  trello: 'TR',
  slack: 'SL',
  discord: 'DS',
  whatsapp: 'WA',
  telegram: 'TG',
  canva: 'CV',
  instagram: 'IG',
  facebook: 'FB',
  'jarvis-local-os': 'JV',
  'android-native-bridge': 'AN',
};

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95Z"
      />
    </svg>
  );
}

export const MarketplaceHub: React.FC<MarketplaceHubProps> = ({
  googleAccounts,
  oauthOverview,
  oauthLoading,
  onConnectGoogle,
  onSetDefaultGoogle,
  onDisconnectGoogle,
  onRefreshOAuth,
  onLogActivity,
}) => {
  const [activeTab, setActiveTab] = useState<'apps' | 'plugins'>('apps');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | MarketplaceCategory>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'unconnected'>('all');
  const [selectedService, setSelectedService] = useState<MarketplaceService | null>(null);
  const [selectedPlugin, setSelectedPlugin] = useState<PluginEntry | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const providerMap = useMemo(() => {
    const map = new Map<string, ThirdPartyProviderInfo>();
    for (const p of oauthOverview?.providers ?? []) {
      map.set(p.id, p);
    }
    return map;
  }, [oauthOverview]);

  const accountsByProvider = useMemo(() => {
    const map = new Map<string, ThirdPartyAccount[]>();
    for (const acc of oauthOverview?.accounts ?? []) {
      const list = map.get(acc.providerId) ?? [];
      list.push(acc);
      map.set(acc.providerId, list);
    }
    return map;
  }, [oauthOverview]);

  const connectedServiceIds = useMemo(() => {
    const ids = new Set<string>(['jarvis-local-os']);
    if (googleAccounts.length > 0) {
      ids.add('gmail');
      ids.add('google-drive');
      ids.add('google-docs');
      ids.add('google-sheets');
      ids.add('google-calendar');
      ids.add('google-contacts');
    }
    for (const [providerId, list] of accountsByProvider.entries()) {
      if (list.length > 0) {
        ids.add(providerId);
      }
    }
    return ids;
  }, [googleAccounts, accountsByProvider]);

  const filteredServices = useMemo(
    () => searchMarketplaceServices(query, category, statusFilter, connectedServiceIds),
    [query, category, statusFilter, connectedServiceIds]
  );

  const connectedServices = useMemo(
    () => filteredServices.filter((s) => connectedServiceIds.has(s.id)),
    [filteredServices, connectedServiceIds]
  );

  const availableServices = useMemo(
    () => filteredServices.filter((s) => !connectedServiceIds.has(s.id)),
    [filteredServices, connectedServiceIds]
  );

  const filteredPlugins = useMemo(
    () => searchPluginsByTask(query, category),
    [query, category]
  );

  const callbackUrl =
    oauthOverview?.callbackUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback');

  const handleGoogleConnectClick = async () => {
    setConnectingId('google');
    setFeedbackBanner(null);
    try {
      await onConnectGoogle();
      setFeedbackBanner({
        tone: 'success',
        text: 'Google account connected via official Google Account Chooser. Gmail, Drive, Docs, Sheets, Calendar, and Contacts are now active.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setFeedbackBanner({ tone: 'error', text: msg });
    } finally {
      setConnectingId(null);
    }
  };

  const handleConnectService = async (svc: MarketplaceService) => {
    setFeedbackBanner(null);
    if (svc.isGoogleWorkspace) {
      await handleGoogleConnectClick();
      return;
    }

    if (svc.oauthProviderId) {
      const providerInfo = providerMap.get(svc.oauthProviderId);
      if (!providerInfo?.configured) {
        setSelectedService(svc);
        onLogActivity(
          'OAuth Setup Required',
          `${svc.name} requires ${providerInfo?.clientIdEnv || 'OAuth credentials'} in Settings > Secrets`,
          'info'
        );
        return;
      }

      setConnectingId(svc.id);
      const res = await startThirdPartyOAuthPopup(svc.oauthProviderId);
      setConnectingId(null);
      if (res.ok) {
        await onRefreshOAuth();
        setFeedbackBanner({
          tone: 'success',
          text: `${svc.name} authorized via official OAuth 2.0.`,
        });
        onLogActivity('Integration Connected', `${svc.name} authorized via official OAuth 2.0`, 'success');
      } else {
        setFeedbackBanner({
          tone: 'error',
          text: res.error || `${svc.name} authorization did not complete.`,
        });
        onLogActivity('Integration Auth Failed', `${svc.name}: ${res.error || 'Cancelled'}`, 'blocked');
      }
      return;
    }

    setSelectedService(svc);
  };

  const handleDisconnectService = async (svc: MarketplaceService, accountId?: string) => {
    setFeedbackBanner(null);
    if (svc.isGoogleWorkspace) {
      await onDisconnectGoogle(accountId);
      setFeedbackBanner({
        tone: 'info',
        text: accountId
          ? `Disconnected Google account ${accountId}.`
          : 'Disconnected Google Workspace session.',
      });
      return;
    }
    if (svc.oauthProviderId) {
      const ok = await disconnectThirdPartyAccount(svc.oauthProviderId, accountId);
      if (ok) {
        await onRefreshOAuth();
        setFeedbackBanner({
          tone: 'info',
          text: `Disconnected ${svc.name} account.`,
        });
        onLogActivity('Integration Disconnected', `${svc.name} account removed`, 'info');
      }
    }
  };

  const handleSwitchThirdPartyAccount = async (providerId: string, accountId: string) => {
    const ok = await switchThirdPartyDefaultAccount(providerId, accountId);
    if (ok) {
      await onRefreshOAuth();
      onLogActivity('Active Account Switched', `${providerId} default account updated`, 'info');
    }
  };

  const handleCopyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const renderServiceCard = (svc: MarketplaceService, isConnected: boolean) => {
    const monogram = SERVICE_MONOGRAMS[svc.id] ?? svc.name.slice(0, 2).toUpperCase();
    const providerInfo = svc.oauthProviderId ? providerMap.get(svc.oauthProviderId) : undefined;
    const linkedAccounts = svc.oauthProviderId
      ? accountsByProvider.get(svc.oauthProviderId) ?? []
      : [];
    const activeGoogle = googleAccounts.find((a) => a.isDefault) ?? googleAccounts[0];
    const isBusy = connectingId === svc.id || (svc.isGoogleWorkspace && connectingId === 'google');

    let liveStatusText = svc.statusLabel;
    let statusTone = 'text-amber-400';
    if (svc.status === 'available_local') {
      liveStatusText = 'Active Locally';
      statusTone = 'text-emerald-400';
    } else if (isConnected) {
      liveStatusText = svc.isGoogleWorkspace
        ? `Connected (${googleAccounts.length} Google account${googleAccounts.length > 1 ? 's' : ''})`
        : `Connected (${linkedAccounts.length} account${linkedAccounts.length > 1 ? 's' : ''})`;
      statusTone = 'text-emerald-400';
    } else if (svc.oauthProviderId) {
      if (providerInfo?.configured) {
        liveStatusText = 'Ready to Connect (OAuth 2.0)';
        statusTone = 'text-sky-400';
      } else {
        liveStatusText = 'OAuth Keys Needed';
        statusTone = 'text-amber-400';
      }
    } else if (svc.status === 'requires_android_bridge') {
      statusTone = 'text-sky-400';
    } else if (svc.status === 'not_configured') {
      statusTone = 'text-slate-400';
    }

    return (
      <article
        key={svc.id}
        data-testid={`service-card-${svc.id}`}
        className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
          isConnected
            ? 'border-emerald-500/35 bg-[#081224]'
            : 'border-slate-800 bg-[#080E1E] hover:border-slate-700'
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border font-display text-xs font-bold tracking-wider"
                style={{
                  borderColor: `${svc.brandAccent || '#38BDF8'}55`,
                  backgroundColor: `${svc.brandAccent || '#38BDF8'}18`,
                  color: svc.brandAccent || '#38BDF8',
                }}
                aria-hidden="true"
              >
                {monogram}
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-semibold text-slate-100 truncate">
                  {svc.name}
                </h3>
                <div className="mt-0.5 text-xs text-slate-400 truncate">
                  <span>{svc.category}</span>
                  <span aria-hidden="true"> · </span>
                  <span className={statusTone}>{liveStatusText}</span>
                </div>
              </div>
            </div>
            {isConnected ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-1" />
            ) : svc.status === 'requires_android_bridge' ? (
              <Smartphone className="h-4 w-4 shrink-0 text-sky-400 mt-1" />
            ) : (
              <Lock className="h-4 w-4 shrink-0 text-slate-500 mt-1" />
            )}
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-300">{svc.description}</p>

          {/* Active Account Selection when connected */}
          {isConnected && svc.isGoogleWorkspace && activeGoogle && (
            <div className="mt-3 rounded-lg border border-emerald-500/20 bg-[#050A17] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>Active Google Account</span>
                <span className="font-mono text-emerald-300 truncate">{activeGoogle.email}</span>
              </div>
              {googleAccounts.length > 1 && (
                <select
                  aria-label={`Select Google account for ${svc.name}`}
                  value={activeGoogle.email}
                  onChange={(e) => onSetDefaultGoogle(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#080E1E] px-2 py-1 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
                >
                  {googleAccounts.map((acc) => (
                    <option key={acc.email} value={acc.email}>
                      {acc.email} ({acc.displayName})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {isConnected && svc.oauthProviderId && linkedAccounts.length > 0 && (
            <div className="mt-3 rounded-lg border border-emerald-500/20 bg-[#050A17] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>Connected Account</span>
                <span className="font-mono text-emerald-300 truncate">
                  {linkedAccounts.find((a) => a.isDefault)?.handle || linkedAccounts[0].handle}
                </span>
              </div>
              {linkedAccounts.length > 1 && (
                <select
                  aria-label={`Select ${svc.name} account`}
                  value={
                    linkedAccounts.find((a) => a.isDefault)?.accountId ||
                    linkedAccounts[0].accountId
                  }
                  onChange={(e) =>
                    svc.oauthProviderId &&
                    void handleSwitchThirdPartyAccount(svc.oauthProviderId, e.target.value)
                  }
                  className="w-full rounded border border-slate-700 bg-[#080E1E] px-2 py-1 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
                >
                  {linkedAccounts.map((acc) => (
                    <option key={acc.accountId} value={acc.accountId}>
                      {acc.displayName} ({acc.handle})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="mt-3 border-t border-slate-800/80 pt-3 space-y-1.5 text-xs">
            <div className="text-slate-400">
              <span className="text-slate-300 font-medium">Capabilities: </span>
              {svc.actions.join(' · ')}
            </div>
            <div className="text-slate-500 font-mono text-[11px] truncate">
              Permissions: {svc.permissions.join(', ')}
            </div>
          </div>
        </div>

        {/* Per-App Actions: Connect / Disconnect / Permissions & Settings */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
          <div className="flex items-center gap-2">
            {svc.status === 'available_local' ? (
              <span className="text-xs font-medium text-emerald-400">Always Active</span>
            ) : isConnected ? (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleConnectService(svc)}
                  className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isBusy ? 'Opening...' : 'Add Account'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnectService(svc)}
                  className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                >
                  Disconnect
                </button>
              </>
            ) : svc.isGoogleWorkspace ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleConnectService(svc)}
                className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isBusy ? 'Opening Chooser...' : 'Connect with Google'}
              </button>
            ) : svc.oauthProviderId ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleConnectService(svc)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  providerInfo?.configured
                    ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                    : 'border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                }`}
              >
                {isBusy
                  ? 'Authorizing...'
                  : providerInfo?.configured
                  ? 'Connect'
                  : 'Configure OAuth'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSelectedService(svc)}
                className="rounded-lg bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
              >
                View Requirements
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSelectedService(svc)}
            aria-label={`Settings and permissions for ${svc.name}`}
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#050811] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:border-slate-600 hover:text-slate-100 cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>Permissions</span>
          </button>
        </div>
      </article>
    );
  };

  const selectedProviderInfo = selectedService?.oauthProviderId
    ? providerMap.get(selectedService.oauthProviderId)
    : undefined;

  return (
    <div className="space-y-6">
      {/* Official Continue with Google Multi-Account Hub */}
      <section
        data-testid="google-connect-panel"
        className="rounded-xl border border-sky-500/30 bg-[#080E1E] p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <GoogleMark />
              <h2 className="font-display text-lg font-semibold text-slate-100">
                Connect with Google Workspace
              </h2>
            </div>
            <p className="text-xs text-slate-400 max-w-2xl">
              Opens the official Google Account Chooser so you can pick from all Google accounts available on your device, connect multiple accounts simultaneously, switch active accounts, and automate Gmail, Google Drive, Docs, Sheets, Calendar, and Contacts by voice.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              data-testid="btn-continue-google"
              disabled={connectingId === 'google'}
              onClick={() => void handleGoogleConnectClick()}
              className="flex items-center gap-2.5 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100 transition-colors shadow-sm cursor-pointer disabled:opacity-60"
            >
              <GoogleMark />
              <span>
                {connectingId === 'google'
                  ? 'Opening Google Account Chooser...'
                  : googleAccounts.length > 0
                  ? 'Add Another Google Account'
                  : 'Continue with Google'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void onRefreshOAuth()}
              disabled={oauthLoading}
              aria-label="Refresh connected services"
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#050811] px-3 py-2.5 text-xs font-medium text-slate-300 hover:border-sky-400 hover:text-slate-100 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${oauthLoading ? 'animate-spin' : ''}`} />
              <span>Sync Status</span>
            </button>
          </div>
        </div>

        {/* Connected Google Accounts Multi-Account Manager */}
        {googleAccounts.length > 0 ? (
          <div className="border-t border-slate-800 pt-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-medium text-emerald-400 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5" />
                {googleAccounts.length} Google Account{googleAccounts.length > 1 ? 's' : ''} Connected (Gmail · Drive · Docs · Sheets · Calendar · Contacts)
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                Tokens held in memory only
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {googleAccounts.map((acc) => (
                <div
                  key={acc.email}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 ${
                    acc.isDefault
                      ? 'border-emerald-500/40 bg-emerald-500/5'
                      : 'border-slate-800 bg-[#050811]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-100 truncate">
                        {acc.displayName}
                      </span>
                      {acc.isDefault && (
                        <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                          Active Default
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-slate-400 truncate">{acc.email}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!acc.isDefault && (
                      <button
                        type="button"
                        onClick={() => onSetDefaultGoogle(acc.email)}
                        className="rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                      >
                        Use Active
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDisconnectGoogle(acc.email)}
                      aria-label={`Disconnect ${acc.email}`}
                      className="rounded border border-slate-700 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs text-slate-400">
            <span>
              No Google account connected yet. Google Sign-In grants access strictly to authorized Google Workspace APIs—never to unrelated third-party apps.
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              Multi-account chooser enabled
            </span>
          </div>
        )}
      </section>

      {feedbackBanner && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
            feedbackBanner.tone === 'success'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : feedbackBanner.tone === 'error'
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
              : 'border-sky-500/35 bg-sky-500/10 text-sky-200'
          }`}
        >
          <span>{feedbackBanner.text}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setFeedbackBanner(null)}
            className="p-1 hover:opacity-80 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search Bar & Filters */}
      <section className="rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-100">
              App & Plugin Marketplace
            </h2>
            <p className="text-xs text-slate-400">
              Each service uses its own official OAuth 2.0 flow and APIs. Unconnected services are always labeled honestly.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Marketplace view"
            className="flex items-center gap-1 rounded-lg bg-[#050811] p-1 border border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'apps'}
              onClick={() => setActiveTab('apps')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'apps'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Plug className="h-3.5 w-3.5" />
              <span>Apps ({MARKETPLACE_CATEGORIES.length - 1} Categories)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'plugins'}
              onClick={() => setActiveTab('plugins')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'plugins'
                  ? 'bg-sky-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Puzzle className="h-3.5 w-3.5" />
              <span>Search Plugins</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <label htmlFor="marketplace-search" className="sr-only">
              Search apps, plugins, categories, or tasks
            </label>
            <input
              id="marketplace-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search GitHub, Drive, Gmail, Dropbox, Notion, Slack, Canva, Instagram, or tasks like "Send email"...'
              className="w-full rounded-lg border border-slate-700 bg-[#050811] pl-10 pr-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="marketplace-category" className="sr-only">
              Category filter
            </label>
            <select
              id="marketplace-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as 'All' | MarketplaceCategory)}
              className="flex-1 min-w-[140px] rounded-lg border border-slate-700 bg-[#050811] px-3 py-2.5 text-sm text-slate-200 focus:border-sky-400 focus:outline-none"
            >
              {MARKETPLACE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            {activeTab === 'apps' && (
              <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#050811] p-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'active', label: 'Connected' },
                    { id: 'unconnected', label: 'Available' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStatusFilter(item.id)}
                    className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      statusFilter === item.id
                        ? 'bg-slate-800 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Apps Directory: Explicitly separated Connected Apps & Available Apps */}
      {activeTab === 'apps' ? (
        filteredServices.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-10 text-center">
            <p className="text-sm font-medium text-slate-200">
              No matching services found for &ldquo;{query}&rdquo;.
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Try searching &ldquo;GitHub&rdquo;, &ldquo;Drive&rdquo;, &ldquo;Send email&rdquo;, &ldquo;Slack&rdquo;, or switch to Search Plugins.
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {connectedServices.length > 0 && (
              <section data-testid="connected-apps-section" className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Connected Apps ({connectedServices.length})</span>
                  </h3>
                  <span className="text-xs text-slate-400">
                    Authorized for voice automation with confirmation
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {connectedServices.map((svc) => renderServiceCard(svc, true))}
                </div>
              </section>
            )}

            {availableServices.length > 0 && (
              <section data-testid="available-apps-section" className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                    <Plus className="h-4 w-4 text-sky-400" />
                    <span>Available Apps ({availableServices.length})</span>
                  </h3>
                  <span className="text-xs text-slate-400">
                    Official OAuth 2.0 & platform integrations
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {availableServices.map((svc) => renderServiceCard(svc, false))}
                </div>
              </section>
            )}
          </div>
        )
      ) : (
        /* Plugin Task Search Directory */
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-400 px-1">
            <span>
              Showing <strong className="text-slate-200 font-mono">{filteredPlugins.length}</strong> discoverable plugin
              {filteredPlugins.length === 1 ? '' : 's'}
              {query ? ` matching "${query}"` : ''}
            </span>
            <span>Search by goal: &ldquo;Send email&rdquo;, &ldquo;GitHub&rdquo;, &ldquo;Upload photos&rdquo;, &ldquo;OCR&rdquo;</span>
          </div>

          {filteredPlugins.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-10 text-center">
              <p className="text-sm text-slate-200">
                No verified plugin matches &ldquo;{query}&rdquo;.
              </p>
              <p className="mt-1 text-xs text-slate-400">
                J.A.R.V.I.S. only displays real, honestly scoped plugins and never fabricates third-party connectors.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredPlugins.map((plugin) => (
                <article
                  key={plugin.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#080E1E] p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-100">
                          {plugin.name}
                        </h3>
                        <div className="mt-0.5 text-xs text-slate-400">
                          <span>{plugin.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-sky-400">{plugin.statusLabel}</span>
                        </div>
                      </div>
                      <Info className="h-4 w-4 shrink-0 text-slate-500 mt-1" />
                    </div>

                    <p className="mt-3 text-xs leading-relaxed text-slate-300">
                      {plugin.description}
                    </p>

                    <div className="mt-3 space-y-1 text-xs text-slate-400">
                      <div>
                        <strong className="text-slate-300">Supported actions: </strong>
                        {plugin.supportedActions.join(' · ')}
                      </div>
                      <div>
                        <strong className="text-slate-300">Required permissions: </strong>
                        {plugin.requiredPermissions.join(', ')}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
                    <p className="text-xs text-slate-400 line-clamp-2">{plugin.providerNote}</p>
                    <button
                      type="button"
                      onClick={() => setSelectedPlugin(plugin)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Details
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Integration Permissions, Account & Official OAuth Setup Modal */}
      {(selectedService || selectedPlugin) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="integration-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0A1122] p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="integration-modal-title"
                  className="font-display text-lg font-semibold text-slate-100"
                >
                  {selectedService ? selectedService.name : selectedPlugin?.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {selectedService
                    ? `${selectedService.category} · ${selectedService.authMethod}`
                    : `${selectedPlugin?.category} · ${selectedPlugin?.statusLabel}`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close integration details"
                onClick={() => {
                  setSelectedService(null);
                  setSelectedPlugin(null);
                }}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selectedService && (
              <div className="space-y-3 text-sm text-slate-300">
                <p className="text-xs leading-relaxed">{selectedService.description}</p>

                <div className="rounded-lg border border-slate-800 bg-[#060B18] p-3.5 space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-200">Official Auth Flow: </span>
                    <span className="text-slate-300">{selectedService.authMethod}</span>
                  </div>
                  <div className="font-mono text-slate-400">
                    Scopes: {selectedService.permissions.join(', ')}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-200">Supported Voice Actions: </span>
                    <span className="text-slate-300">{selectedService.actions.join(', ')}</span>
                  </div>
                </div>

                {/* Official Third-Party OAuth Credentials Setup Guide (Secrets live on Server Only) */}
                {selectedProviderInfo && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-200">
                        {selectedProviderInfo.configured
                          ? 'Server OAuth Credentials Ready'
                          : 'Official OAuth App Setup Required'}
                      </span>
                      <a
                        href={selectedProviderInfo.developerDashboardUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                      >
                        <span>Developer Console</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    {!selectedProviderInfo.configured && (
                      <p className="text-slate-300">
                        For security, OAuth client secrets are never entered in the browser. Add{' '}
                        <code className="font-mono text-sky-300">
                          {selectedProviderInfo.clientIdEnv}
                        </code>{' '}
                        and{' '}
                        <code className="font-mono text-sky-300">
                          {selectedProviderInfo.clientSecretEnv}
                        </code>{' '}
                        in <strong className="text-slate-100">Settings &gt; Secrets</strong>, then register this Authorized Redirect URI in {selectedService.name}:
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-[#050811] px-2.5 py-2">
                      <code className="font-mono text-[11px] text-sky-300 break-all">
                        {callbackUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyCallback()}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:border-sky-400 shrink-0 cursor-pointer"
                      >
                        {copiedCallback ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {!selectedProviderInfo && !selectedService.isGoogleWorkspace && (
                  <div className="rounded-lg border border-slate-800 bg-[#060B18] p-3.5 text-xs text-amber-300">
                    {selectedService.missingRequirement}
                  </div>
                )}

                <p className="text-[11px] text-slate-400">
                  Security Guarantee: Google Sign-In never authenticates unrelated third-party services. Every integration requires its own official consent flow, and destructive or outbound actions always require explicit operator confirmation.
                </p>
              </div>
            )}

            {selectedPlugin && (
              <div className="space-y-3 text-sm text-slate-300">
                <p className="text-xs leading-relaxed">{selectedPlugin.description}</p>
                <div className="rounded-lg border border-slate-800 bg-[#060B18] p-3.5 space-y-2 text-xs">
                  <div>
                    <span className="font-semibold text-slate-200">Status Note: </span>
                    <span className="text-amber-300">{selectedPlugin.providerNote}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-200">Actions: </span>
                    {selectedPlugin.supportedActions.join(', ')}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-200">Required Permissions: </span>
                    {selectedPlugin.requiredPermissions.join(', ')}
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              {selectedService?.isGoogleWorkspace && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedService(null);
                    void handleGoogleConnectClick();
                  }}
                  className="rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-100 cursor-pointer"
                >
                  Continue with Google
                </button>
              )}
              {selectedService?.oauthProviderId && selectedProviderInfo?.configured && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedService;
                    setSelectedService(null);
                    void handleConnectService(target);
                  }}
                  className="rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
                >
                  Connect {selectedService.name}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedService(null);
                  setSelectedPlugin(null);
                }}
                className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
