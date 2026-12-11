import { computeRmsLevel } from '../utils/audioPcm';
import { matchWakePhrase } from '../utils/wakeWordMatcher';

export type WakeEngineState =
  | 'OFF'
  | 'INITIALIZING'
  | 'STANDBY'
  | 'WAKE_DETECTED'
  | 'LISTENING_COMMAND'
  | 'PROCESSING'
  | 'PAUSED_CONFLICT'
  | 'ERROR'
  | 'UNSUPPORTED';

export type MicPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable';

export interface WakeWordDiagnostics {
  state: WakeEngineState;
  micPermission: MicPermissionState;
  speechApiSupported: boolean;
  micStreamActive: boolean;
  inputLevel: number; // 0..1 real microphone RMS
  engineLabel: string;
  lastHeardTranscript: string;
  lastWakeAt: string | null;
  detectionCount: number;
  restartCount: number;
  lastError: string | null;
  backgroundCapable: boolean;
  detail: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: { transcript: string; confidence?: number };
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((ev: { resultIndex?: number; results: ArrayLike<SpeechRecognitionResultLike> }) => void) | null;
  onerror: ((ev: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export interface WakeWordEngineCallbacks {
  onDiagnosticsChange: (diag: WakeWordDiagnostics) => void;
  onInputLevel: (rms: number) => void;
  onWakePhraseDetected: (exactPhrase: string, inlineCommand: string) => void;
  onHandsFreeCommandCaptured: (transcript: string) => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export async function probeMicrophonePermission(): Promise<MicPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unavailable';
  }
  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    }
  } catch {
    // Firefox / Safari / some WebViews do not expose microphone in Permissions API
  }
  return 'prompt';
}

/**
 * Real browser hands-free wake-word detection engine for "Hey Jarvis".
 * Uses:
 *  - Real getUserMedia microphone verification + lightweight Web Audio API RMS/VAD monitor
 *  - Fresh Web Speech API SpeechRecognition instances with interimResults=true for rapid wake detection
 *  - Explicit finite state machine (STANDBY -> WAKE_DETECTED -> LISTENING_COMMAND -> PROCESSING -> STANDBY)
 *  - Safe pause/resume around TTS playback (no InvalidStateError deadlock) and Live Voice (zero mic conflict)
 */
export class WakeWordEngine {
  private callbacks: WakeWordEngineCallbacks;
  private active = false;
  private pausedForSpeech = false;
  private pausedForLiveVoice = false;
  private recognizer: BrowserSpeechRecognition | null = null;
  private recognizerRunning = false;
  private restartTimer: number | null = null;
  private commandTimeoutTimer: number | null = null;
  private restartDelayMs = 250;
  private lastWakeTimestamp = 0;
  private activeLang = 'en-US';

  // Lightweight local Web Audio API VAD / RMS monitor
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private vadTimer: number | null = null;
  private pcmScratch: Float32Array<ArrayBuffer> | null = null;

  private diagnostics: WakeWordDiagnostics;

  constructor(callbacks: WakeWordEngineCallbacks) {
    this.callbacks = callbacks;
    const speechSupported = Boolean(getSpeechRecognitionCtor());
    this.diagnostics = {
      state: speechSupported ? 'OFF' : 'UNSUPPORTED',
      micPermission:
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
          ? 'prompt'
          : 'unavailable',
      speechApiSupported: speechSupported,
      micStreamActive: false,
      inputLevel: 0,
      engineLabel: speechSupported
        ? 'Browser Foreground Wake Engine (Local VAD + SpeechRecognition)'
        : 'Unavailable in Browser (Native Android APK Service Required)',
      lastHeardTranscript: '',
      lastWakeAt: null,
      detectionCount: 0,
      restartCount: 0,
      lastError: null,
      backgroundCapable: false,
      detail: speechSupported
        ? 'Ready. Enable "Hey Jarvis" to initialize hands-free standby monitoring.'
        : 'This browser lacks continuous Web Speech API. Package the Native Android 15 foreground service (android-native/JarvisWakeWordService.kt) for real hands-free & background wake detection.',
    };
  }

  public getDiagnostics(): WakeWordDiagnostics {
    return { ...this.diagnostics };
  }

  public setLanguage(bcp47: string) {
    // Prefer en-US / en-IN / hi-IN / ur-PK for high wake-phrase recall
    this.activeLang = bcp47 || 'en-US';
  }

  public async refreshPermission(): Promise<MicPermissionState> {
    const perm = await probeMicrophonePermission();
    this.patchDiagnostics({ micPermission: perm });
    return perm;
  }

  public async start(): Promise<boolean> {
    if (this.active && this.diagnostics.state !== 'ERROR' && this.diagnostics.state !== 'PAUSED_CONFLICT') {
      return true;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      this.patchDiagnostics({
        state: 'UNSUPPORTED',
        speechApiSupported: false,
        lastError: 'Web SpeechRecognition API is unavailable in this browser.',
        detail:
          'Browser cannot run continuous wake-word detection. Use Chrome/Edge for foreground wake mode or install the Native Android APK foreground service (android-native/JarvisWakeWordService.kt) for background wake detection.',
      });
      return false;
    }

    this.pausedForLiveVoice = false;
    this.pausedForSpeech = false;
    this.restartDelayMs = 250;

    this.patchDiagnostics({
      state: 'INITIALIZING',
      lastError: null,
      detail: 'Initializing microphone permission and lightweight wake-word listener...',
    });

    // Step 1: Verify real microphone hardware access & attach lightweight local VAD meter
    const micReady = await this.acquireMicMonitor();
    if (!micReady) {
      this.active = false;
      return false;
    }

    // Step 2: Launch continuous SpeechRecognition standby loop
    this.active = true;
    this.patchDiagnostics({
      state: 'STANDBY',
      micPermission: 'granted',
      micStreamActive: true,
      lastError: null,
      detail: 'Standby active — say "Hey Jarvis" hands-free (while this tab is open).',
    });

    this.launchRecognizerInstance();
    return true;
  }

  public stop(reason = 'Hey Jarvis wake-word engine turned OFF.') {
    this.active = false;
    this.pausedForSpeech = false;
    this.pausedForLiveVoice = false;
    this.clearTimers();
    this.teardownRecognizer();
    this.releaseMicMonitor();
    this.callbacks.onInputLevel(0);
    this.patchDiagnostics({
      state: this.diagnostics.speechApiSupported ? 'OFF' : 'UNSUPPORTED',
      micStreamActive: false,
      inputLevel: 0,
      detail: reason,
    });
  }

  /**
   * Release microphone & SpeechRecognition completely while Start Live Voice owns the hardware.
   */
  public pauseForLiveVoice() {
    if (!this.active) return;
    this.pausedForLiveVoice = true;
    this.clearTimers();
    this.teardownRecognizer();
    this.releaseMicMonitor();
    this.callbacks.onInputLevel(0);
    this.patchDiagnostics({
      state: 'PAUSED_CONFLICT',
      micStreamActive: false,
      inputLevel: 0,
      detail: 'Paused automatically while Live Voice owns the microphone (no hardware conflict).',
    });
  }

  public async resumeFromLiveVoice(): Promise<boolean> {
    if (!this.pausedForLiveVoice) return false;
    this.pausedForLiveVoice = false;
    return this.start();
  }

  /**
   * Called before J.A.R.V.I.S. speaks ("Yes, sir." or an AI reply) so the recognizer
   * does not trigger on its own voice output.
   */
  public pauseForAssistantSpeech() {
    if (!this.active) return;
    this.pausedForSpeech = true;
    this.clearRestartTimer();
    this.teardownRecognizer();
  }

  /**
   * Called the exact moment J.A.R.V.I.S. finishes speaking.
   * If `awaitCommand` is true (right after "Yes, sir."), enters LISTENING_COMMAND
   * for up to 12 seconds so the user can speak their command hands-free.
   * Otherwise returns automatically to STANDBY.
   */
  public resumeAfterAssistantSpeech(awaitCommand: boolean) {
    if (!this.active || this.pausedForLiveVoice) return;
    this.pausedForSpeech = false;

    if (awaitCommand) {
      this.enterCommandListeningWindow();
    } else {
      this.returnToStandby();
    }
  }

  public markProcessing() {
    if (!this.active) return;
    this.clearCommandTimeout();
    this.patchDiagnostics({
      state: 'PROCESSING',
      detail: 'Processing your hands-free voice command...',
    });
  }

  public returnToStandby() {
    if (!this.active || this.pausedForLiveVoice) return;
    this.clearCommandTimeout();
    this.pausedForSpeech = false;
    this.patchDiagnostics({
      state: 'STANDBY',
      detail: 'Standby active — listening for "Hey Jarvis" hands-free.',
    });
    this.scheduleRestart(180);
  }

  private enterCommandListeningWindow() {
    this.clearCommandTimeout();
    this.patchDiagnostics({
      state: 'LISTENING_COMMAND',
      detail: 'Awake ("Yes, sir.") — speak your command now, hands-free.',
    });
    // Start a fresh recognizer cleanly after brief echo decay (120ms)
    this.scheduleRestart(120);

    // Return automatically to STANDBY if operator stays silent for 12s
    this.commandTimeoutTimer = window.setTimeout(() => {
      if (this.active && this.diagnostics.state === 'LISTENING_COMMAND') {
        this.returnToStandby();
      }
    }, 12000);
  }

  private async acquireMicMonitor(): Promise<boolean> {
    if (this.micStream && this.micStream.active) {
      return true;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.patchDiagnostics({
        state: 'UNSUPPORTED',
        micPermission: 'unavailable',
        micStreamActive: false,
        lastError: 'navigator.mediaDevices.getUserMedia is unavailable in this environment.',
        detail: 'Microphone API unavailable. Check HTTPS/browser permissions or use the Native Android APK.',
      });
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.micStream = stream;

      // Monitor hardware mic disconnects / OS audio interruptions
      stream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (this.active && !this.pausedForLiveVoice) {
            this.patchDiagnostics({
              state: 'ERROR',
              micStreamActive: false,
              lastError: 'Microphone stream was interrupted by the OS or another app.',
              detail: 'Microphone interrupted. Tap "Hey Jarvis" to re-acquire the microphone.',
            });
            this.active = false;
            this.teardownRecognizer();
          }
        };
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (AudioCtx) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.7;
        source.connect(analyser);
        this.audioCtx = ctx;
        this.analyser = analyser;
        this.pcmScratch = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

        // Low-overhead 10Hz RMS sampler to prove live mic capture without draining CPU
        this.vadTimer = window.setInterval(() => {
          if (!this.analyser || !this.pcmScratch || !this.active || this.pausedForSpeech) {
            return;
          }
          this.analyser.getFloatTimeDomainData(this.pcmScratch);
          const rms = Math.min(1, computeRmsLevel(this.pcmScratch) * 4.2);
          this.callbacks.onInputLevel(rms);
          if (Math.abs(rms - this.diagnostics.inputLevel) > 0.04) {
            this.diagnostics.inputLevel = rms;
          }
        }, 110);
      }

      this.patchDiagnostics({
        micPermission: 'granted',
        micStreamActive: true,
      });
      return true;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const isDenied = name === 'NotAllowedError' || name === 'PermissionDeniedError';
      const msg = isDenied
        ? 'Microphone permission was denied. Allow microphone access in browser/device settings to use Hey Jarvis.'
        : err instanceof Error
        ? err.message
        : 'Unable to access device microphone.';
      this.patchDiagnostics({
        state: 'ERROR',
        micPermission: isDenied ? 'denied' : 'unavailable',
        micStreamActive: false,
        lastError: msg,
        detail: msg,
      });
      return false;
    }
  }

  private releaseMicMonitor() {
    if (this.vadTimer !== null) {
      window.clearInterval(this.vadTimer);
      this.vadTimer = null;
    }
    this.analyser = null;
    this.pcmScratch = null;
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      this.micStream = null;
    }
  }

  private teardownRecognizer() {
    if (!this.recognizer) return;
    const prev = this.recognizer;
    this.recognizer = null;
    this.recognizerRunning = false;
    prev.onstart = null;
    prev.onspeechstart = null;
    prev.onresult = null;
    prev.onerror = null;
    prev.onend = null;
    try {
      prev.abort();
    } catch {
      try {
        prev.stop();
      } catch {
        // ignore
      }
    }
  }

  private launchRecognizerInstance() {
    if (!this.active || this.pausedForSpeech || this.pausedForLiveVoice) return;

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) return;

    // Always tear down any prior recognizer instance cleanly before starting a fresh one
    this.teardownRecognizer();

    const rec = new SpeechCtor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.lang = this.activeLang;
    this.recognizer = rec;

    rec.onstart = () => {
      this.recognizerRunning = true;
      this.restartDelayMs = 250;
    };

    rec.onspeechstart = () => {
      // Extend command window while user is actively speaking their command
      if (this.diagnostics.state === 'LISTENING_COMMAND') {
        this.clearCommandTimeout();
        this.commandTimeoutTimer = window.setTimeout(() => {
          if (this.active && this.diagnostics.state === 'LISTENING_COMMAND') {
            this.returnToStandby();
          }
        }, 12000);
      }
    };

    rec.onresult = (ev) => {
      if (!this.active || this.pausedForSpeech || this.pausedForLiveVoice) return;

      const startIdx = ev.resultIndex ?? 0;
      let latestInterim = '';
      let latestFinal = '';
      const candidateTranscripts: string[] = [];

      for (let i = startIdx; i < ev.results.length; i++) {
        const result = ev.results[i];
        if (!result || result.length === 0) continue;

        for (let alt = 0; alt < Math.min(result.length, 3); alt++) {
          const text = result[alt]?.transcript?.trim();
          if (text) candidateTranscripts.push(text);
        }

        const primary = result[0]?.transcript?.trim() ?? '';
        if (result.isFinal) {
          latestFinal = `${latestFinal} ${primary}`.trim();
        } else {
          latestInterim = `${latestInterim} ${primary}`.trim();
        }
      }

      const displayHeard = latestFinal || latestInterim;
      if (displayHeard) {
        this.patchDiagnostics({ lastHeardTranscript: displayHeard });
      }

      // MODE A: Currently waiting for the user's hands-free command right after "Yes, sir."
      if (this.diagnostics.state === 'LISTENING_COMMAND') {
        if (!latestFinal) return; // Wait for final transcript so we don't chop the user's sentence mid-word

        // If user repeated "Hey Jarvis" again inside the command window, strip it
        const wakeCheck = matchWakePhrase(latestFinal);
        const commandText = wakeCheck.matched
          ? wakeCheck.commandRemainder
          : latestFinal;

        if (!commandText) {
          // User said "Hey Jarvis" again — keep listening
          this.enterCommandListeningWindow();
          return;
        }

        this.clearCommandTimeout();
        this.patchDiagnostics({
          state: 'PROCESSING',
          detail: `Captured hands-free command: "${commandText}"`,
        });
        this.teardownRecognizer();
        this.callbacks.onHandsFreeCommandCaptured(commandText);
        return;
      }

      // MODE B: Standby mode — scan ALL alternatives (interim + final) for fast "Hey Jarvis" detection
      if (this.diagnostics.state === 'STANDBY') {
        const now = Date.now();
        if (now - this.lastWakeTimestamp < 2200) return; // Debounce duplicate interim/final hits

        for (const candidate of candidateTranscripts) {
          const match = matchWakePhrase(candidate);
          if (!match.matched) continue;

          // If the user said ONLY "Hey Jarvis", trigger IMMEDIATELY even on interim result!
          // If there's an inline command ("Hey Jarvis what time is it"), wait for final transcript so we capture the full sentence.
          if (!match.isExactWakeOnly && !latestFinal) {
            return;
          }

          this.lastWakeTimestamp = now;
          const exactInline = latestFinal ? matchWakePhrase(latestFinal).commandRemainder : match.commandRemainder;

          this.teardownRecognizer();
          this.patchDiagnostics({
            state: 'WAKE_DETECTED',
            lastWakeAt: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
            detectionCount: this.diagnostics.detectionCount + 1,
            lastError: null,
            detail: exactInline
              ? `Wake phrase detected with command: "${exactInline}"`
              : 'Wake phrase "Hey Jarvis" detected — responding "Yes, sir."',
          });

          this.callbacks.onWakePhraseDetected(match.exactPhrase || 'Hey Jarvis', exactInline);
          return;
        }
      }
    };

    rec.onerror = (ev) => {
      if (!this.active || this.pausedForSpeech || this.pausedForLiveVoice) return;
      const errCode = ev.error || 'unknown';

      // Fatal permission / service errors: report honestly and stop instead of infinite broken spin
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        this.active = false;
        this.teardownRecognizer();
        this.releaseMicMonitor();
        this.patchDiagnostics({
          state: 'ERROR',
          micPermission: 'denied',
          micStreamActive: false,
          lastError: `Speech service blocked (${errCode}). Check browser mic permission or use Native Android APK.`,
          detail: `Microphone or speech recognition was blocked (${errCode}). Allow microphone permission and retry.`,
        });
        return;
      }

      if (errCode === 'audio-capture') {
        this.restartDelayMs = Math.min(this.restartDelayMs * 2, 3000);
        this.patchDiagnostics({
          lastError: 'Microphone hardware busy or unavailable (audio-capture). Retrying...',
        });
        return;
      }

      if (errCode === 'network') {
        this.restartDelayMs = Math.min(this.restartDelayMs * 2, 4000);
        this.patchDiagnostics({
          lastError: 'Browser speech recognition service reported a network interruption. Retrying...',
        });
        return;
      }

      // 'no-speech' and 'aborted' are normal standby idle cycles in Web Speech API
    };

    rec.onend = () => {
      this.recognizerRunning = false;
      if (!this.active || this.pausedForSpeech || this.pausedForLiveVoice) return;
      if (this.diagnostics.state === 'PROCESSING' || this.diagnostics.state === 'WAKE_DETECTED') return;

      this.patchDiagnostics({
        restartCount: this.diagnostics.restartCount + 1,
      });
      this.scheduleRestart(this.restartDelayMs);
    };

    try {
      rec.start();
    } catch {
      this.recognizerRunning = false;
      this.restartDelayMs = Math.min(this.restartDelayMs * 2, 3000);
      this.scheduleRestart(this.restartDelayMs);
    }
  }

  private scheduleRestart(delayMs: number) {
    this.clearRestartTimer();
    this.restartTimer = window.setTimeout(() => {
      this.restartTimer = null;
      if (
        this.active &&
        !this.pausedForSpeech &&
        !this.pausedForLiveVoice &&
        !this.recognizerRunning &&
        (this.diagnostics.state === 'STANDBY' || this.diagnostics.state === 'LISTENING_COMMAND')
      ) {
        this.launchRecognizerInstance();
      }
    }, delayMs);
  }

  private clearRestartTimer() {
    if (this.restartTimer !== null) {
      window.clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private clearCommandTimeout() {
    if (this.commandTimeoutTimer !== null) {
      window.clearTimeout(this.commandTimeoutTimer);
      this.commandTimeoutTimer = null;
    }
  }

  private clearTimers() {
    this.clearRestartTimer();
    this.clearCommandTimeout();
  }

  private patchDiagnostics(partial: Partial<WakeWordDiagnostics>) {
    this.diagnostics = { ...this.diagnostics, ...partial };
    this.callbacks.onDiagnosticsChange({ ...this.diagnostics });
  }
}
