import React, { useState, useRef, useEffect } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Radio,
  ShieldAlert,
  Cpu,
  BatteryCharging,
  Wifi,
  WifiOff,
  Bell,
} from 'lucide-react';
import { ArcReactor } from './ArcReactor';
import {
  AssistantState,
  ChatMessage,
  ModuleId,
  ProactiveConfig,
  TaskItem,
  UsageMetrics,
  VoiceSettings,
} from '../types/jarvis';
import {
  DeviceEnvironmentSnapshot,
  NativeWakeServiceStatus,
} from '../utils/androidBridge';
import { WakeWordDiagnostics } from '../services/wakeWordEngine';
import { toDisplayString } from '../utils/geminiClient';

interface CommandHubProps {
  assistantState: AssistantState;
  audioLevel: number;
  liveConnected: boolean;
  liveStatusDetail: string;
  wakeWordActive: boolean;
  handsFreeListening: boolean;
  nativeWakeStatus: NativeWakeServiceStatus;
  wakeDiagnostics: WakeWordDiagnostics;
  activeLanguageLabel: string;
  messages: ChatMessage[];
  tasks: TaskItem[];
  voiceSettings: VoiceSettings;
  proactive: ProactiveConfig;
  usage: UsageMetrics;
  deviceEnv: DeviceEnvironmentSnapshot;
  serverHealthy: boolean | null;
  microphoneAllowed: boolean;
  onToggleLiveVoice: () => void;
  onToggleWakeWord: () => void;
  onSendCommand: (text: string, source?: 'text' | 'voice') => void;
  onUpdateProactive: (next: ProactiveConfig) => void;
  onNavigate: (module: ModuleId) => void;
}

const QUICK_COMMANDS = [
  'Speak in Kashmiri',
  'Look around',
  'What is the time?',
  'Create a task to review daily priorities',
  'Open Voice Studio',
];

export const CommandHub: React.FC<CommandHubProps> = ({
  assistantState,
  audioLevel,
  liveConnected,
  liveStatusDetail,
  wakeWordActive,
  handsFreeListening,
  nativeWakeStatus,
  wakeDiagnostics,
  activeLanguageLabel,
  messages,
  tasks,
  voiceSettings,
  proactive,
  usage,
  deviceEnv,
  serverHealthy,
  microphoneAllowed,
  onToggleLiveVoice,
  onToggleWakeWord,
  onSendCommand,
  onUpdateProactive,
  onNavigate,
}) => {
  const [input, setInput] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll ONLY the chat messages container — never scroll the outer page or window
  useEffect(() => {
    const container = chatScrollRef.current;
    if (container) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [messages.length]);

  const activeTask = tasks.find((t) => t.status === 'running' || t.status === 'queued');
  const activeTasksCount = tasks.filter((t) => t.status === 'queued' || t.status === 'running').length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = input.trim();
    if (!cleaned) return;
    setInput('');
    onSendCommand(cleaned, 'text');
  };

  const wakeSupported =
    nativeWakeStatus.mode === 'native-android-foreground-service' ||
    deviceEnv.speechRecognitionSupported;

  return (
    <div className="space-y-6">
      {/* Primary Asymmetric Command Stage: Arc Reactor Focal Anchor + Live Voice/Text Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Arc Reactor Core & Simplified Two-Button Voice Controls */}
        <section
          aria-label="Arc Reactor Core"
          className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-sky-500/20 bg-[#080E1E] p-6"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-800/80 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Arc Reactor Interface
              </h2>
              <p className="text-xs text-slate-400">
                Voice Persona: {voiceSettings.persona === 'male' ? 'J.A.R.V.I.S.' : 'F.R.I.D.A.Y.'} · {voiceSettings.voiceName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('voice')}
              className="text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Voice Studio
            </button>
          </div>

          <div className="my-4 flex items-center justify-center">
            <ArcReactor
              state={assistantState}
              audioLevel={audioLevel}
              executionProgress={activeTask?.progress ?? 0}
              liveConnected={liveConnected}
              wakeWordActive={wakeWordActive}
              statusDetail={liveStatusDetail}
            />
          </div>

          {/* Simplified Voice Controls: Exactly Two Voice Buttons */}
          <div className="space-y-3 border-t border-slate-800/80 pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" data-testid="voice-controls">
              <button
                type="button"
                data-testid="btn-live-voice"
                aria-pressed={liveConnected}
                onClick={onToggleLiveVoice}
                disabled={!microphoneAllowed}
                className={`flex items-center justify-between gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-2.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  liveConnected
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50 hover:bg-emerald-500/30'
                    : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {liveConnected ? (
                    <MicOff className="h-4 w-4 shrink-0" />
                  ) : (
                    <Mic className="h-4 w-4 shrink-0" />
                  )}
                  <span className="truncate">Start Live Voice</span>
                </span>
                <span
                  className={`font-mono text-[10px] sm:text-[11px] font-semibold shrink-0 ${
                    liveConnected ? 'text-emerald-300' : 'text-slate-900/80'
                  }`}
                >
                  {liveConnected ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                data-testid="btn-hey-jarvis"
                aria-pressed={wakeWordActive}
                onClick={onToggleWakeWord}
                disabled={!microphoneAllowed}
                title={
                  nativeWakeStatus.mode === 'native-android-foreground-service'
                    ? 'Toggle native Android foreground wake-word service for "Hey Jarvis"'
                    : 'Toggle hands-free "Hey Jarvis" wake-word detection'
                }
                className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 sm:px-3.5 py-2.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  wakeWordActive
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30'
                    : 'border-slate-700 bg-slate-900/70 text-slate-200 hover:border-slate-600'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Radio className="h-4 w-4 shrink-0" />
                  <span className="truncate">Hey Jarvis</span>
                </span>
                <span
                  className={`font-mono text-[10px] sm:text-[11px] font-semibold shrink-0 ${
                    wakeWordActive ? 'text-cyan-300' : 'text-slate-400'
                  }`}
                >
                  {wakeWordActive ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>

            {/* Accurate Real-Time Wake-Word, Mic Permission & Background Service Diagnostics */}
            <div
              data-testid="wake-diagnostics"
              className="rounded-lg border border-slate-800/90 bg-[#050811] p-3 space-y-2 text-[11px]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 font-mono">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Mic Permission</span>
                  <span
                    className={
                      !microphoneAllowed || wakeDiagnostics.micPermission === 'denied'
                        ? 'text-rose-400'
                        : wakeDiagnostics.micPermission === 'granted'
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }
                  >
                    {!microphoneAllowed
                      ? 'Blocked'
                      : wakeDiagnostics.micPermission.toUpperCase()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Wake Engine</span>
                  <span
                    className={
                      wakeDiagnostics.state === 'STANDBY' ||
                      wakeDiagnostics.state === 'LISTENING_COMMAND' ||
                      wakeDiagnostics.state === 'WAKE_DETECTED'
                        ? 'text-cyan-300'
                        : wakeDiagnostics.state === 'ERROR' ||
                          wakeDiagnostics.state === 'UNSUPPORTED'
                        ? 'text-rose-400'
                        : 'text-slate-300'
                    }
                  >
                    {wakeDiagnostics.state.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Background Mode</span>
                  <span
                    className={
                      nativeWakeStatus.mode === 'native-android-foreground-service'
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }
                  >
                    {nativeWakeStatus.mode === 'native-android-foreground-service'
                      ? 'Android FGS'
                      : 'Foreground Only'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Detections</span>
                  <span className="text-slate-200 tabular-nums">
                    {wakeDiagnostics.detectionCount}
                    {wakeDiagnostics.lastWakeAt ? ` · ${wakeDiagnostics.lastWakeAt}` : ''}
                  </span>
                </div>
              </div>

              {wakeDiagnostics.lastHeardTranscript && wakeWordActive && (
                <div className="truncate font-mono text-[10px] text-slate-400 border-t border-slate-800/80 pt-1.5">
                  Heard: &ldquo;{wakeDiagnostics.lastHeardTranscript}&rdquo;
                </div>
              )}

              <p
                className={`leading-relaxed border-t border-slate-800/80 pt-1.5 ${
                  !microphoneAllowed || wakeDiagnostics.lastError
                    ? 'text-amber-300'
                    : wakeWordActive
                    ? 'text-cyan-300/90'
                    : 'text-slate-400'
                }`}
              >
                {!microphoneAllowed
                  ? 'Microphone access is blocked by your Security Center kill switch.'
                  : wakeDiagnostics.lastError
                  ? wakeDiagnostics.lastError
                  : nativeWakeStatus.mode === 'native-android-foreground-service'
                  ? wakeWordActive
                    ? 'Native Android 15 Foreground Microphone Service ON with persistent notification.'
                    : 'Native Android foreground service ready. Enable "Hey Jarvis" to start background standby.'
                  : wakeWordActive
                  ? handsFreeListening
                    ? 'Awake ("Yes, sir.") — speak your command hands-free now. Will return to standby automatically.'
                    : 'Standby listening active for "Hey Jarvis" while this tab is open. Minimized/lock-screen operation requires the Native Android 15 APK foreground service.'
                  : !wakeSupported
                  ? 'Browser lacks continuous SpeechRecognition and cannot hold background mic access. Install the J.A.R.V.I.S. Android APK for native Android 15 foreground-service wake detection.'
                  : 'Enable "Hey Jarvis" for hands-free standby while this tab is open. Minimized or lock-screen background listening is handled by the Android 15 foreground service in the APK.'}
              </p>
            </div>
          </div>
        </section>

        {/* Right: Conversational & Voice Command Stream (Independently Scrollable) */}
        <section
          aria-label="J.A.R.V.I.S. Command Console"
          className="lg:col-span-7 flex flex-col rounded-xl border border-slate-800 bg-[#080E1E] overflow-hidden h-[520px] lg:h-[600px]"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5 shrink-0">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-100">
                Command & Conversation Stream
              </h2>
              <p className="text-xs text-slate-400">
                Language: {activeLanguageLabel} · Auto-matches English, Kashmiri (Koshur), Hindi, Hinglish, Urdu
              </p>
            </div>
            <div
              data-testid="connection-status"
              className={`inline-flex items-center gap-1.5 text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${
                serverHealthy === true ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  serverHealthy === true ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              <span>{serverHealthy === true ? 'Online' : 'Offline'}</span>
            </div>
          </div>

          <div
            ref={chatScrollRef}
            data-testid="chat-transcript"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 space-y-4"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-[11px] font-mono text-slate-500">
                  <span>
                    {msg.role === 'user'
                      ? 'Operator'
                      : msg.role === 'assistant'
                      ? 'J.A.R.V.I.S.'
                      : 'System'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{msg.timestamp}</span>
                  {msg.source && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.source}</span>
                    </>
                  )}
                </div>
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-sky-500/15 border border-sky-500/30 text-slate-100'
                      : msg.role === 'system'
                      ? 'bg-amber-500/10 border border-amber-500/30 text-amber-200'
                      : 'bg-[#0E172B] border border-slate-800 text-slate-200'
                  }`}
                >
                  {toDisplayString(msg.text)}
                  {msg.tools && msg.tools.length > 0 && (
                    <div className="mt-2.5 space-y-1 border-t border-slate-800 pt-2 text-xs font-mono">
                      {msg.tools.map((t, i) => (
                        <div
                          key={`${msg.id}-tool-${i}`}
                          className={
                            t.status === 'executed'
                              ? 'text-emerald-400'
                              : t.status === 'pending_confirmation'
                              ? 'text-sky-400'
                              : 'text-amber-400'
                          }
                        >
                          {t.status === 'executed'
                            ? 'Verified:'
                            : t.status === 'pending_confirmation'
                            ? 'Awaiting Confirmation:'
                            : 'Requires Setup:'}{' '}
                          {toDisplayString(t.summary)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Quick Command Triggers */}
          <div className="border-t border-slate-800/80 px-5 pt-3 pb-2 flex items-center gap-2 overflow-x-auto shrink-0">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => onSendCommand(cmd, 'text')}
                className="rounded-md border border-slate-800 bg-[#0D1528] px-2.5 py-1 text-xs text-slate-300 hover:border-sky-500/40 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {cmd}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <form onSubmit={handleSubmit} className="flex items-center gap-2.5 p-4 pt-2 shrink-0">
            <label htmlFor="jarvis-command-input" className="sr-only">
              Speak or type a command for J.A.R.V.I.S.
            </label>
            <input
              id="jarvis-command-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Ask in English, Kashmiri (Koshur), Hindi, Hinglish, or Urdu — or say "Look around"...'
              className="flex-1 rounded-lg border border-slate-700 bg-[#050811] px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Send command to J.A.R.V.I.S."
              className="flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>
      </div>

      {/* Central Telemetry & System Status Row (Real Metrics Only) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Device & Network</span>
            {deviceEnv.online ? (
              <Wifi className="h-4 w-4 text-emerald-400" />
            ) : (
              <WifiOff className="h-4 w-4 text-rose-400" />
            )}
          </div>
          <p className="mt-2 font-display text-lg font-semibold text-slate-100">
            {deviceEnv.online ? 'Online' : 'Offline'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {deviceEnv.userAgentSummary} · Bridge:{' '}
            {deviceEnv.nativeBridgeDetected ? 'Native Active' : 'Browser Mode'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Battery Telemetry</span>
            <BatteryCharging className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {deviceEnv.batterySupported && deviceEnv.batteryLevel !== null
              ? `${deviceEnv.batteryLevel}%`
              : 'Not Exposed'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {deviceEnv.batterySupported
              ? deviceEnv.batteryCharging
                ? 'Charging via power source'
                : 'Discharging on battery'
              : 'Battery API unavailable in this browser'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Autonomous Queue</span>
            <Cpu className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {activeTasksCount} Active
          </p>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="mt-1 text-xs text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
          >
            Inspect tasks & coding agents
          </button>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Execution Efficiency</span>
            <ShieldAlert className="h-4 w-4 text-cyan-400" />
          </div>
          <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-slate-100">
            {usage.localCommandsHandled} Local / {usage.aiRequests} AI
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-slate-400">
            Tokens: {(usage.promptTokens + usage.outputTokens).toLocaleString()}
          </p>
        </div>
      </div>

      {/* Proactive Intelligence Controls */}
      <section className="rounded-xl border border-slate-800 bg-[#080E1E] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-400" />
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Proactive Intelligence Preferences
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            Opt-in alerts only · Private notifications require explicit native Android permission
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(
            [
              { key: 'batteryAlerts', label: 'Battery Level Alerts', desc: 'Warn when browser Battery API reports < 20%' },
              { key: 'networkAlerts', label: 'Connectivity Alerts', desc: 'Notify on network drop or reconnect' },
              { key: 'dailyBriefing', label: 'Daily Briefing Ready', desc: 'Summarize queued tasks and routines on request' },
              { key: 'pendingTaskAlerts', label: 'Pending Task Reminders', desc: 'Highlight unfinished checkpoints in Task Manager' },
              { key: 'reminderAlerts', label: 'Scheduled Reminders', desc: 'Alert for active routine triggers while open' },
              { key: 'notificationSummaries', label: 'Android Notification Summary', desc: 'Requires future Native Android Notification Listener' },
            ] as const
          ).map((item) => {
            const checked = proactive[item.key];
            return (
              <label
                key={item.key}
                className="flex items-start justify-between gap-3 rounded-lg border border-slate-800/90 bg-[#060B18] p-3.5 cursor-pointer hover:border-slate-700 transition-colors"
              >
                <div>
                  <span className="block text-sm font-medium text-slate-200">{item.label}</span>
                  <span className="mt-0.5 block text-xs text-slate-400">{item.desc}</span>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    onUpdateProactive({
                      ...proactive,
                      [item.key]: !checked,
                    })
                  }
                  className="mt-1 h-4 w-4 accent-sky-400 cursor-pointer"
                />
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
};
