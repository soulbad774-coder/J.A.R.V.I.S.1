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
} from 'lucide-react';
import { ActivityLogEntry, SecurityConfig } from '../types/jarvis';
import { ANDROID_CAPABILITIES } from '../utils/androidBridge';
import { generateSalt, hashPin } from '../services/storage';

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
  const [newPin, setNewPin] = useState('');
  const [pinMessage, setPinMessage] = useState<string | null>(null);
  const [permStates, setPermStates] = useState<Record<string, { status: string; ok: boolean }>>({});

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
      setPermStates((p) => ({
        ...p,
        [id]: {
          status: 'Active on demand via System File Picker (no broad disk permission requested).',
          ok: true,
        },
      }));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#080E1E] p-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Security Center & Transparent Permission Onboarding
          </h2>
          <p className="text-xs text-slate-400">
            Zero hardcoded secrets, server-side AI credentials, hardware kill switches, and honest browser vs. Android permission boundaries.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Security and Permissions view"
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
            <span>Security Center</span>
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
                          {log.timestamp}
                        </td>
                        <td className="py-2.5 px-2 font-medium text-slate-200 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-2 text-slate-400">{log.detail}</td>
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
      ) : (
        /* Permission Onboarding Wizard */
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-4 text-xs text-slate-300 leading-relaxed space-y-2">
            <p>
              J.A.R.V.I.S. explains why every permission is needed and its privacy impact before requesting access. Permissions are never silently assumed or bypassed.
            </p>
            <p className="text-sky-300/90">
              Android 15 Background "Hey Jarvis" Architecture: Web browsers pause microphone access when minimized or screen-locked. Native Android foreground microphone service source files (<code className="font-mono text-sky-200">android-native/AndroidManifest.xml</code>, <code className="font-mono text-sky-200">android-native/JarvisWakeWordService.kt</code>, <code className="font-mono text-sky-200">android-native/JarvisWebBridge.kt</code>) are included and wire directly into <code className="font-mono text-sky-200">window.JarvisAndroidBridge</code> once compiled into an Android APK.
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
