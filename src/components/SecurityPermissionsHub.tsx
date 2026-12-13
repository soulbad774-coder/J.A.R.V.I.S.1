import React, { useState } from 'react';
import {
  ShieldCheck,
  OctagonAlert,
  Lock,
  KeyRound,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Activity,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { ActivityLogEntry, SecurityConfig } from '../types/jarvis';
import { ANDROID_CAPABILITIES } from '../utils/androidBridge';
import { generateSalt, hashPin } from '../services/storage';
import {
  clearCustomApiKey,
  formatVerificationSummary,
  getCustomApiKey,
  isNativeAndroidGeminiBridgeAvailable,
  maskApiKey,
  saveCustomApiKey,
  toDisplayString,
  validateApiKeyFormat,
  verifyGeminiApiKey,
  type VerifyKeyChecks,
} from '../utils/geminiClient';

interface SecurityPermissionsHubProps {
  security: SecurityConfig;
  activityLogs: ActivityLogEntry[];
  onUpdateSecurity: (next: SecurityConfig) => void;
  onEmergencyStop: () => void;
  onLogActivity: (action: string, detail: string, outcome: 'success' | 'blocked' | 'error' | 'info') => void;
}

export const SecurityPermissionsHub: React.FC<SecurityPermissionsHubProps> = ({
  security,
  activityLogs,
  onUpdateSecurity,
  onEmergencyStop,
  onLogActivity,
}) => {
  const [activeTab, setActiveTab] = useState<'security' | 'permissions'>('security');
  const isAndroidNativeBridge = isNativeAndroidGeminiBridgeAvailable();
  const [savedCustomKey, setSavedCustomKey] = useState<string>(() => getCustomApiKey());
  const [keyDraft, setKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [verifyingKey, setVerifyingKey] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
    checks?: VerifyKeyChecks;
  } | null>(null);
  const [newPin, setNewPin] = useState('');
  const [pinMessage, setPinMessage] = useState<string | null>(null);
  const [permStates, setPermStates] = useState<Record<string, { status: string; ok: boolean }>>({});

  const handleVerifyAndSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyFeedback(null);

    const formatCheck = validateApiKeyFormat(keyDraft);
    if (!formatCheck.ok) {
      setKeyFeedback({
        tone: 'error',
        text: formatCheck.error,
        checks: {
          format: { ok: false, detail: formatCheck.error },
          textModel: { ok: false, detail: 'Skipped' },
          liveVoice: { ok: false, detail: 'Skipped' },
        },
      });
      return;
    }

    setVerifyingKey(true);
    try {
      const result = await verifyGeminiApiKey(formatCheck.key);
      if (!result.ok || !result.verified) {
        const msg = toDisplayString(result.error, 'API key verification failed.');
        setKeyFeedback({
          tone: 'error',
          text: `Verification failed: ${msg}`,
          checks: result.checks,
        });
        onLogActivity('API Key Verification Failed', msg, 'error');
        return;
      }

      const saved = saveCustomApiKey(formatCheck.key);
      if (!saved.ok) {
        setKeyFeedback({ tone: 'error', text: saved.error });
        return;
      }
      setSavedCustomKey(saved.key);
      setKeyDraft('');
      const successMsg = formatVerificationSummary(result, `Custom key ${maskApiKey(saved.key)}`);
      setKeyFeedback({ tone: 'success', text: successMsg, checks: result.checks });
      onLogActivity('Custom API Key Verified', successMsg, 'success');
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleVerifyActiveKey = async () => {
    setKeyFeedback(null);
    setVerifyingKey(true);
    try {
      const result = await verifyGeminiApiKey();
      if (!result.ok || !result.verified) {
        const msg = toDisplayString(result.error, 'Active API key check failed.');
        setKeyFeedback({
          tone: 'error',
          text: `Check failed: ${msg}`,
          checks: result.checks,
        });
        onLogActivity('Active Key Check Failed', msg, 'error');
        return;
      }
      const sourceLabel = result.mode === 'custom' ? 'Custom key' : 'Default server key';
      const successMsg = formatVerificationSummary(result, sourceLabel);
      setKeyFeedback({ tone: 'success', text: successMsg, checks: result.checks });
      onLogActivity('Active Key Verified', successMsg, 'success');
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleResetToDefaultKey = () => {
    clearCustomApiKey();
    setSavedCustomKey('');
    setKeyDraft('');
    setKeyFeedback({
      tone: 'info',
      text: isAndroidNativeBridge
        ? 'Cleared saved API key from this device.'
        : 'Switched back to the built-in default server key.',
    });
    onLogActivity(
      'API Key Reset',
      isAndroidNativeBridge
        ? 'Cleared saved personal Gemini key on device'
        : 'Reverted to default server Gemini key',
      'info'
    );
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPin.trim();
    if (!/^\d{4,8}$/.test(cleaned)) {
      setPinMessage('PIN must be 4 to 8 digits.');
      return;
    }
    const salt = generateSalt();
    const hashed = await hashPin(cleaned, salt);
    onUpdateSecurity({ ...security, pinHash: hashed, pinSalt: salt });
    setNewPin('');
    setPinMessage('SHA-256 salted PIN saved. Use "Lock J.A.R.V.I.S." anytime.');
    onLogActivity('Security PIN Configured', 'Salted SHA-256 app lock enabled', 'success');
  };

  const handleClearPin = () => {
    onUpdateSecurity({ ...security, pinHash: null, pinSalt: null, isLocked: false });
    setPinMessage('PIN lock removed.');
    onLogActivity('Security PIN Removed', 'App lock disabled by operator', 'info');
  };

  const requestBrowserPermission = async (id: string) => {
    if (id === 'microphone') {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermStates((p) => ({
          ...p,
          [id]: { status: 'Unavailable in this browser environment.', ok: false },
        }));
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        setPermStates((p) => ({ ...p, [id]: { status: 'Granted by browser', ok: true } }));
        onLogActivity('Permission Granted', 'Browser Microphone confirmed', 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Denied';
        setPermStates((p) => ({
          ...p,
          [id]: { status: `Denied (${msg}). Enable in browser site settings.`, ok: false },
        }));
        onLogActivity('Permission Denied', `Microphone: ${msg}`, 'blocked');
      }
    } else if (id === 'camera') {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermStates((p) => ({
          ...p,
          [id]: { status: 'Unavailable in this browser environment.', ok: false },
        }));
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
        setPermStates((p) => ({ ...p, [id]: { status: 'Granted by browser', ok: true } }));
        onLogActivity('Permission Granted', 'Browser Camera confirmed', 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Denied';
        setPermStates((p) => ({
          ...p,
          [id]: { status: `Denied (${msg}). Enable in browser site settings.`, ok: false },
        }));
        onLogActivity('Permission Denied', `Camera: ${msg}`, 'blocked');
      }
    } else if (id === 'files') {
      if (window.JarvisAndroidBridge?.requestAllStartupPermissions) {
        window.JarvisAndroidBridge.requestAllStartupPermissions();
      }
      setPermStates((p) => ({
        ...p,
        [id]: {
          status: 'Active on demand via System File Picker (or Android Media permissions in APK).',
          ok: true,
        },
      }));
    } else if (id === 'location') {
      if (window.JarvisAndroidBridge?.requestAllStartupPermissions) {
        window.JarvisAndroidBridge.requestAllStartupPermissions();
        setPermStates((p) => ({
          ...p,
          [id]: { status: 'Requested via native Android runtime permissions dialog.', ok: true },
        }));
        onLogActivity('Permission Requested', 'Native Android Location runtime prompt triggered', 'info');
        return;
      }
      if (!navigator.geolocation) {
        setPermStates((p) => ({
          ...p,
          [id]: { status: 'Geolocation unavailable in this browser environment.', ok: false },
        }));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        () => {
          setPermStates((p) => ({ ...p, [id]: { status: 'Granted by browser', ok: true } }));
          onLogActivity('Permission Granted', 'Browser Location confirmed', 'success');
        },
        (err) => {
          const msg = err.message || 'Denied';
          setPermStates((p) => ({
            ...p,
            [id]: { status: `Denied (${msg}). Enable in browser site settings.`, ok: false },
          }));
          onLogActivity('Permission Denied', `Location: ${msg}`, 'blocked');
        },
        { timeout: 8000 }
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#080E1E] p-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Settings & Security Center
          </h2>
          <p className="text-xs text-slate-400">
            Configure PIN lock, hardware kill switches, privacy controls, and review permissions and activity logs.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Settings and Permissions view"
          className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#050811] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'security'}
            onClick={() => setActiveTab('security')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'security'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Settings & Security</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'permissions'}
            onClick={() => setActiveTab('permissions')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'permissions'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Permission Wizard</span>
          </button>
        </div>
      </div>

      {activeTab === 'security' ? (
        <div className="space-y-6">
          {/* Optional Personal Fallback API Key Card */}
          <section className="rounded-xl border border-sky-500/25 bg-[#080E1E] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-sky-400" />
                  <h3 className="font-display text-base font-semibold text-slate-100">
                    {isAndroidNativeBridge
                      ? 'Gemini API Key (Android Device)'
                      : 'Gemini API Key (Optional Fallback)'}
                  </h3>
                </div>
                <p className="text-xs text-slate-400">
                  {isAndroidNativeBridge
                    ? 'Paste your personal Gemini API key below—J.A.R.V.I.S. verifies it live over Android HTTPS before saving it on your device.'
                    : 'J.A.R.V.I.S. works out of the box using the default server key. If credits run out, paste your own Gemini API key below—we verify it live before saving.'}
                </p>
              </div>
              <span
                data-testid="settings-key-mode"
                className={`text-xs font-mono px-2.5 py-1 rounded-md border whitespace-nowrap ${
                  savedCustomKey
                    ? 'border-sky-500/35 bg-sky-500/10 text-sky-300'
                    : isAndroidNativeBridge
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                {savedCustomKey
                  ? 'Custom Key Active'
                  : isAndroidNativeBridge
                  ? 'Key Required (APK)'
                  : 'Server Default'}
              </span>
            </div>

            <form onSubmit={(e) => void handleVerifyAndSaveKey(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="jarvis-fallback-api-key-input"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Your Personal Gemini API Key
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      id="jarvis-fallback-api-key-input"
                      type={showKey ? 'text' : 'password'}
                      autoCapitalize="none"
                      autoCorrect="off"
                      autoComplete="off"
                      spellCheck={false}
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                      placeholder="Paste your API key here"
                      className="w-full rounded-lg border border-slate-700 bg-[#050811] pl-3.5 pr-10 py-2.5 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      onClick={() => setShowKey((prev) => !prev)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <button
                      type="submit"
                      disabled={verifyingKey}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {verifyingKey ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      <span>Verify & Save</span>
                    </button>

                    <button
                      type="button"
                      disabled={verifyingKey}
                      onClick={() => void handleVerifyActiveKey()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:border-sky-500/50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                      <span>Test Active Key</span>
                    </button>

                    {savedCustomKey && (
                      <button
                        type="button"
                        disabled={verifyingKey}
                        onClick={handleResetToDefaultKey}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{isAndroidNativeBridge ? 'Clear Key' : 'Use Server Key'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>
                  Active source:{' '}
                  <code className="font-mono text-sky-300">
                    {savedCustomKey
                      ? maskApiKey(savedCustomKey)
                      : isAndroidNativeBridge
                      ? 'Not configured yet'
                      : maskApiKey('')}
                  </code>
                </span>
                <span>
                  {isAndroidNativeBridge
                    ? 'Verified & executed via native Android HTTPS bridge'
                    : 'All requests still route through the J.A.R.V.I.S. server'}
                </span>
              </div>

              {keyFeedback && (
                <div
                  role="status"
                  data-testid="settings-key-feedback"
                  className={`text-xs rounded-lg border px-3 py-2.5 space-y-2 ${
                    keyFeedback.tone === 'success'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : keyFeedback.tone === 'error'
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                      : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {keyFeedback.tone === 'success' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : keyFeedback.tone === 'error' ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{toDisplayString(keyFeedback.text)}</span>
                  </div>
                  {keyFeedback.checks && (
                    <div
                      data-testid="settings-key-checks"
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-white/10 text-[11px] font-mono"
                    >
                      {(
                        [
                          { label: 'Format Check', item: keyFeedback.checks.format },
                          { label: 'Text & Vision', item: keyFeedback.checks.textModel },
                          { label: 'Live Voice', item: keyFeedback.checks.liveVoice },
                        ] as const
                      ).map(({ label, item }) => (
                        <div
                          key={label}
                          className="flex items-center justify-between gap-2 rounded bg-[#050811]/70 px-2.5 py-1.5"
                        >
                          <span className="text-slate-300">{label}</span>
                          <span className={item.ok ? 'text-emerald-400' : 'text-amber-300'}>
                            {item.ok
                              ? item.latencyMs
                                ? `PASS (${item.latencyMs}ms)`
                                : 'PASS'
                              : 'FAIL'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Emergency Stop + PIN Lock + Kill Switches */}
          <div className="lg:col-span-5 space-y-5">
            <section className="rounded-xl border border-rose-500/30 bg-[#0B0F1E] p-5 space-y-3">
              <div className="flex items-center gap-2 text-rose-300">
                <OctagonAlert className="h-5 w-5" />
                <h3 className="font-display text-base font-semibold">Emergency Stop</h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Immediately terminates live voice streaming, halts audio output, cancels active tasks, disables microphone/camera access, and activates Privacy Mode.
              </p>
              <button
                type="button"
                onClick={onEmergencyStop}
                className="w-full rounded-lg bg-rose-600 py-2.5 text-xs font-semibold text-white hover:bg-rose-500 transition-colors cursor-pointer"
              >
                Execute Emergency Stop
              </button>
            </section>

            <section className="rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-sky-400" />
                  <h3 className="font-display text-sm font-semibold text-slate-100">
                    PIN App Lock (Salted SHA-256)
                  </h3>
                </div>
                <span className="text-xs font-mono text-slate-400">
                  {security.pinHash ? 'PIN Active' : 'Not Set'}
                </span>
              </div>

              <form onSubmit={handleSetPin} className="flex gap-2">
                <label htmlFor="security-pin-input" className="sr-only">
                  Enter 4 to 8 digit security PIN
                </label>
                <input
                  id="security-pin-input"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="4–8 digit PIN"
                  className="flex-1 rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer whitespace-nowrap"
                >
                  Save PIN
                </button>
              </form>

              {security.pinHash && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSecurity({ ...security, isLocked: true })}
                    className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Lock J.A.R.V.I.S. Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearPin}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:text-rose-300 cursor-pointer"
                  >
                    Remove PIN
                  </button>
                </div>
              )}

              {pinMessage && <p className="text-xs text-sky-300">{pinMessage}</p>}
            </section>

            <section className="rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Hardware & Privacy Controls
              </h3>
              {(
                [
                  {
                    key: 'privacyMode',
                    label: 'Privacy Mode',
                    desc: 'Pause background wake monitoring and omit personal memory from AI prompts.',
                  },
                  {
                    key: 'microphoneAllowed',
                    label: 'Microphone Access',
                    desc: 'Allow on-demand live voice streaming and microphone diagnostics.',
                  },
                  {
                    key: 'cameraAllowed',
                    label: 'Camera Access',
                    desc: 'Allow on-demand frame capture inside Vision Lab.',
                  },
                  {
                    key: 'fileAccessAllowed',
                    label: 'File Picker Access',
                    desc: 'Allow importing selected local files into the File Manager.',
                  },
                  {
                    key: 'requireSensitiveConfirm',
                    label: 'Require Sensitive Action Confirmation',
                    desc: 'Enforce explicit approval before destructive or external operations.',
                  },
                ] as const
              ).map((ctrl) => (
                <label
                  key={ctrl.key}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#060B18] p-3 cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-medium text-slate-200">{ctrl.label}</div>
                    <div className="text-[11px] text-slate-400">{ctrl.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={security[ctrl.key]}
                    onChange={() =>
                      onUpdateSecurity({
                        ...security,
                        [ctrl.key]: !security[ctrl.key],
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-sky-400 cursor-pointer"
                  />
                </label>
              ))}
            </section>
          </div>

          {/* Activity & Audit Log */}
          <section className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#080E1E] p-5 flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-sky-400" />
                <h3 className="font-display text-base font-semibold text-slate-100">
                  Real-Time Security & Activity Audit Log
                </h3>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {activityLogs.length} events
              </span>
            </div>

            <div className="mt-4 flex-1 overflow-y-auto max-h-[540px]">
              {activityLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No recorded events yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Time</th>
                      <th className="py-2 px-2 font-medium">Action</th>
                      <th className="py-2 px-2 font-medium">Details</th>
                      <th className="py-2 pl-2 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {activityLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-900/40">
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {toDisplayString(log.timestamp)}
                        </td>
                        <td className="py-2.5 px-2 font-medium text-slate-200 whitespace-nowrap">
                          {toDisplayString(log.action)}
                        </td>
                        <td className="py-2.5 px-2 text-slate-400">
                          {toDisplayString(log.detail)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono capitalize whitespace-nowrap">
                          <span
                            className={
                              log.outcome === 'success'
                                ? 'text-emerald-400'
                                : log.outcome === 'error'
                                ? 'text-rose-400'
                                : log.outcome === 'blocked'
                                ? 'text-amber-400'
                                : 'text-sky-400'
                            }
                          >
                            {log.outcome}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
        </div>
      ) : (
        /* Permission Onboarding Wizard */
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-4 text-xs text-slate-300 leading-relaxed space-y-2">
            <p>
              J.A.R.V.I.S. explains why every permission is needed and its privacy impact before requesting access. Permissions are never silently assumed or bypassed.
            </p>
            <p className="text-sky-300/90">
              Android 15 Background &ldquo;Hey Jarvis&rdquo; Architecture: Web browsers pause microphone access when minimized or screen-locked. Inside the J.A.R.V.I.S. Android APK, the built-in Android 15 foreground microphone service, native File Picker, Android TTS, and SpeechRecognizer connect directly through <code className="font-mono text-sky-200">window.JarvisAndroidBridge</code>.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ANDROID_CAPABILITIES.map((cap) => {
              const state = permStates[cap.id];
              return (
                <article
                  key={cap.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-slate-100">
                          {cap.label}
                        </h3>
                        <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                          {cap.permissionName}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-medium whitespace-nowrap ${
                          cap.browserSupported ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {cap.browserSupported ? 'Browser Supported' : 'Native Android Only'}
                      </span>
                    </div>

                    <p className="mt-3 text-xs text-slate-300 leading-relaxed">{cap.explanation}</p>
                    <p className="mt-2 text-[11px] text-slate-400 leading-relaxed">
                      <strong className="text-slate-300">Privacy Note: </strong>
                      {cap.privacyImpact}
                    </p>
                  </div>

                  <div className="border-t border-slate-800/80 pt-3 flex flex-wrap items-center justify-between gap-2">
                    {cap.browserSupported ? (
                      <button
                        type="button"
                        onClick={() => requestBrowserPermission(cap.id)}
                        className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                      >
                        Verify / Request Permission
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500">
                        Available when compiled inside Native Android Shell
                      </span>
                    )}

                    {state && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs ${
                          state.ok ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {state.ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{state.status}</span>
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
