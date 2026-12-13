import React, { useState, useEffect } from 'react';
import { Volume2, Mic, CheckCircle2, AlertTriangle, RotateCcw, Save, Play } from 'lucide-react';
import { VoicePreset, VoiceSettings } from '../types/jarvis';
import { DiagnosticResult, jarvisAudio } from '../services/audioEngine';
import { DEFAULT_VOICE_SETTINGS } from '../services/storage';
import { fetchApiJson } from '../utils/serverConfig';

interface VoiceStudioProps {
  settings: VoiceSettings;
  liveConnected: boolean;
  onSaveSettings: (next: VoiceSettings) => void;
  onLogActivity: (action: string, detail: string, outcome: 'success' | 'error' | 'info') => void;
}

const FALLBACK_PRESETS: VoicePreset[] = [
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
];

export const VoiceStudio: React.FC<VoiceStudioProps> = ({
  settings,
  liveConnected,
  onSaveSettings,
  onLogActivity,
}) => {
  const [draft, setDraft] = useState<VoiceSettings>(settings);
  const [presets, setPresets] = useState<VoicePreset[]>(FALLBACK_PRESETS);
  const [catalogNote, setCatalogNote] = useState<string>(
    'Switching voices during an active real-time stream automatically reconnects with the chosen voice preset.'
  );
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewStatus, setPreviewStatus] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const [speakerDiag, setSpeakerDiag] = useState<DiagnosticResult | null>(null);
  const [micDiag, setMicDiag] = useState<DiagnosticResult | null>(null);
  const [ttsDiag, setTtsDiag] = useState<DiagnosticResult | null>(null);
  const [diagBusy, setDiagBusy] = useState<'speaker' | 'mic' | 'tts' | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    fetchApiJson<{ voices?: VoicePreset[]; dynamicLiveSwitchNote?: string }>('/api/voice/voices', {
      timeoutMs: 8000,
    })
      .then((res) => {
        const data = res.data;
        if (data?.voices && Array.isArray(data.voices) && data.voices.length > 0) {
          setPresets(data.voices);
        }
        if (data?.dynamicLiveSwitchNote) {
          setCatalogNote(data.dynamicLiveSwitchNote);
        }
      })
      .catch(() => {
        // Keep verified fallback presets
      });
  }, []);

  const filteredPresets = presets.filter((p) => p.gender === draft.persona);

  const handlePersonaChange = (persona: 'male' | 'female') => {
    const firstMatch = presets.find((p) => p.gender === persona);
    setDraft((prev) => ({
      ...prev,
      persona,
      voiceName: firstMatch?.id ?? (persona === 'female' ? 'Kore' : 'Charon'),
    }));
  };

  const handlePreviewVoice = async () => {
    setPreviewBusy(true);
    setPreviewStatus('Synthesizing real audio preview...');
    const sampleText =
      draft.persona === 'female'
        ? 'Yes, sir. Voice profile calibrated and standing by across all J.A.R.V.I.S. subsystems.'
        : 'Yes, sir. All acoustic channels are calibrated and ready at your command.';

    const result = await jarvisAudio.speakText(sampleText, draft);
    setPreviewBusy(false);

    if (result.ok) {
      const engineLabel =
        result.engine === 'neural'
          ? `Neural 24 kHz WAV (${draft.voiceName})`
          : 'Browser Speech Synthesis Fallback';
      setPreviewStatus(`Audible playback verified via ${engineLabel}.`);
      onLogActivity('Voice Preview', `Played ${draft.voiceName} via ${engineLabel}`, 'success');
    } else {
      setPreviewStatus(`Playback error: ${result.error ?? 'Unknown audio failure.'}`);
      onLogActivity('Voice Preview Failed', result.error ?? 'Audio error', 'error');
    }
  };

  const handleSave = () => {
    onSaveSettings(draft);
    jarvisAudio.setVolume(draft.volume);
    setSavedNotice(true);
    onLogActivity(
      'Voice Settings Saved',
      `${draft.persona === 'male' ? 'Male (J.A.R.V.I.S.)' : 'Female (F.R.I.D.A.Y.)'} · ${draft.voiceName} · ${draft.speed.toFixed(2)}x`,
      'success'
    );
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const handleReset = () => {
    setDraft(DEFAULT_VOICE_SETTINGS);
    onSaveSettings(DEFAULT_VOICE_SETTINGS);
    jarvisAudio.setVolume(DEFAULT_VOICE_SETTINGS.volume);
    setPreviewStatus('Voice settings restored to defaults.');
  };

  const runSpeakerDiagnostic = async () => {
    setDiagBusy('speaker');
    const result = await jarvisAudio.testSpeakerOutput();
    setSpeakerDiag(result);
    setDiagBusy(null);
    onLogActivity('Speaker Diagnostic', result.detail, result.ok ? 'success' : 'error');
  };

  const runMicDiagnostic = async () => {
    setDiagBusy('mic');
    const result = await jarvisAudio.testMicrophoneInput();
    setMicDiag(result);
    setDiagBusy(null);
    onLogActivity('Microphone Diagnostic', result.detail, result.ok ? 'success' : 'error');
  };

  const runTtsDiagnostic = async () => {
    setDiagBusy('tts');
    const started = performance.now();
    try {
      const res = await fetchApiJson<{
        audioBase64?: string;
        voiceName?: string;
        error?: string;
      }>('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'Yes, sir. Audio output link verified.',
          voiceName: draft.voiceName,
          persona: draft.persona,
          speed: draft.speed,
        }),
        timeoutMs: 15000,
      });
      const elapsedMs = Math.round(performance.now() - started);
      if (!res.ok || !res.data?.audioBase64) {
        const fail: DiagnosticResult = {
          ok: false,
          label: 'Neural Speech Endpoint Error',
          detail:
            res.error ??
            `HTTP ${res.status || 'ERR'} — built-in device speech synthesis remains available.`,
        };
        setTtsDiag(fail);
        onLogActivity('TTS Diagnostic Error', fail.detail, 'error');
      } else {
        const bytes = Math.round((res.data.audioBase64.length * 3) / 4);
        const pass: DiagnosticResult = {
          ok: true,
          label: 'Neural Voice Stream Verified',
          detail: `Received ${(bytes / 1024).toFixed(1)} KB 24 kHz WAV for "${res.data.voiceName ?? draft.voiceName}" in ${elapsedMs} ms.`,
        };
        setTtsDiag(pass);
        onLogActivity('TTS Diagnostic Verified', pass.detail, 'success');
      }
    } catch (err) {
      const fail: DiagnosticResult = {
        ok: false,
        label: 'Network Error',
        detail: err instanceof Error ? err.message : 'Unable to reach /api/voice/tts',
      };
      setTtsDiag(fail);
    } finally {
      setDiagBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Persona & Acoustic Parameters */}
        <section className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#080E1E] p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                Voice Studio & Persona Calibration
              </h2>
              <p className="text-xs text-slate-400">
                Original built-in neural voices with automatic browser speech fallback. No external voice API key required.
              </p>
            </div>
            {savedNotice && (
              <span className="text-xs font-medium text-emerald-400">
                Profile saved
              </span>
            )}
          </div>

          {/* Male / Female Persona Switcher */}
          <div>
            <span className="block text-xs font-medium text-slate-400 mb-2">
              Assistant Voice Style
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handlePersonaChange('male')}
                className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                  draft.persona === 'male'
                    ? 'border-sky-400 bg-sky-500/10 text-slate-100'
                    : 'border-slate-800 bg-[#060B18] text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-display text-sm font-semibold">
                  Male Voice · J.A.R.V.I.S. Style
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Deep, calm, sophisticated futuristic assistant delivery.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handlePersonaChange('female')}
                className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                  draft.persona === 'female'
                    ? 'border-sky-400 bg-sky-500/10 text-slate-100'
                    : 'border-slate-800 bg-[#060B18] text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="font-display text-sm font-semibold">
                  Female Voice · F.R.I.D.A.Y. Style
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Elegant, intelligent, confident futuristic assistant delivery.
                </p>
              </button>
            </div>
          </div>

          {/* Preset Selector */}
          <div>
            <span className="block text-xs font-medium text-slate-400 mb-2">
              Available Voice Presets
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {filteredPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, voiceName: preset.id }))}
                  className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                    draft.voiceName === preset.id
                      ? 'border-cyan-400 bg-cyan-500/10 text-slate-100'
                      : 'border-slate-800 bg-[#060B18] text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-sm font-semibold">{preset.displayName}</div>
                  <div className="mt-1 text-xs text-slate-400">{preset.style}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Acoustic Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 border-t border-slate-800 pt-5">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="voice-speed" className="text-slate-300 font-medium">
                  Speed
                </label>
                <span className="font-mono tabular-nums text-sky-300">{draft.speed.toFixed(2)}x</span>
              </div>
              <input
                id="voice-speed"
                type="range"
                min="0.7"
                max="1.4"
                step="0.05"
                value={draft.speed}
                onChange={(e) => setDraft((p) => ({ ...p, speed: Number(e.target.value) }))}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="voice-pitch" className="text-slate-300 font-medium">
                  Pitch (Fallback)
                </label>
                <span className="font-mono tabular-nums text-sky-300">{draft.pitch.toFixed(2)}</span>
              </div>
              <input
                id="voice-pitch"
                type="range"
                min="0.7"
                max="1.3"
                step="0.04"
                value={draft.pitch}
                onChange={(e) => setDraft((p) => ({ ...p, pitch: Number(e.target.value) }))}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="voice-volume" className="text-slate-300 font-medium">
                  Output Volume
                </label>
                <span className="font-mono tabular-nums text-sky-300">
                  {Math.round(draft.volume * 100)}%
                </span>
              </div>
              <input
                id="voice-volume"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={draft.volume}
                onChange={(e) => setDraft((p) => ({ ...p, volume: Number(e.target.value) }))}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#060B18] px-4 py-3 cursor-pointer">
            <div>
              <span className="block text-sm font-medium text-slate-200">
                Auto-Speak Text Command Responses
              </span>
              <span className="block text-xs text-slate-400">
                Automatically synthesize audible speech whenever J.A.R.V.I.S. replies to typed commands.
              </span>
            </div>
            <input
              type="checkbox"
              checked={draft.autoSpeakResponses}
              onChange={(e) =>
                setDraft((p) => ({ ...p, autoSpeakResponses: e.target.checked }))
              }
              className="h-4 w-4 accent-sky-400 cursor-pointer"
            />
          </label>

          <p className="text-xs text-slate-400 leading-relaxed">
            {catalogNote} {liveConnected ? 'Live stream is currently active; saving will apply on reconnect.' : ''}
          </p>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handlePreviewVoice}
              disabled={previewBusy}
              className="flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-sm font-medium text-sky-200 hover:bg-sky-500/25 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              <span>{previewBusy ? 'Synthesizing...' : 'Preview Voice'}</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>Save Settings</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/70 px-4 py-2 text-sm font-medium text-slate-300 hover:text-slate-100 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset</span>
            </button>
          </div>

          {previewStatus && (
            <p className="text-xs font-mono text-sky-300">{previewStatus}</p>
          )}
        </section>

        {/* Right: Real-Time Audio Diagnostics Lab */}
        <section className="lg:col-span-5 rounded-xl border border-slate-800 bg-[#080E1E] p-6 flex flex-col justify-between space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Audio Engine Diagnostics
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Verify real microphone capture, PCM sample-rate conversion (16 kHz in / 24 kHz out), and speaker playback.
            </p>

            <div className="mt-5 space-y-3">
              <div className="rounded-lg border border-slate-800 bg-[#060B18] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Volume2 className="h-4 w-4 text-sky-400" />
                    <span className="text-sm font-medium text-slate-200">Speaker Output Test</span>
                  </div>
                  <button
                    type="button"
                    onClick={runSpeakerDiagnostic}
                    disabled={diagBusy !== null}
                    className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {diagBusy === 'speaker' ? 'Testing...' : 'Test Speaker'}
                  </button>
                </div>
                {speakerDiag && (
                  <div className="mt-3 flex items-start gap-2 text-xs">
                    {speakerDiag.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                    )}
                    <div>
                      <div className={speakerDiag.ok ? 'text-emerald-300 font-medium' : 'text-rose-300 font-medium'}>
                        {speakerDiag.label}
                      </div>
                      <p className="text-slate-400 mt-0.5 font-mono">{speakerDiag.detail}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#060B18] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Mic className="h-4 w-4 text-cyan-400" />
                    <span className="text-sm font-medium text-slate-200">Microphone Input Test</span>
                  </div>
                  <button
                    type="button"
                    onClick={runMicDiagnostic}
                    disabled={diagBusy !== null}
                    className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {diagBusy === 'mic' ? 'Sampling...' : 'Test Microphone'}
                  </button>
                </div>
                {micDiag && (
                  <div className="mt-3 flex items-start gap-2 text-xs">
                    {micDiag.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                    )}
                    <div>
                      <div className={micDiag.ok ? 'text-emerald-300 font-medium' : 'text-rose-300 font-medium'}>
                        {micDiag.label}
                      </div>
                      <p className="text-slate-400 mt-0.5 font-mono">{micDiag.detail}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#060B18] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Play className="h-4 w-4 text-sky-400" />
                    <span className="text-sm font-medium text-slate-200">Neural Speech Engine Test</span>
                  </div>
                  <button
                    type="button"
                    onClick={runTtsDiagnostic}
                    disabled={diagBusy !== null}
                    className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {diagBusy === 'tts' ? 'Testing...' : 'Test Voice Engine'}
                  </button>
                </div>
                {ttsDiag && (
                  <div className="mt-3 flex items-start gap-2 text-xs">
                    {ttsDiag.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                    )}
                    <div>
                      <div className={ttsDiag.ok ? 'text-emerald-300 font-medium' : 'text-rose-300 font-medium'}>
                        {ttsDiag.label}
                      </div>
                      <p className="text-slate-400 mt-0.5 font-mono">{ttsDiag.detail}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-1.5">
            <div className="font-medium text-slate-300">Pipeline Specifications</div>
            <div className="font-mono tabular-nums">Input Capture: Hardware rate → Resampled 16,000 Hz Int16 PCM</div>
            <div className="font-mono tabular-nums">Output Queue: Persistent 24,000 Hz AudioContext gapless schedule</div>
            <div>
              Android Note: Browser tabs pause audio capture when screen-locked. Continuous screen-off wake-word requires a foreground microphone service inside the future native Android build.
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
