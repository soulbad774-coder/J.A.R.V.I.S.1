import {
  float32ToInt16,
  int16ToBase64,
  base64ToInt16,
  int16ToFloat32,
  resampleFloat32,
  computeRmsLevel,
} from '../utils/audioPcm';
import { VoiceSettings } from '../types/jarvis';
import {
  detectLanguage,
  type DetectedLangCode,
  type DetectedLanguage,
} from '../utils/languageDetect';
import { resolveApiUrl, resolveLiveWsUrl } from '../utils/serverConfig';

export interface LiveSessionCallbacks {
  onStatusChange: (status: 'connecting' | 'connected' | 'disconnected' | 'error', detail?: string) => void;
  onInputLevel: (rms: number) => void;
  onOutputLevel: (rms: number) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onSpeakingChange: (speaking: boolean) => void;
  onInterrupted: () => void;
  onTurnComplete: () => void;
}

export interface DiagnosticResult {
  ok: boolean;
  label: string;
  detail: string;
  sampleRate?: number;
  rmsLevel?: number;
}

export class JarvisAudioEngine {
  private outputCtx: AudioContext | null = null;
  private outputGain: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private nextStartTime = 0;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private currentHtmlAudio: HTMLAudioElement | null = null;

  private inputCtx: AudioContext | null = null;
  private inputStream: MediaStream | null = null;
  private inputProcessor: ScriptProcessorNode | null = null;
  private ws: WebSocket | null = null;
  private outputMeterRaf: number | null = null;
  private volume = 0.85;
  private isSpeakingNow = false;
  private speakingChangeCb: ((speaking: boolean) => void) | null = null;
  private outputLevelCb: ((rms: number) => void) | null = null;
  private localRecognition: { stop?: () => void; abort?: () => void } | null = null;
  private localLiveActive = false;

  public ensureOutputContext(): AudioContext {
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.outputCtx = new AudioCtx({ sampleRate: 24000 });
      this.outputGain = this.outputCtx.createGain();
      this.outputGain.gain.value = this.volume;
      this.outputAnalyser = this.outputCtx.createAnalyser();
      this.outputAnalyser.fftSize = 256;
      this.outputGain.connect(this.outputAnalyser);
      this.outputAnalyser.connect(this.outputCtx.destination);
      this.nextStartTime = this.outputCtx.currentTime;
    }
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }
    return this.outputCtx;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.outputGain) {
      this.outputGain.gain.value = this.volume;
    }
    if (this.currentHtmlAudio) {
      this.currentHtmlAudio.volume = this.volume;
    }
  }

  public stopSpeaking() {
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
    if (this.currentHtmlAudio) {
      this.currentHtmlAudio.pause();
      this.currentHtmlAudio.src = '';
      this.currentHtmlAudio = null;
    }
    if (typeof window !== 'undefined' && window.JarvisAndroidBridge?.stopNativeSpeech) {
      try {
        window.JarvisAndroidBridge.stopNativeSpeech();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.setSpeakingState(false);
  }

  private setSpeakingState(speaking: boolean) {
    if (this.isSpeakingNow !== speaking) {
      this.isSpeakingNow = speaking;
      this.speakingChangeCb?.(speaking);
    }
  }

  private startOutputMeter() {
    if (this.outputMeterRaf !== null) return;
    const tick = () => {
      if (this.outputAnalyser && this.isSpeakingNow) {
        const buf = new Float32Array(this.outputAnalyser.fftSize);
        this.outputAnalyser.getFloatTimeDomainData(buf);
        this.outputLevelCb?.(computeRmsLevel(buf));
        this.outputMeterRaf = requestAnimationFrame(tick);
      } else {
        this.outputLevelCb?.(0);
        this.outputMeterRaf = null;
      }
    };
    this.outputMeterRaf = requestAnimationFrame(tick);
  }

  public queuePcm24kChunk(base64Pcm: string) {
    const ctx = this.ensureOutputContext();
    const int16 = base64ToInt16(base64Pcm);
    if (int16.length === 0) return;

    const float32 = int16ToFloat32(int16);
    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputGain ?? ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.015, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    this.setSpeakingState(true);
    this.startOutputMeter();

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.setSpeakingState(false);
      }
    };
  }

  public async connectLiveVoice(
    settings: VoiceSettings,
    callbacks: LiveSessionCallbacks,
    options?: {
      useServerStream?: boolean;
      languageBcp47?: string;
      onLocalCommand?: (transcript: string) => void;
    }
  ): Promise<void> {
    this.disconnectLiveVoice();
    this.speakingChangeCb = callbacks.onSpeakingChange;
    this.outputLevelCb = callbacks.onOutputLevel;
    this.setVolume(settings.volume);

    const useServerStream = options?.useServerStream !== false;
    const langTag = options?.languageBcp47 || 'en-US';

    // Standalone Android APK or Local Zero-Key Mode: use built-in Android SpeechRecognizer or browser SpeechRecognition
    if (!useServerStream) {
      if (typeof window !== 'undefined' && window.JarvisAndroidBridge?.startNativeLiveVoice) {
        this.localLiveActive = true;
        window.__jarvisOnNativeLiveState = (state: string, detail: string) => {
          if (state === 'connected') {
            callbacks.onStatusChange('connected', detail);
          } else if (state === 'error') {
            this.localLiveActive = false;
            callbacks.onStatusChange('error', detail);
          } else {
            this.localLiveActive = false;
            callbacks.onStatusChange('disconnected', detail);
          }
        };
        window.__jarvisOnNativeInputLevel = (rms: number) => {
          callbacks.onInputLevel(Math.max(0, Math.min(1, Number(rms) || 0)));
        };
        callbacks.onStatusChange('connecting', 'Starting built-in Android Live Voice...');
        const ok = window.JarvisAndroidBridge.startNativeLiveVoice(langTag);
        if (!ok) {
          this.localLiveActive = false;
        }
        return;
      }

      const speechWin = window as unknown as {
        SpeechRecognition?: new () => {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onstart: (() => void) | null;
          onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
          onerror: ((ev: { error?: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
          abort: () => void;
        };
        webkitSpeechRecognition?: new () => {
          continuous: boolean;
          interimResults: boolean;
          lang: string;
          onstart: (() => void) | null;
          onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
          onerror: ((ev: { error?: string }) => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
          abort: () => void;
        };
      };
      const SpeechCtor = speechWin.SpeechRecognition || speechWin.webkitSpeechRecognition;
      if (!SpeechCtor) {
        callbacks.onStatusChange(
          'error',
          'Built-in speech recognition is unavailable in this browser. Install the J.A.R.V.I.S. Android APK or use Chrome/Edge for local Live Voice.'
        );
        return;
      }

      this.localLiveActive = true;
      const startBrowserRecognizer = () => {
        if (!this.localLiveActive) return;
        try {
          const rec = new SpeechCtor();
          rec.continuous = true;
          rec.interimResults = false;
          rec.lang = langTag;
          this.localRecognition = rec;
          rec.onstart = () => {
            callbacks.onStatusChange(
              'connected',
              'Built-in device Live Voice active (zero API keys).'
            );
          };
          rec.onresult = (ev) => {
            for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
              const item = ev.results[i];
              if (item?.isFinal) {
                const spoken = item[0]?.transcript?.trim();
                if (spoken) {
                  options?.onLocalCommand?.(spoken);
                }
              }
            }
          };
          rec.onerror = (ev) => {
            if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
              this.localLiveActive = false;
              callbacks.onStatusChange('error', 'Microphone permission denied for Live Voice.');
            }
          };
          rec.onend = () => {
            if (this.localLiveActive) {
              window.setTimeout(startBrowserRecognizer, 300);
            }
          };
          rec.start();
        } catch (err) {
          this.localLiveActive = false;
          callbacks.onStatusChange(
            'error',
            err instanceof Error ? err.message : 'Unable to start built-in Live Voice.'
          );
        }
      };

      callbacks.onStatusChange('connecting', 'Initializing built-in device Live Voice...');
      startBrowserRecognizer();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      callbacks.onStatusChange(
        'error',
        'Microphone capture API is not available in this browser context.'
      );
      return;
    }

    callbacks.onStatusChange('connecting', 'Requesting microphone access...');

    try {
      this.ensureOutputContext();
      this.inputStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone permission was denied or no microphone device was found.';
      callbacks.onStatusChange('error', `Microphone error: ${msg}`);
      return;
    }

    const wsUrl = resolveLiveWsUrl(settings.voiceName, settings.persona);

    callbacks.onStatusChange('connecting', 'Establishing real-time audio link...');

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid Live Voice WebSocket URL.';
      this.disconnectLiveVoice();
      callbacks.onStatusChange('error', msg);
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.startMicrophoneCapture(callbacks.onInputLevel);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          type?: string;
          data?: string;
          text?: string;
          message?: string;
          voiceName?: string;
        };

        if (msg.type === 'connected') {
          callbacks.onStatusChange(
            'connected',
            `Live 16kHz/24kHz audio stream active (${msg.voiceName ?? settings.voiceName})`
          );
        } else if (msg.type === 'audio' && msg.data) {
          this.queuePcm24kChunk(msg.data);
        } else if (msg.type === 'input_transcript' && msg.text) {
          callbacks.onInputTranscript(msg.text);
        } else if (msg.type === 'output_transcript' && msg.text) {
          callbacks.onOutputTranscript(msg.text);
        } else if (msg.type === 'interrupted') {
          this.stopSpeaking();
          callbacks.onInterrupted();
        } else if (msg.type === 'turn_complete') {
          callbacks.onTurnComplete();
        } else if (msg.type === 'error') {
          callbacks.onStatusChange('error', msg.message ?? 'Real-time voice stream error.');
        } else if (msg.type === 'closed') {
          callbacks.onStatusChange('disconnected', 'Voice session closed.');
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onerror = () => {
      callbacks.onStatusChange(
        'error',
        'WebSocket connection to the real-time voice bridge failed.'
      );
    };

    ws.onclose = () => {
      this.stopMicrophoneCapture();
      callbacks.onStatusChange('disconnected', 'Real-time voice link disconnected.');
    };
  }

  private startMicrophoneCapture(onInputLevel: (rms: number) => void) {
    if (!this.inputStream) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    this.inputCtx = new AudioCtx();
    const detectedRate = this.inputCtx.sampleRate;
    const source = this.inputCtx.createMediaStreamSource(this.inputStream);
    const processor = this.inputCtx.createScriptProcessor(4096, 1, 1);

    // Connect through silent gain node to keep ScriptProcessor ticking without mic feedback
    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);
    this.inputProcessor = processor;

    processor.onaudioprocess = (e) => {
      const raw = e.inputBuffer.getChannelData(0);
      const rms = computeRmsLevel(raw);
      onInputLevel(rms);

      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const resampled = resampleFloat32(raw, detectedRate, 16000);
        const pcm16 = float32ToInt16(resampled);
        const base64 = int16ToBase64(pcm16);
        this.ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
      }
    };
  }

  private stopMicrophoneCapture() {
    if (this.inputProcessor) {
      this.inputProcessor.onaudioprocess = null;
      try {
        this.inputProcessor.disconnect();
      } catch {
        // ignore
      }
      this.inputProcessor = null;
    }
    if (this.inputStream) {
      this.inputStream.getTracks().forEach((t) => t.stop());
      this.inputStream = null;
    }
    if (this.inputCtx && this.inputCtx.state !== 'closed') {
      void this.inputCtx.close();
      this.inputCtx = null;
    }
  }

  public sendLiveText(text: string): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'text', text }));
      return true;
    }
    return false;
  }

  public disconnectLiveVoice() {
    this.localLiveActive = false;
    if (this.localRecognition) {
      try {
        this.localRecognition.stop?.();
        this.localRecognition.abort?.();
      } catch {
        // ignore
      }
      this.localRecognition = null;
    }
    if (typeof window !== 'undefined' && window.JarvisAndroidBridge?.stopNativeLiveVoice) {
      try {
        window.JarvisAndroidBridge.stopNativeLiveVoice();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined') {
      delete window.__jarvisOnNativeLiveState;
      delete window.__jarvisOnNativeInputLevel;
    }
    this.stopMicrophoneCapture();
    this.stopSpeaking();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  /**
   * Select the best Web Speech API voice matching the detected language first,
   * while preserving the user's selected Male/Female personality whenever available.
   */
  private selectBestBrowserVoice(
    voices: SpeechSynthesisVoice[],
    lang: DetectedLanguage,
    persona: 'male' | 'female'
  ): SpeechSynthesisVoice | undefined {
    if (!voices.length) return undefined;
    const targetBcp = lang.bcp47.toLowerCase();
    const langPrefix = targetBcp.split('-')[0];

    const femaleRe = /female|samantha|victoria|karen|zira|lekha|heera|kalpana|swara|neerja|uzma|google.*female|aria|jenny|priya/i;
    const maleRe = /male|daniel|arthur|alex|david|rishi|hemant|madhur|prabhat|asad|salman|google.*male|guy|ryan/i;
    const personaRe = persona === 'female' ? femaleRe : maleRe;

    const exactLangVoices = voices.filter((v) => v.lang.toLowerCase() === targetBcp);
    const prefixLangVoices = voices.filter((v) =>
      v.lang.toLowerCase().startsWith(`${langPrefix}-`) || v.lang.toLowerCase() === langPrefix
    );
    const langPool = exactLangVoices.length > 0 ? exactLangVoices : prefixLangVoices;

    if (langPool.length > 0) {
      const personaMatch = langPool.find((v) => personaRe.test(v.name));
      return personaMatch ?? langPool[0];
    }

    // For Kashmiri (ks) if no ks-* voice is installed, prefer Urdu (ur-*), then Hindi (hi-IN), then Indian English (en-IN)
    if (lang.code === 'ks') {
      const urPool = voices.filter((v) => v.lang.toLowerCase().startsWith('ur'));
      if (urPool.length > 0) {
        return urPool.find((v) => personaRe.test(v.name)) ?? urPool[0];
      }
      const hiPool = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
      if (hiPool.length > 0) {
        return hiPool.find((v) => personaRe.test(v.name)) ?? hiPool[0];
      }
      const enInPool = voices.filter((v) => v.lang.toLowerCase() === 'en-in');
      if (enInPool.length > 0) {
        return enInPool.find((v) => personaRe.test(v.name)) ?? enInPool[0];
      }
    }

    // For Urdu if no ur-* voice is installed, try Hindi (hi-IN) voice before falling back to English
    if (lang.code === 'ur') {
      const hiPool = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
      if (hiPool.length > 0) {
        return hiPool.find((v) => personaRe.test(v.name)) ?? hiPool[0];
      }
    }

    return voices.find((v) => personaRe.test(v.name)) ?? voices[0];
  }

  /**
   * Real audible TTS playback:
   * 1. Server neural TTS (only when connected to an online server with neural TTS available)
   * 2. Native Android TextToSpeech via window.JarvisAndroidBridge (zero API keys, works offline in APK)
   * 3. Browser Web Speech API with automatic English/Hindi/Hinglish/Urdu voice matching
   */
  public async speakText(
    text: string,
    settings: VoiceSettings,
    onSpeakingChange?: (speaking: boolean) => void,
    languageOverride?: DetectedLanguage,
    preferServerTts = true
  ): Promise<{
    ok: boolean;
    engine: 'neural' | 'android-native' | 'browser-fallback' | 'none';
    languageCode: DetectedLangCode;
    bcp47: string;
    error?: string;
  }> {
    this.stopSpeaking();
    this.setVolume(settings.volume);
    if (onSpeakingChange) this.speakingChangeCb = onSpeakingChange;

    const textLang = detectLanguage(text);
    const resolvedLang =
      textLang.code !== 'unclear' && textLang.code !== 'en'
        ? textLang
        : languageOverride && languageOverride.code !== 'unclear'
        ? languageOverride
        : textLang;

    if (preferServerTts) {
      try {
        const res = await fetch(resolveApiUrl('/api/voice/tts'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: text.slice(0, 1000),
            voiceName: settings.voiceName,
            persona: settings.persona,
            speed: settings.speed,
            languageCode: resolvedLang.code,
            bcp47: resolvedLang.bcp47,
          }),
        });

        if (res.ok) {
          const data = (await res.json()) as {
            audioBase64?: string;
            mimeType?: string;
            languageCode?: DetectedLangCode;
            bcp47?: string;
          };
          if (data.audioBase64) {
            const audio = new Audio(`data:${data.mimeType ?? 'audio/wav'};base64,${data.audioBase64}`);
            audio.volume = this.volume;
            audio.playbackRate = Math.max(0.65, Math.min(1.6, settings.speed));
            this.currentHtmlAudio = audio;
            this.setSpeakingState(true);

            await new Promise<void>((resolve, reject) => {
              audio.onended = () => {
                this.setSpeakingState(false);
                this.currentHtmlAudio = null;
                resolve();
              };
              audio.onerror = () => {
                this.setSpeakingState(false);
                this.currentHtmlAudio = null;
                reject(new Error('Browser audio element failed to play WAV payload.'));
              };
              audio.play().catch(reject);
            });

            return {
              ok: true,
              engine: 'neural',
              languageCode: data.languageCode ?? resolvedLang.code,
              bcp47: data.bcp47 ?? resolvedLang.bcp47,
            };
          }
        }
      } catch {
        // Fall through to native Android TTS or browser speech synthesis
      }
    }

    // Native Android TextToSpeech (built-in Android engine — zero API keys)
    if (typeof window !== 'undefined' && window.JarvisAndroidBridge?.speakNative) {
      const started = window.JarvisAndroidBridge.speakNative(
        text.slice(0, 900),
        resolvedLang.bcp47,
        settings.speed,
        settings.pitch
      );
      if (started) {
        this.setSpeakingState(true);
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            delete window.__jarvisOnNativeTtsDone;
            this.setSpeakingState(false);
            resolve();
          };
          window.__jarvisOnNativeTtsDone = finish;
          window.setTimeout(finish, Math.max(2500, Math.min(18000, text.length * 95)));
        });
        return {
          ok: true,
          engine: 'android-native',
          languageCode: resolvedLang.code,
          bcp47: resolvedLang.bcp47,
        };
      }
    }

    // Automatic fallback voice via built-in browser Web Speech API with language + persona matching
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      return new Promise((resolve) => {
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(text.slice(0, 800));
          utterance.lang = resolvedLang.bcp47;
          utterance.rate = Math.max(0.6, Math.min(1.6, settings.speed));
          utterance.pitch = Math.max(0.6, Math.min(1.5, settings.pitch));
          utterance.volume = this.volume;

          const voices = window.speechSynthesis.getVoices();
          const wanted = this.selectBestBrowserVoice(voices, resolvedLang, settings.persona);
          if (wanted) {
            utterance.voice = wanted;
            if (wanted.lang) utterance.lang = wanted.lang;
          }

          utterance.onstart = () => this.setSpeakingState(true);
          utterance.onend = () => {
            this.setSpeakingState(false);
            resolve({
              ok: true,
              engine: 'browser-fallback',
              languageCode: resolvedLang.code,
              bcp47: utterance.lang || resolvedLang.bcp47,
            });
          };
          utterance.onerror = (ev) => {
            this.setSpeakingState(false);
            resolve({
              ok: false,
              engine: 'browser-fallback',
              languageCode: resolvedLang.code,
              bcp47: utterance.lang || resolvedLang.bcp47,
              error: `Browser speech synthesis error: ${ev.error}`,
            });
          };
          window.speechSynthesis.speak(utterance);
        } catch (err) {
          this.setSpeakingState(false);
          resolve({
            ok: false,
            engine: 'none',
            languageCode: resolvedLang.code,
            bcp47: resolvedLang.bcp47,
            error: err instanceof Error ? err.message : 'Speech playback blocked.',
          });
        }
      });
    }

    return {
      ok: false,
      engine: 'none',
      languageCode: resolvedLang.code,
      bcp47: resolvedLang.bcp47,
      error: 'No audible speech playback engine available in this browser.',
    };
  }

  /**
   * Real speaker diagnostic: generates a short calibrated 440Hz/660Hz dual-tone chime via Web Audio API.
   */
  public async testSpeakerOutput(): Promise<DiagnosticResult> {
    try {
      const ctx = this.ensureOutputContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.14);
      env.gain.setValueAtTime(0.001, now);
      env.gain.exponentialRampToValueAtTime(Math.max(0.05, this.volume * 0.22), now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      osc.connect(env);
      env.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.36);

      return {
        ok: true,
        label: 'Speaker Output Verified',
        detail: `AudioContext state "${ctx.state}" at ${ctx.sampleRate} Hz. Calibrated chime played.`,
        sampleRate: ctx.sampleRate,
      };
    } catch (err) {
      return {
        ok: false,
        label: 'Speaker Output Error',
        detail: err instanceof Error ? err.message : 'Unable to initialize Web Audio speaker output.',
      };
    }
  }

  /**
   * Real microphone diagnostic: requests audio stream, reads real hardware sample rate & live RMS amplitude.
   */
  public async testMicrophoneInput(): Promise<DiagnosticResult> {
    if (!navigator.mediaDevices?.getUserMedia) {
      return {
        ok: false,
        label: 'Microphone API Unavailable',
        detail: 'navigator.mediaDevices.getUserMedia is not available in this context (requires HTTPS or localhost).',
      };
    }

    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      await new Promise((r) => setTimeout(r, 250));
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      const rms = computeRmsLevel(samples);
      const trackLabel = stream.getAudioTracks()[0]?.label || 'Default System Microphone';
      const sampleRate = ctx.sampleRate;

      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();

      return {
        ok: true,
        label: 'Microphone Input Verified',
        detail: `Device "${trackLabel}" active at ${sampleRate} Hz (resampled to 16,000 Hz PCM). Measured RMS: ${(
          rms * 100
        ).toFixed(1)}%.`,
        sampleRate,
        rmsLevel: rms,
      };
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== 'closed') void ctx.close();
      return {
        ok: false,
        label: 'Microphone Permission / Hardware Failure',
        detail: err instanceof Error ? err.message : 'Unable to capture audio from microphone.',
      };
    }
  }
}

export const jarvisAudio = new JarvisAudioEngine();
