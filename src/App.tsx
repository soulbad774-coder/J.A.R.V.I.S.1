import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Cpu,
  Volume2,
  Plug,
  FolderOpen,
  Code2,
  Zap,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import {
  ActivityLogEntry,
  AssistantState,
  ChatMessage,
  ChatToolRecord,
  ManagedFile,
  MemoryEntry,
  ModuleId,
  ProactiveConfig,
  RoutineItem,
  SecurityConfig,
  TaskItem,
  UsageMetrics,
  VoiceSettings,
  WorkspaceFile,
} from './types/jarvis';
import {
  computeTaskProgress,
  hashPin,
  jarvisStorage,
} from './services/storage';
import { jarvisAudio } from './services/audioEngine';
import {
  WakeWordDiagnostics,
  WakeWordEngine,
} from './services/wakeWordEngine';
import {
  GoogleConnectedAccount,
  initGoogleWorkspaceAuth,
  subscribeGoogleAccounts,
  getConnectedGoogleAccounts,
  connectGoogleAccount,
  setDefaultGoogleAccount,
  disconnectGoogleAccount,
  getActiveGoogleAccount,
  searchGoogleDrive,
  createGoogleDriveFolder,
  uploadFileToGoogleDrive,
  searchGmailMessages,
  sendGmailMessage,
  listCalendarEvents,
  createCalendarEvent,
} from './services/googleWorkspace';
import {
  OAuthOverviewResponse,
  fetchOAuthOverview,
  executeThirdPartyAction,
} from './services/thirdPartyOAuth';
import { parseVoiceCommand } from './utils/voiceCommands';
import {
  detectLanguage,
  DetectedLangCode,
  DetectedLanguage,
  LANGUAGE_PROFILES,
} from './utils/languageDetect';
import {
  extractAutoMemories,
  mergeLearnedMemories,
  recordDailyInteractionLearning,
} from './utils/memoryLearner';
import {
  detectDeviceEnvironment,
  DeviceEnvironmentSnapshot,
  getNativeWakeServiceStatus,
  NativeWakeServiceStatus,
} from './utils/androidBridge';
import {
  fetchApiJson,
  getSavedServerUrl,
  saveServerUrl,
} from './utils/serverConfig';
import { CommandHub } from './components/CommandHub';
import { VoiceStudio } from './components/VoiceStudio';
import { MarketplaceHub } from './components/MarketplaceHub';
import { FilesVisionHub, SurroundingsRequest } from './components/FilesVisionHub';
import { DevStudioHub } from './components/DevStudioHub';
import { RoutinesMemoryHub } from './components/RoutinesMemoryHub';
import { SecurityPermissionsHub } from './components/SecurityPermissionsHub';
import {
  ActionConfirmModal,
  PendingExternalAction,
} from './components/ActionConfirmModal';

const NAV_ITEMS: Array<{
  id: ModuleId;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'command', label: 'Command', shortLabel: 'Core', icon: Cpu },
  { id: 'voice', label: 'Voice Studio', shortLabel: 'Voice', icon: Volume2 },
  { id: 'marketplace', label: 'Marketplace', shortLabel: 'Apps', icon: Plug },
  { id: 'files', label: 'Files & Vision', shortLabel: 'Files', icon: FolderOpen },
  { id: 'studio', label: 'Dev Studio', shortLabel: 'Dev', icon: Code2 },
  { id: 'routines', label: 'Routines', shortLabel: 'Auto', icon: Zap },
  { id: 'security', label: 'Settings', shortLabel: 'Settings', icon: ShieldCheck },
];

function nowClock(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function stripDataUrlBase64(dataUrl?: string): string | undefined {
  if (!dataUrl) return undefined;
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('command');
  const [assistantState, setAssistantState] = useState<AssistantState>('IDLE');
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveConnected, setLiveConnected] = useState(false);
  const [liveStatusDetail, setLiveStatusDetail] = useState('');
  const [wakeWordActive, setWakeWordActive] = useState(false);
  const [handsFreeListening, setHandsFreeListening] = useState(false);
  const [preferredLanguage, setPreferredLanguage] = useState<DetectedLanguage | null>(() => {
    try {
      const saved = window.localStorage.getItem('jarvis_preferred_lang_v1') as DetectedLangCode | null;
      if (saved && saved !== 'unclear' && LANGUAGE_PROFILES[saved]) {
        return LANGUAGE_PROFILES[saved];
      }
    } catch {
      // ignore storage failure
    }
    return null;
  });
  const [activeLanguage, setActiveLanguage] = useState<DetectedLanguage>(
    () => preferredLanguage ?? LANGUAGE_PROFILES.en
  );
  const [surroundingsRequest, setSurroundingsRequest] = useState<SurroundingsRequest | null>(null);
  const [nativeWakeStatus, setNativeWakeStatus] = useState<NativeWakeServiceStatus>(() =>
    getNativeWakeServiceStatus(undefined, false)
  );
  const [wakeDiagnostics, setWakeDiagnostics] = useState<WakeWordDiagnostics>({
    state: 'OFF',
    micPermission: 'prompt',
    speechApiSupported: false,
    micStreamActive: false,
    inputLevel: 0,
    engineLabel: 'Initializing...',
    lastHeardTranscript: '',
    lastWakeAt: null,
    detectionCount: 0,
    restartCount: 0,
    lastError: null,
    backgroundCapable: false,
    detail: 'Ready. Enable "Hey Jarvis" to initialize hands-free standby monitoring.',
  });
  const [serverHealthy, setServerHealthy] = useState<boolean | null>(null);
  const [serverUrl, setServerUrl] = useState<string>(() => getSavedServerUrl());

  // Connected Accounts State (Real Google Workspace 1P + Real 3P OAuth)
  const [googleAccounts, setGoogleAccounts] = useState<GoogleConnectedAccount[]>(() =>
    getConnectedGoogleAccounts()
  );
  const [oauthOverview, setOauthOverview] = useState<OAuthOverviewResponse | null>(null);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingExternalAction | null>(null);
  const [executingExternal, setExecutingExternal] = useState(false);

  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => jarvisStorage.getVoice());
  const [tasks, setTasks] = useState<TaskItem[]>(() => jarvisStorage.getTasks());
  const [routines, setRoutines] = useState<RoutineItem[]>(() => jarvisStorage.getRoutines());
  const [memories, setMemories] = useState<MemoryEntry[]>(() => jarvisStorage.getMemories());
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>(() =>
    jarvisStorage.getWorkspaceFiles()
  );
  const [managedFiles, setManagedFiles] = useState<ManagedFile[]>(() =>
    jarvisStorage.getManagedFiles()
  );
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>(() =>
    jarvisStorage.getActivity()
  );
  const [security, setSecurity] = useState<SecurityConfig>(() => jarvisStorage.getSecurity());
  const [proactive, setProactive] = useState<ProactiveConfig>(() => jarvisStorage.getProactive());
  const [usage, setUsage] = useState<UsageMetrics>(() => jarvisStorage.getUsage());

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: 'J.A.R.V.I.S. online, sir. All local subsystems are ready. Use Start Live Voice for real-time conversation, enable Hey Jarvis for hands-free wake detection, or connect apps in the Marketplace.',
      timestamp: nowClock(),
      source: 'local',
    },
  ]);

  const [deviceEnv, setDeviceEnv] = useState<DeviceEnvironmentSnapshot>({
    platform: 'desktop-browser',
    online: true,
    batterySupported: false,
    batteryLevel: null,
    batteryCharging: null,
    nativeBridgeDetected: false,
    speechRecognitionSupported: false,
    speechSynthesisSupported: false,
    mediaDevicesSupported: false,
    userAgentSummary: 'Detecting...',
  });

  // Unlock PIN screen draft
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Refs for clean async callbacks without stale closures
  const wakeEngineRef = useRef<WakeWordEngine | null>(null);
  const wakeActiveRef = useRef(false);
  const wakeWasActiveBeforeLiveRef = useRef(false);
  const activeLanguageRef = useRef<DetectedLanguage>(LANGUAGE_PROFILES.en);
  const voiceSettingsRef = useRef(voiceSettings);
  const serverHealthyRef = useRef<boolean | null>(serverHealthy);
  const lastAssistantReplyRef = useRef(messages[0].text);
  const liveOutputBufferRef = useRef('');
  const handleSendCommandRef = useRef<
    (rawText: string, source?: 'text' | 'voice') => Promise<void>
  >(async () => {});

  useEffect(() => {
    voiceSettingsRef.current = voiceSettings;
  }, [voiceSettings]);

  useEffect(() => {
    serverHealthyRef.current = serverHealthy;
  }, [serverHealthy]);

  useEffect(() => {
    activeLanguageRef.current = activeLanguage;
    wakeEngineRef.current?.setLanguage(
      activeLanguage.code === 'ur' || activeLanguage.code === 'ks'
        ? 'ur-PK'
        : activeLanguage.code === 'hi' || activeLanguage.code === 'hinglish'
        ? 'hi-IN'
        : 'en-US'
    );
  }, [activeLanguage]);

  const appendActivity = useCallback(
    (
      category: ActivityLogEntry['category'],
      action: string,
      detail: string,
      outcome: ActivityLogEntry['outcome']
    ) => {
      setActivityLogs((prev) => {
        const next: ActivityLogEntry[] = [
          {
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: nowClock(),
            category,
            action,
            detail,
            outcome,
          },
          ...prev,
        ].slice(0, 80);
        jarvisStorage.saveActivity(next);
        return next;
      });
    },
    []
  );

  const recordUsage = useCallback((promptTokens: number, outputTokens: number) => {
    setUsage((prev) => {
      const next: UsageMetrics = {
        ...prev,
        promptTokens: prev.promptTokens + promptTokens,
        outputTokens: prev.outputTokens + outputTokens,
        aiRequests: prev.aiRequests + 1,
      };
      jarvisStorage.saveUsage(next);
      return next;
    });
  }, []);

  const incrementLocalCommandCount = useCallback(() => {
    setUsage((prev) => {
      const next = { ...prev, localCommandsHandled: prev.localCommandsHandled + 1 };
      jarvisStorage.saveUsage(next);
      return next;
    });
  }, []);

  const refreshOAuthOverview = useCallback(async () => {
    setOauthLoading(true);
    try {
      const overview = await fetchOAuthOverview();
      setOauthOverview(overview);
    } catch {
      // Server might be restarting
    } finally {
      setOauthLoading(false);
    }
  }, []);

  // Google Workspace multi-account lifecycle + 3P OAuth server status
  useEffect(() => {
    const unsubAuth = initGoogleWorkspaceAuth();
    const unsubAccounts = subscribeGoogleAccounts(() => {
      setGoogleAccounts(getConnectedGoogleAccounts());
    });
    void refreshOAuthOverview();
    return () => {
      unsubAuth();
      unsubAccounts();
    };
  }, [refreshOAuthOverview]);

  const pushMessage = useCallback((msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    if (msg.role === 'assistant') {
      lastAssistantReplyRef.current = msg.text;
    }
    setMessages((prev) => [
      ...prev.slice(-40),
      {
        ...msg,
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowClock(),
      },
    ]);
  }, []);

  const speakIfDesired = useCallback(
    async (
      text: string,
      force = false,
      languageOverride?: DetectedLanguage,
      awaitCommandAfter = false
    ) => {
      const cfg = voiceSettingsRef.current;
      const shouldSpeak = force || cfg.autoSpeakResponses;

      if (!shouldSpeak) {
        if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
          if (awaitCommandAfter) {
            wakeEngineRef.current?.resumeAfterAssistantSpeech(true);
          } else {
            wakeEngineRef.current?.returnToStandby();
          }
        }
        return;
      }

      const lang =
        languageOverride && languageOverride.code !== 'unclear'
          ? languageOverride
          : activeLanguageRef.current;

      // Pause WakeWordEngine cleanly BEFORE speaking so it never hears its own TTS output
      if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
        wakeEngineRef.current?.pauseForAssistantSpeech();
      }

      setAssistantState('SPEAKING');
      try {
        await jarvisAudio.speakText(
          text,
          cfg,
          (speaking) => {
            setAssistantState((cur) =>
              speaking
                ? 'SPEAKING'
                : cur === 'SPEAKING'
                ? wakeActiveRef.current
                  ? 'LISTENING'
                  : 'IDLE'
                : cur
            );
          },
          lang,
          serverHealthyRef.current === true
        );
      } finally {
        if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
          wakeEngineRef.current?.resumeAfterAssistantSpeech(awaitCommandAfter);
        }
      }
    },
    []
  );

  // Initialize dedicated WakeWordEngine once on mount
  useEffect(() => {
    const engine = new WakeWordEngine({
      onDiagnosticsChange: (diag) => {
        setWakeDiagnostics(diag);
        const isActive =
          diag.state === 'INITIALIZING' ||
          diag.state === 'STANDBY' ||
          diag.state === 'WAKE_DETECTED' ||
          diag.state === 'LISTENING_COMMAND' ||
          diag.state === 'PROCESSING';
        wakeActiveRef.current = isActive;
        setWakeWordActive(isActive);
        setHandsFreeListening(diag.state === 'LISTENING_COMMAND');

        if (diag.state === 'ERROR') {
          setAssistantState('ERROR');
          setLiveStatusDetail(diag.lastError || diag.detail);
        } else if (diag.state === 'LISTENING_COMMAND') {
          setAssistantState('LISTENING');
          setLiveStatusDetail('Awake ("Yes, sir.") — speak your command now.');
        } else if (diag.state === 'STANDBY') {
          setAssistantState((cur) => (cur === 'SPEAKING' || cur === 'THINKING' ? cur : 'LISTENING'));
          setLiveStatusDetail(diag.detail);
        } else if (diag.state === 'OFF') {
          setAssistantState((cur) => (cur === 'LISTENING' ? 'IDLE' : cur));
        }
      },
      onInputLevel: (rms) => {
        setAudioLevel(rms);
      },
      onWakePhraseDetected: (exactPhrase, inlineCommand) => {
        const lang = detectLanguage(inlineCommand || exactPhrase);
        if (lang.code !== 'unclear') {
          setActiveLanguage(lang);
        }

        if (inlineCommand) {
          appendActivity('voice', 'Hey Jarvis Detected', `Inline command: "${inlineCommand}"`, 'success');
          void handleSendCommandRef.current(`${exactPhrase} ${inlineCommand}`, 'voice');
          return;
        }

        // Exact "Hey Jarvis" -> Immediately reply "Yes, sir." and listen for user's command hands-free
        const reply =
          lang.code === 'hi'
            ? 'जी सर, बताइए।'
            : lang.code === 'ur'
            ? 'جی سر، فرمائیے۔'
            : 'Yes, sir.';
        pushMessage({ role: 'user', text: exactPhrase || 'Hey Jarvis', source: 'voice' });
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        appendActivity('voice', 'Wake Word Detected', `"${exactPhrase}" → "${reply}"`, 'success');
        void speakIfDesired(reply, true, lang, true);
      },
      onHandsFreeCommandCaptured: (transcript) => {
        appendActivity('voice', 'Hands-Free Command', transcript, 'info');
        void handleSendCommandRef.current(transcript, 'voice');
      },
    });

    wakeEngineRef.current = engine;
    setWakeDiagnostics(engine.getDiagnostics());
    void engine.refreshPermission();

    return () => {
      engine.stop();
      wakeEngineRef.current = null;
    };
  }, [appendActivity, pushMessage, speakIfDesired]);

  const probeServerHealth = useCallback(async (targetUrl?: string) => {
    const res = await fetchApiJson<{ intelligenceReady?: boolean }>('/api/health', {
      timeoutMs: 7000,
      overrideBaseUrl: targetUrl !== undefined ? targetUrl : serverUrl,
      cache: 'no-store',
    });
    const healthy = Boolean(res.ok && res.data?.intelligenceReady);
    setServerHealthy(healthy);
    return healthy;
  }, [serverUrl]);

  // Probe server health and device capabilities on mount & whenever serverUrl changes
  useEffect(() => {
    let active = true;
    fetchApiJson<{ intelligenceReady?: boolean }>('/api/health', {
      timeoutMs: 7000,
      overrideBaseUrl: serverUrl,
      cache: 'no-store',
    })
      .then((res) => {
        if (active) setServerHealthy(Boolean(res.ok && res.data?.intelligenceReady));
      })
      .catch(() => {
        if (active) setServerHealthy(false);
      });

    const refreshEnv = () => {
      detectDeviceEnvironment().then((snap) => {
        if (!active) return;
        setDeviceEnv(snap);
        const wakeStatus = getNativeWakeServiceStatus(
          window.JarvisAndroidBridge,
          snap.speechRecognitionSupported
        );
        setNativeWakeStatus(wakeStatus);
        if (wakeStatus.mode === 'native-android-foreground-service' && wakeStatus.running) {
          wakeActiveRef.current = true;
          setWakeWordActive(true);
        }
      });
    };
    refreshEnv();

    const handleOnline = () => refreshEnv();
    const handleOffline = () => refreshEnv();
    const handleVisibility = () => {
      if (document.hidden && wakeActiveRef.current && !window.JarvisAndroidBridge) {
        setLiveStatusDetail(
          'Tab minimized: web browsers suspend mic access in background. Install the Native Android 15 APK foreground service for background wake listening.'
        );
      } else if (!document.hidden && wakeActiveRef.current && !window.JarvisAndroidBridge) {
        setLiveStatusDetail('Standby active — listening for "Hey Jarvis" hands-free.');
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      jarvisAudio.disconnectLiveVoice();
    };
  }, []);

  // State persistence wrappers
  const handleSaveVoiceSettings = useCallback((next: VoiceSettings) => {
    setVoiceSettings(next);
    jarvisStorage.saveVoice(next);
    jarvisAudio.setVolume(next.volume);
  }, []);

  const handleUpdateTasks = useCallback((next: TaskItem[]) => {
    setTasks(next);
    jarvisStorage.saveTasks(next);
  }, []);

  const handleUpdateRoutines = useCallback((next: RoutineItem[]) => {
    setRoutines(next);
    jarvisStorage.saveRoutines(next);
  }, []);

  const handleUpdateMemories = useCallback((next: MemoryEntry[]) => {
    setMemories(next);
    jarvisStorage.saveMemories(next);
  }, []);

  const handleUpdateWorkspaceFiles = useCallback((next: WorkspaceFile[]) => {
    setWorkspaceFiles(next);
    jarvisStorage.saveWorkspaceFiles(next);
  }, []);

  const handleUpdateManagedFiles = useCallback((next: ManagedFile[]) => {
    setManagedFiles(next);
    jarvisStorage.saveManagedFiles(next);
  }, []);

  const handleUpdateSecurity = useCallback((next: SecurityConfig) => {
    setSecurity(next);
    jarvisStorage.saveSecurity(next);
  }, []);

  const handleUpdateProactive = useCallback((next: ProactiveConfig) => {
    setProactive(next);
    jarvisStorage.saveProactive(next);
  }, []);

  // Google Workspace Connect / Switch / Disconnect handlers
  const handleConnectGoogle = useCallback(async () => {
    const account = await connectGoogleAccount();
    appendActivity(
      'tool',
      'Google Account Connected',
      `${account.email} authorized for Gmail, Drive, Docs, Sheets, Calendar & Contacts`,
      'success'
    );
  }, [appendActivity]);

  const handleSetDefaultGoogle = useCallback(
    (email: string) => {
      setDefaultGoogleAccount(email);
      appendActivity('tool', 'Active Google Account Switched', email, 'info');
    },
    [appendActivity]
  );

  const handleDisconnectGoogle = useCallback(
    async (email?: string) => {
      await disconnectGoogleAccount(email);
      appendActivity(
        'tool',
        'Google Account Disconnected',
        email ?? 'All Google accounts cleared from memory',
        'info'
      );
    },
    [appendActivity]
  );

  // Locate a local file in Managed Files (photos, docs, PDFs, videos, ZIPs) or Dev Studio workspace (e.g., demo.html)
  const findLocalFile = useCallback(
    (nameHint?: string) => {
      const hint = (nameHint || '').trim().toLowerCase();
      if (hint) {
        const wsExact = workspaceFiles.find((f) => f.name.toLowerCase() === hint || f.name.toLowerCase().includes(hint));
        if (wsExact) {
          return {
            name: wsExact.name,
            mimeType: wsExact.name.endsWith('.html') ? 'text/html' : 'text/plain',
            textContent: wsExact.content,
            contentBase64: undefined as string | undefined,
          };
        }
        const mfExact = managedFiles.find((f) => f.name.toLowerCase() === hint || f.name.toLowerCase().includes(hint));
        if (mfExact) {
          return {
            name: mfExact.name,
            mimeType: mfExact.mimeType,
            textContent: mfExact.textContent,
            contentBase64: stripDataUrlBase64(mfExact.dataUrl),
          };
        }
      }
      // Fallback: latest managed file if user said "this document" / "this video" / "these photos"
      if (managedFiles.length > 0) {
        const latest = managedFiles[0];
        return {
          name: latest.name,
          mimeType: latest.mimeType,
          textContent: latest.textContent,
          contentBase64: stripDataUrlBase64(latest.dataUrl),
        };
      }
      if (workspaceFiles.length > 0) {
        const latestWs = workspaceFiles[0];
        return {
          name: latestWs.name,
          mimeType: latestWs.name.endsWith('.html') ? 'text/html' : 'text/plain',
          textContent: latestWs.content,
          contentBase64: undefined as string | undefined,
        };
      }
      return null;
    },
    [managedFiles, workspaceFiles]
  );

  // Execute verified external action (Google Workspace 1P or Server-Side 3P OAuth) with live Task tracking
  const runVerifiedExternalAction = useCallback(
    async (action: PendingExternalAction, chosenAccountId: string) => {
      setExecutingExternal(true);
      setAssistantState('EXECUTING');

      const taskId = `task-ext-${Date.now()}`;
      const baseCheckpoints = [
        { id: `${taskId}-1`, label: `Verify ${action.serviceLabel} account (${chosenAccountId})`, completed: true },
        { id: `${taskId}-2`, label: `Execute ${action.title} via official API`, completed: false },
        { id: `${taskId}-3`, label: 'Confirm API response & report outcome', completed: false },
      ];

      const newTask: TaskItem = {
        id: taskId,
        title: action.title,
        description: `${action.serviceLabel} · Account: ${chosenAccountId}`,
        priority: 'high',
        status: 'running',
        progress: computeTaskProgress(baseCheckpoints),
        checkpoints: baseCheckpoints,
        logs: [`[${nowClock()}] Confirmed by operator. Calling official ${action.serviceLabel} API...`],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setTasks((prev) => {
        const next = [newTask, ...prev];
        jarvisStorage.saveTasks(next);
        return next;
      });

      const finishTask = (ok: boolean, detail: string) => {
        setTasks((prev) => {
          const next = prev.map((t) => {
            if (t.id !== taskId) return t;
            const cps = t.checkpoints.map((cp) => ({ ...cp, completed: ok ? true : cp.completed }));
            return {
              ...t,
              status: ok ? ('completed' as const) : ('failed' as const),
              progress: ok ? 100 : t.progress,
              checkpoints: cps,
              logs: [...t.logs, `[${nowClock()}] ${detail}`],
              updatedAt: new Date().toISOString(),
            };
          });
          jarvisStorage.saveTasks(next);
          return next;
        });
      };

      try {
        let verifiedMessage = '';

        if (action.providerType === 'google') {
          if (action.actionName === 'drive_search_files') {
            const files = await searchGoogleDrive(chosenAccountId, String(action.params.query ?? ''));
            verifiedMessage =
              files.length > 0
                ? `Found ${files.length} file(s) in Google Drive (${chosenAccountId}):\n` +
                  files.map((f) => `• ${f.name} (${f.mimeType.split('.').pop()})`).join('\n')
                : `No matching files were found in Google Drive (${chosenAccountId}) for "${String(action.params.query ?? '')}".`;
          } else if (action.actionName === 'drive_create_folder') {
            const folderName = String(action.params.folderName || 'J.A.R.V.I.S. Folder');
            const created = await createGoogleDriveFolder(chosenAccountId, folderName);
            let uploadNote = '';
            const uploadHint = String(action.params.uploadFileName || '').trim();
            if (uploadHint) {
              const localFile = findLocalFile(uploadHint);
              if (localFile) {
                const uploaded = await uploadFileToGoogleDrive(chosenAccountId, {
                  name: localFile.name,
                  mimeType: localFile.mimeType,
                  contentBase64: localFile.contentBase64,
                  textContent: localFile.textContent,
                  parentFolderId: created.id,
                });
                uploadNote = ` Uploaded "${uploaded.name}" into the folder.`;
              } else {
                uploadNote = ` Note: "${uploadHint}" was not found in Files & Vision or Dev Studio, so only the folder was created.`;
              }
            }
            verifiedMessage = `Verified: Created Google Drive folder "${created.name}" in ${chosenAccountId}.${uploadNote}`;
          } else if (action.actionName === 'gmail_search_inbox') {
            const items = await searchGmailMessages(chosenAccountId, String(action.params.query ?? ''));
            verifiedMessage =
              items.length > 0
                ? `Found ${items.length} message(s) in Gmail (${chosenAccountId}):\n` +
                  items.map((m) => `• ${m.subject} — ${m.from}`).join('\n')
                : `No messages matched "${String(action.params.query ?? '')}" in Gmail (${chosenAccountId}).`;
          } else if (action.actionName === 'gmail_send_email') {
            const attachName = String(action.params.attachmentName || '').trim();
            let attachment: { name: string; mimeType: string; contentBase64: string } | undefined;
            if (attachName) {
              const localFile = findLocalFile(attachName);
              if (localFile) {
                const base64 =
                  localFile.contentBase64 ||
                  btoa(unescape(encodeURIComponent(localFile.textContent || '')));
                attachment = {
                  name: localFile.name,
                  mimeType: localFile.mimeType,
                  contentBase64: base64,
                };
              }
            }
            const sent = await sendGmailMessage(chosenAccountId, {
              to: String(action.params.to ?? ''),
              subject: String(action.params.subject ?? ''),
              body: String(action.params.body ?? ''),
              attachment,
            });
            verifiedMessage = `Verified: Email sent from ${chosenAccountId} to ${String(action.params.to)} (Message ID: ${sent.id})${attachment ? ` with attachment "${attachment.name}"` : ''}.`;
          } else if (action.actionName === 'calendar_list_events') {
            const events = await listCalendarEvents(chosenAccountId);
            verifiedMessage =
              events.length > 0
                ? `Upcoming Google Calendar events (${chosenAccountId}):\n` +
                  events.map((e) => `• ${e.summary} — ${e.start}`).join('\n')
                : `No upcoming events found in Google Calendar (${chosenAccountId}).`;
          } else if (action.actionName === 'calendar_create_event') {
            const ev = await createCalendarEvent(chosenAccountId, {
              summary: String(action.params.summary ?? 'J.A.R.V.I.S. Event'),
              startIso: String(action.params.startIso ?? ''),
              endIso: action.params.endIso ? String(action.params.endIso) : undefined,
              description: action.params.description ? String(action.params.description) : undefined,
            });
            verifiedMessage = `Verified: Created Google Calendar event "${ev.summary}" in ${chosenAccountId}.`;
          }
        } else {
          // Server-side verified 3P OAuth execution (GitHub, YouTube, etc.)
          const execParams = { ...action.params };
          if (action.actionName === 'github_upload_file') {
            const filePath = String(execParams.filePath || 'demo.html');
            const localFile = findLocalFile(filePath);
            execParams.content =
              localFile?.textContent ??
              `<!doctype html>\n<html><head><title>${filePath}</title></head><body><h1>Uploaded via J.A.R.V.I.S.</h1></body></html>`;
          } else if (action.actionName === 'youtube_upload_video') {
            const videoFile = findLocalFile(String(execParams.fileName || ''));
            if (!videoFile?.contentBase64) {
              throw new Error(
                'No video file was found in Files & Vision. Upload a video file there first, then retry.'
              );
            }
            execParams.contentBase64 = videoFile.contentBase64;
            execParams.mimeType = videoFile.mimeType || 'video/mp4';
          }

          const apiRes = await executeThirdPartyAction({
            providerId: action.providerId,
            action: action.actionName,
            accountId: chosenAccountId,
            params: execParams,
          });
          if (!apiRes.ok) {
            throw new Error(apiRes.error || apiRes.summary);
          }
          verifiedMessage = apiRes.summary;
        }

        finishTask(true, verifiedMessage);
        setPendingAction(null);
        pushMessage({
          role: 'assistant',
          text: verifiedMessage,
          source: 'local',
          tools: [
            {
              name: action.actionName,
              args: action.params,
              status: 'executed',
              summary: verifiedMessage.slice(0, 140),
            },
          ],
        });
        appendActivity('tool', action.title, verifiedMessage.slice(0, 120), 'success');
        setAssistantState(liveConnected || wakeActiveRef.current ? 'LISTENING' : 'IDLE');
        void speakIfDesired(verifiedMessage, false);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'External API execution failed.';
        finishTask(false, `Failed: ${errMsg}`);
        setPendingAction(null);
        pushMessage({
          role: 'system',
          text: `${action.serviceLabel} API Error: ${errMsg}`,
          source: 'local',
        });
        appendActivity('tool', `${action.title} Failed`, errMsg, 'error');
        setAssistantState('ERROR');
        if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
          wakeEngineRef.current?.returnToStandby();
        }
      } finally {
        setExecutingExternal(false);
      }
    },
    [appendActivity, findLocalFile, liveConnected, pushMessage, speakIfDesired]
  );

  const stopWakeWord = useCallback(() => {
    wakeActiveRef.current = false;
    setWakeWordActive(false);
    setHandsFreeListening(false);
    if (window.JarvisAndroidBridge?.stopWakeWordService) {
      try {
        window.JarvisAndroidBridge.stopWakeWordService();
        setNativeWakeStatus(
          getNativeWakeServiceStatus(window.JarvisAndroidBridge, deviceEnv.speechRecognitionSupported)
        );
      } catch {
        // ignore native stop error
      }
    }
    wakeEngineRef.current?.stop();
  }, [deviceEnv.speechRecognitionSupported]);

  const handleStopSpeaking = useCallback(() => {
    jarvisAudio.stopSpeaking();
    setAudioLevel(0);
    setAssistantState((cur) =>
      cur === 'SPEAKING' ? (liveConnected || wakeActiveRef.current ? 'LISTENING' : 'IDLE') : cur
    );
    if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
      wakeEngineRef.current?.returnToStandby();
    }
    appendActivity('voice', 'Audio Output Halted', 'Operator stopped speech playback', 'info');
  }, [appendActivity, liveConnected]);

  // Conflict-free Start Live Voice toggle
  const handleToggleLiveVoice = useCallback(async () => {
    if (!security.microphoneAllowed) {
      setAssistantState('ERROR');
      setLiveStatusDetail('Microphone blocked in Security Center.');
      return;
    }

    if (liveConnected) {
      jarvisAudio.disconnectLiveVoice();
      setLiveConnected(false);
      setAudioLevel(0);
      setAssistantState('IDLE');
      setLiveStatusDetail('Real-time audio stream closed.');
      appendActivity('voice', 'Live Voice Disconnected', 'Ended 16kHz/24kHz audio stream', 'info');

      // Automatically restore Hey Jarvis standby if it was paused for Live Voice
      if (wakeWasActiveBeforeLiveRef.current) {
        wakeWasActiveBeforeLiveRef.current = false;
        if (window.JarvisAndroidBridge?.resumeWakeWordStandby) {
          window.JarvisAndroidBridge.resumeWakeWordStandby();
        } else {
          void wakeEngineRef.current?.resumeFromLiveVoice();
        }
      }
      return;
    }

    // Release Hey Jarvis mic hardware cleanly BEFORE starting Live Voice so zero mic conflicts occur
    if (wakeActiveRef.current) {
      wakeWasActiveBeforeLiveRef.current = true;
      if (window.JarvisAndroidBridge?.pauseWakeWordForLiveVoice) {
        window.JarvisAndroidBridge.pauseWakeWordForLiveVoice();
      } else {
        wakeEngineRef.current?.pauseForLiveVoice();
      }
    }

    await jarvisAudio.connectLiveVoice(
      voiceSettingsRef.current,
      {
        onStatusChange: (status, detail) => {
          setLiveStatusDetail(detail ?? '');
          if (status === 'connecting') {
            setAssistantState('THINKING');
          } else if (status === 'connected') {
            setLiveConnected(true);
            setAssistantState('LISTENING');
            appendActivity('voice', 'Live Voice Connected', detail ?? 'Streaming active', 'success');
          } else if (status === 'error') {
            setLiveConnected(false);
            setAudioLevel(0);
            setAssistantState('ERROR');
            appendActivity('voice', 'Live Voice Error', detail ?? 'Stream failed', 'error');
          } else {
            setLiveConnected(false);
            setAudioLevel(0);
            setAssistantState((cur) => (cur === 'SLEEPING' ? 'SLEEPING' : 'IDLE'));
          }
        },
        onInputLevel: (rms) => {
          setAudioLevel(Math.min(1, rms * 4.5));
        },
        onOutputLevel: (rms) => {
          setAudioLevel(Math.min(1, rms * 3.8));
        },
        onInputTranscript: (text) => {
          const cleaned = text.trim();
          if (cleaned) {
            const detected = detectLanguage(cleaned);
            if (detected.code !== 'unclear') {
              setActiveLanguage(detected);
            }
            pushMessage({ role: 'user', text: cleaned, source: 'voice' });
          }
        },
        onOutputTranscript: (text) => {
          liveOutputBufferRef.current += text;
        },
        onSpeakingChange: (speaking) => {
          setAssistantState((cur) =>
            speaking ? 'SPEAKING' : cur === 'SPEAKING' ? 'LISTENING' : cur
          );
        },
        onInterrupted: () => {
          setAssistantState('LISTENING');
          appendActivity('voice', 'Speech Interrupted', 'Operator interrupted live response', 'info');
        },
        onTurnComplete: () => {
          const spoken = liveOutputBufferRef.current.trim();
          liveOutputBufferRef.current = '';
          if (spoken) {
            pushMessage({ role: 'assistant', text: spoken, source: 'voice' });
          }
        },
      },
      {
        useServerStream: serverHealthy === true,
        languageBcp47: activeLanguageRef.current.bcp47,
        onLocalCommand: (spoken) => {
          void handleSendCommandRef.current(spoken, 'voice');
        },
      }
    );
  }, [appendActivity, liveConnected, pushMessage, security.microphoneAllowed, serverHealthy]);

  const handleRunRoutine = useCallback(
    (routine: RoutineItem) => {
      const ts = nowClock();
      handleUpdateRoutines(
        routines.map((r) =>
          r.id === routine.id ? { ...r, lastRunAt: ts, runCount: r.runCount + 1 } : r
        )
      );

      if (routine.name.toLowerCase().includes('night')) {
        jarvisAudio.disconnectLiveVoice();
        stopWakeWord();
        setLiveConnected(false);
        handleUpdateSecurity({ ...security, privacyMode: true });
      } else if (routine.name.toLowerCase().includes('work')) {
        setActiveModule('studio');
      }

      if (security.memoryEnabled && !security.privacyMode) {
        setMemories((prev) => {
          const learned = recordDailyInteractionLearning(prev, {
            routineName: routine.name,
            topic: 'routine',
          });
          if (learned.summaryUpdated) {
            jarvisStorage.saveMemories(learned.nextMemories);
            return learned.nextMemories;
          }
          return prev;
        });
      }

      const activeCount = tasks.filter((t) => t.status === 'queued' || t.status === 'running').length;
      const summary = `Executed routine "${routine.name}", sir. Completed ${routine.actions.length} local step(s). Currently ${activeCount} queued/active task(s).`;
      pushMessage({ role: 'assistant', text: summary, source: 'local' });
      appendActivity('routine', `Routine Executed: ${routine.name}`, routine.actions.join(' · '), 'success');
      void speakIfDesired(summary, false);
    },
    [
      appendActivity,
      handleUpdateRoutines,
      handleUpdateSecurity,
      pushMessage,
      routines,
      security,
      speakIfDesired,
      stopWakeWord,
      tasks,
    ]
  );

  // Build real connected services summary for J.A.R.V.I.S. AI context
  const buildConnectedServicesContext = useCallback((): string[] => {
    const list: string[] = ['J.A.R.V.I.S. Local Core'];
    if (googleAccounts.length > 0) {
      const emails = googleAccounts.map((a) => `${a.email}${a.isDefault ? ' (default)' : ''}`).join(', ');
      list.push(
        `Google Workspace (Gmail, Google Drive, Google Docs, Google Sheets, Google Calendar, Google Contacts) [connected accounts: ${emails}]`
      );
    }
    for (const acc of oauthOverview?.accounts ?? []) {
      list.push(`${acc.providerId} [${acc.handle}${acc.isDefault ? ' (default)' : ''}]`);
    }
    return list;
  }, [googleAccounts, oauthOverview]);

  const handleSendCommand = useCallback(
    async (rawText: string, source: 'text' | 'voice' = 'text') => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      pushMessage({ role: 'user', text: trimmed, source });

      // 1. Check deterministic local zero-cost voice commands & detect language
      const parsed = parseVoiceCommand(trimmed, preferredLanguage);
      if (parsed.detectedLanguage.code !== 'unclear') {
        setActiveLanguage(parsed.detectedLanguage);
      }

      // 1b. Auto-learn personal facts, preferences, Kashmiri vocabulary, and daily habits into Memory
      if (security.memoryEnabled && !security.privacyMode) {
        const candidates = extractAutoMemories(trimmed);
        setMemories((prev) => {
          const merged = mergeLearnedMemories(prev, candidates);
          const habitUpdated = recordDailyInteractionLearning(merged.next, {
            topic:
              parsed.type === 'none'
                ? parsed.detectedLanguage.code === 'ks'
                  ? 'Kashmiri'
                  : 'conversation'
                : parsed.type,
          });
          const finalMemories = habitUpdated.nextMemories;
          if (merged.added.length > 0 || habitUpdated.summaryUpdated) {
            jarvisStorage.saveMemories(finalMemories);
          }
          if (merged.added.length > 0) {
            appendActivity(
              'tool',
              'Auto-Learned Memory',
              merged.added.map((c) => c.title).join(', '),
              'success'
            );
          }
          return finalMemories;
        });
      }

      if (parsed.type === 'switch_language' && parsed.targetLanguage) {
        incrementLocalCommandCount();
        const target = parsed.targetLanguage;
        setPreferredLanguage(target);
        setActiveLanguage(target);
        try {
          window.localStorage.setItem('jarvis_preferred_lang_v1', target.code);
        } catch {
          // ignore storage failure
        }
        const reply = parsed.localResponse ?? `Switched language to ${target.label}, sir.`;
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        appendActivity('voice', 'Language Switched', target.label, 'success');
        void speakIfDesired(reply, source === 'voice' || target.code === 'ks', target, false);
        return;
      }

      if (parsed.type === 'learn_kashmiri' && parsed.kashmiriTerm && parsed.kashmiriMeaning) {
        incrementLocalCommandCount();
        setActiveLanguage(LANGUAGE_PROFILES.ks);
        const reply =
          parsed.localResponse ??
          `Shukriya janaab! Me yaad thov — "${parsed.kashmiriTerm}" means "${parsed.kashmiriMeaning}".`;
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        appendActivity(
          'tool',
          'Kashmiri Vocabulary Learned',
          `${parsed.kashmiriTerm} = ${parsed.kashmiriMeaning}`,
          'success'
        );
        void speakIfDesired(reply, source === 'voice', LANGUAGE_PROFILES.ks, false);
        return;
      }

      if (parsed.type === 'view_surroundings') {
        incrementLocalCommandCount();
        const prompt =
          parsed.surroundingsPrompt ||
          'Describe the user surroundings clearly: objects, environment, visible text, and key details.';
        setActiveModule('files');
        setSurroundingsRequest({
          id: Date.now(),
          prompt,
          facing: 'environment',
        });
        const reply =
          parsed.localResponse ??
          'Opening your mobile camera to view your surroundings now, sir.';
        pushMessage({
          role: 'assistant',
          text: reply,
          source: 'local',
          tools: [
            {
              name: 'view_surroundings',
              args: { facing: 'environment', prompt },
              status: 'executed',
              summary: 'Activated mobile camera to scan surroundings',
            },
          ],
        });
        appendActivity('files', 'Surroundings Camera Requested', prompt.slice(0, 80), 'info');
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (parsed.type === 'unclear') {
        incrementLocalCommandCount();
        const reply =
          parsed.localResponse ??
          'I did not clearly catch your preferred language, sir. Would you like to continue in English, Kashmiri (Koshur), Hindi, Hinglish, or Urdu?';
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        appendActivity('voice', 'Language Clarification', 'Asked operator for preferred language', 'info');
        void speakIfDesired(reply, source === 'voice', LANGUAGE_PROFILES.en, false);
        return;
      }

      if (parsed.type === 'wake') {
        incrementLocalCommandCount();
        const reply = parsed.localResponse ?? 'Yes, sir.';
        setAssistantState(wakeActiveRef.current ? 'LISTENING' : 'IDLE');
        setLiveStatusDetail('Wake phrase recognized — listening for your command.');
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        appendActivity('voice', 'Wake Command', `"${trimmed}" → "${reply}"`, 'success');
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, wakeActiveRef.current);
        return;
      }

      if (parsed.type === 'sleep') {
        incrementLocalCommandCount();
        jarvisAudio.disconnectLiveVoice();
        stopWakeWord();
        setLiveConnected(false);
        setAssistantState('SLEEPING');
        const reply = parsed.localResponse ?? 'Entering sleep mode, sir.';
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        appendActivity('voice', 'Sleep Mode', 'J.A.R.V.I.S. entered standby sleep', 'info');
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (parsed.type === 'stop_listening') {
        incrementLocalCommandCount();
        jarvisAudio.disconnectLiveVoice();
        stopWakeWord();
        setLiveConnected(false);
        setAssistantState('IDLE');
        const reply = parsed.localResponse ?? 'Listening paused, sir.';
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (parsed.type === 'continue_listening') {
        incrementLocalCommandCount();
        const reply = parsed.localResponse ?? 'Resuming voice monitoring, sir.';
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        void handleToggleLiveVoice();
        return;
      }

      if (parsed.type === 'stop_speaking') {
        incrementLocalCommandCount();
        handleStopSpeaking();
        const reply = parsed.localResponse ?? 'Audio output stopped, sir.';
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        return;
      }

      if (parsed.type === 'cancel_task') {
        incrementLocalCommandCount();
        const active = tasks.find((t) => t.status === 'running' || t.status === 'queued');
        if (active) {
          handleUpdateTasks(
            tasks.map((t) =>
              t.id === active.id
                ? {
                    ...t,
                    status: 'cancelled',
                    logs: [...t.logs, `[${nowClock()}] Cancelled by operator command.`],
                  }
                : t
            )
          );
          const reply = `Cancelled task "${active.title}", sir.`;
          pushMessage({ role: 'assistant', text: reply, source: 'local' });
          void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        } else {
          const reply = 'There are no active tasks to cancel, sir.';
          pushMessage({ role: 'assistant', text: reply, source: 'local' });
          void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        }
        return;
      }

      if (parsed.type === 'repeat_that') {
        incrementLocalCommandCount();
        const prevReply = lastAssistantReplyRef.current;
        const prevLang = detectLanguage(prevReply);
        pushMessage({ role: 'assistant', text: prevReply, source: 'local' });
        void speakIfDesired(
          prevReply,
          true,
          prevLang.code !== 'unclear' ? prevLang : parsed.detectedLanguage,
          false
        );
        return;
      }

      if (parsed.type === 'navigate' && parsed.targetModule) {
        incrementLocalCommandCount();
        setActiveModule(parsed.targetModule);
        const reply = parsed.localResponse ?? `Opening ${parsed.targetModule}, sir.`;
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (
        (parsed.type === 'time_check' || parsed.type === 'date_check' || parsed.type === 'greeting') &&
        parsed.localResponse
      ) {
        incrementLocalCommandCount();
        pushMessage({ role: 'assistant', text: parsed.localResponse, source: 'local' });
        void speakIfDesired(parsed.localResponse, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (parsed.type === 'create_task' && parsed.taskTitle) {
        incrementLocalCommandCount();
        const title = parsed.taskTitle;
        const checkpoints = [
          { id: `cp-${Date.now()}-1`, label: 'Review scope & requirements', completed: false },
          { id: `cp-${Date.now()}-2`, label: 'Execute primary objective', completed: false },
          { id: `cp-${Date.now()}-3`, label: 'Verify final outcome', completed: false },
        ];
        const createdTask: TaskItem = {
          id: `task-${Date.now()}`,
          title,
          description: 'Created locally via J.A.R.V.I.S. command.',
          priority: 'medium',
          status: 'queued',
          progress: computeTaskProgress(checkpoints),
          checkpoints,
          logs: [`[${nowClock()}] Created locally without external API dependency.`],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        handleUpdateTasks([createdTask, ...tasks]);
        const reply = parsed.localResponse ?? `Task "${title}" added to Task Manager, sir.`;
        pushMessage({
          role: 'assistant',
          text: reply,
          source: 'local',
          tools: [{ name: 'create_task', args: { title }, status: 'executed', summary: `Created local task "${title}"` }],
        });
        appendActivity('tool', 'Task Created Locally', title, 'success');
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (parsed.type === 'device_status') {
        incrementLocalCommandCount();
        const batText =
          deviceEnv.batterySupported && deviceEnv.batteryLevel !== null
            ? `${deviceEnv.batteryLevel}% (${deviceEnv.batteryCharging ? 'charging' : 'on battery'})`
            : 'not exposed by this browser';
        const netText = deviceEnv.online ? 'Online' : 'Offline';
        const activeCount = tasks.filter((t) => t.status === 'queued' || t.status === 'running').length;
        const reply =
          parsed.detectedLanguage.code === 'ks'
            ? `Janaab, device ${deviceEnv.userAgentSummary} chhu, network ${netText} chhu, battery ${batText} chhi, te ${activeCount} active task chhi.`
            : parsed.detectedLanguage.code === 'hi'
            ? `सर, डिवाइस ${deviceEnv.userAgentSummary} है, नेटवर्क ${netText} है, बैटरी ${batText} है, और ${activeCount} सक्रिय टास्क हैं।`
            : parsed.detectedLanguage.code === 'ur'
            ? `سر، ڈیوائس ${deviceEnv.userAgentSummary} ہے، نیٹ ورک ${netText} ہے، بیٹری ${batText} ہے، اور ${activeCount} فعال ٹاسکس ہیں۔`
            : parsed.detectedLanguage.code === 'hinglish'
            ? `Sir, device ${deviceEnv.userAgentSummary} hai, network ${netText}, battery ${batText}, aur ${activeCount} active tasks hain.`
            : `Device: ${deviceEnv.userAgentSummary}. Network: ${netText}. Battery: ${batText}. Active tasks: ${activeCount}.`;
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (parsed.type === 'flashlight' && typeof parsed.flashlightOn === 'boolean') {
        incrementLocalCommandCount();
        let reply: string;
        if (window.JarvisAndroidBridge?.toggleFlashlight) {
          const ok = window.JarvisAndroidBridge.toggleFlashlight(parsed.flashlightOn);
          reply = ok
            ? `Flashlight turned ${parsed.flashlightOn ? 'ON' : 'OFF'}, sir.`
            : 'Unable to access the device flashlight hardware on this phone, sir.';
          appendActivity('tool', 'Flashlight Control', reply, ok ? 'success' : 'blocked');
        } else {
          reply =
            'Hardware flashlight control requires the installed J.A.R.V.I.S. Android APK; web browsers cannot toggle device torch hardware.';
        }
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      if (parsed.type === 'integration_status') {
        incrementLocalCommandCount();
        const q = parsed.integrationQuery || 'integrations';
        const hasGoogle = googleAccounts.length > 0;
        let reply: string;
        if (q.includes('gmail') || q.includes('drive') || q.includes('google')) {
          reply = hasGoogle
            ? `Google Workspace is connected with ${googleAccounts.length} account(s): ${googleAccounts
                .map((a) => a.email)
                .join(', ')}.`
            : 'Gmail and Google Workspace are currently NOT connected. Open Marketplace and tap "Continue with Google" to authorize your Google account via official Google Sign-In.';
        } else if (q.includes('github')) {
          const ghAccounts = (oauthOverview?.accounts ?? []).filter((a) => a.providerId === 'github');
          reply =
            ghAccounts.length > 0
              ? `GitHub is connected as ${ghAccounts.map((a) => a.handle).join(', ')}.`
              : 'GitHub is currently Setup Required (not connected in this standalone build). J.A.R.V.I.S. never asks for personal access tokens.';
        } else {
          const thirdPartyCount = oauthOverview?.accounts?.length ?? 0;
          reply = `Local Core is Active. Connected Google accounts: ${googleAccounts.length}. Connected third-party OAuth accounts: ${thirdPartyCount}. Open Marketplace to manage connections.`;
        }
        pushMessage({ role: 'assistant', text: reply, source: 'local' });
        void speakIfDesired(reply, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      const matchedRoutine = routines.find(
        (r) => r.enabled && r.trigger.toLowerCase() === trimmed.toLowerCase()
      );
      if (matchedRoutine) {
        incrementLocalCommandCount();
        handleRunRoutine(matchedRoutine);
        return;
      }

      // Honest standalone offline limitation notice (zero API-key requests, zero fake AI responses)
      if (serverHealthy === false) {
        incrementLocalCommandCount();
        const honestNotice =
          parsed.detectedLanguage.code === 'ks'
            ? 'Janaab, J.A.R.V.I.S. chhu woni offline mode manz — cloud AI server connected chhu ne. Settings manz Server URL dith hekiv cloud Kashmiri conversation start karith. Local waqt, tareekh, Kashmiri alfaaz yaad thavun, auto-memory, te mobile camera woni ti kaam karan chhi.'
            : parsed.detectedLanguage.code === 'hi'
            ? 'सर, J.A.R.V.I.S. अभी स्टैंडअलोन ऑफ़लाइन APK मोड में चल रहा है — इस समय कोई क्लाउड AI सर्वर जुड़ा नहीं है। Settings में Server URL जोड़कर क्लाउड AI शुरू करें। समय, तारीख, टास्क बनाना, डिवाइस स्टेटस, नेविगेशन, ऑटो-मेमोरी और कैमरा बिना किसी API key के काम कर रहे हैं।'
            : parsed.detectedLanguage.code === 'ur'
            ? 'سر، J.A.R.V.I.S. اس وقت سٹینڈ الون آف لائن APK موڈ میں چل رہا ہے — فی الحال کوئی کلاؤڈ AI سرور منسلک نہیں ہے۔ Settings میں Server URL درج کر کے کلاؤڈ AI جوڑیں۔ وقت، تاریخ، ٹاسک بنانا، ڈیوائس سٹیٹس، آٹو میموری اور کیمرہ بغیر کسی API key کے فعال ہیں۔'
            : parsed.detectedLanguage.code === 'hinglish'
            ? 'Sir, J.A.R.V.I.S. abhi standalone offline APK mode mein chal raha hai — koi cloud AI backend connected nahi hai. Settings mein Server URL daal kar connect kar sakte hain. Time, date, task creation, auto-memory, Kashmiri vocabulary learning, device status, aur camera bina kisi API key ke kaam kar rahe hain.'
            : 'J.A.R.V.I.S. is running in standalone offline mode with no cloud AI server connected. Enter your Server URL in Settings to enable full cloud AI answers (no API key required). Local commands — Kashmiri learning, auto-memory, time, date, tasks, camera, device status, and Android voice/wake-word — are active now.';
        pushMessage({ role: 'assistant', text: honestNotice, source: 'local' });
        setAssistantState(liveConnected || wakeActiveRef.current ? 'LISTENING' : 'IDLE');
        void speakIfDesired(honestNotice, source === 'voice', parsed.detectedLanguage, false);
        return;
      }

      // 2. Dispatch to J.A.R.V.I.S. AI Intelligence Engine (only when connected to authorized backend)
      setAssistantState('THINKING');
      setLiveStatusDetail('Processing request via J.A.R.V.I.S. Core...');
      if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
        wakeEngineRef.current?.markProcessing();
      }

      try {
        const recentHistory = messages
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .slice(-8)
          .map((m) => ({ role: m.role, text: m.text }));

        const activeMemories =
          !security.privacyMode && security.memoryEnabled
            ? memories.slice(0, 16).map((m) => ({
                title: m.title,
                content: m.content,
                project: m.project,
              }))
            : [];

        const res = await fetchApiJson<{
          reply?: string;
          error?: string;
          executedTools?: ChatToolRecord[];
          usage?: { promptTokens?: number; outputTokens?: number };
          detectedLanguage?: DetectedLanguage;
        }>('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: parsed.remainingPrompt || trimmed,
            history: recentHistory,
            persona: voiceSettingsRef.current.persona,
            memories: activeMemories,
            connectedServices: buildConnectedServicesContext(),
            isVoiceMode: source === 'voice',
            preferredLanguage: preferredLanguage?.code,
          }),
          timeoutMs: 25000,
        });

        const data = res.data ?? {};
        if (!res.ok) {
          setAssistantState('ERROR');
          const errText = res.error ?? 'Intelligence engine returned an error.';
          setLiveStatusDetail(errText);
          pushMessage({ role: 'system', text: `Error: ${errText}`, source: 'local' });
          appendActivity('ai', 'Command Failed', errText, 'error');
          if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
            wakeEngineRef.current?.returnToStandby();
          }
          return;
        }

        // Apply local tools and route connected external automation tools
        if (Array.isArray(data.executedTools) && data.executedTools.length > 0) {
          setAssistantState('EXECUTING');
          for (const tool of data.executedTools) {
            if (tool.name === 'create_task' && tool.args?.title) {
              const title = String(tool.args.title);
              const description = String(tool.args.description ?? 'Created via J.A.R.V.I.S. command.');
              const priority = (['low', 'medium', 'high'].includes(String(tool.args.priority))
                ? String(tool.args.priority)
                : 'medium') as 'low' | 'medium' | 'high';
              const checkpoints = [
                { id: `cp-${Date.now()}-1`, label: 'Review scope & requirements', completed: false },
                { id: `cp-${Date.now()}-2`, label: 'Execute primary objective', completed: false },
                { id: `cp-${Date.now()}-3`, label: 'Verify final outcome', completed: false },
              ];
              const createdTask: TaskItem = {
                id: `task-${Date.now()}`,
                title,
                description,
                priority,
                status: 'queued',
                progress: computeTaskProgress(checkpoints),
                checkpoints,
                logs: [`[${nowClock()}] Queued via J.A.R.V.I.S. command.`],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              };
              setTasks((prev) => {
                const next = [createdTask, ...prev];
                jarvisStorage.saveTasks(next);
                return next;
              });
              appendActivity('tool', 'Task Created', title, 'success');
            } else if (tool.name === 'save_memory' && tool.args?.title && tool.args?.content) {
              const createdMem: MemoryEntry = {
                id: `mem-${Date.now()}`,
                title: String(tool.args.title),
                content: String(tool.args.content),
                project: String(tool.args.project ?? 'Personal'),
                category: 'project',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              };
              setMemories((prev) => {
                const next = [createdMem, ...prev];
                jarvisStorage.saveMemories(next);
                return next;
              });
              appendActivity('tool', 'Memory Stored', createdMem.title, 'success');
            } else if (tool.name === 'create_routine' && tool.args?.name) {
              const createdRoutine: RoutineItem = {
                id: `routine-${Date.now()}`,
                name: String(tool.args.name),
                trigger: String(tool.args.trigger ?? 'Manual'),
                schedule: 'Custom trigger',
                condition: 'Anytime',
                actions: Array.isArray(tool.args.actions)
                  ? tool.args.actions.map(String)
                  : ['Execute routine'],
                enabled: true,
                lastRunAt: null,
                runCount: 0,
              };
              setRoutines((prev) => {
                const next = [createdRoutine, ...prev];
                jarvisStorage.saveRoutines(next);
                return next;
              });
              appendActivity('tool', 'Routine Created', createdRoutine.name, 'success');
            } else if (tool.name === 'navigate_module' && tool.args?.module) {
              setActiveModule(tool.args.module as ModuleId);
            } else if (tool.name === 'view_surroundings') {
              const facing = tool.args?.facing === 'user' ? 'user' : 'environment';
              const prompt = String(
                tool.args?.prompt ??
                  'Describe the user surroundings clearly: objects, people, environment, text signs, and key details.'
              );
              setActiveModule('files');
              setSurroundingsRequest({
                id: Date.now(),
                prompt,
                facing,
              });
              appendActivity('files', 'Surroundings Camera Activated', prompt.slice(0, 80), 'info');
            } else if (tool.status === 'pending_confirmation' && tool.args) {
              // Route real Google Workspace or Third-Party OAuth automation
              const isGoogleTool = [
                'drive_search_files',
                'drive_create_folder',
                'gmail_search_inbox',
                'gmail_send_email',
                'calendar_list_events',
                'calendar_create_event',
              ].includes(tool.name);

              if (isGoogleTool && googleAccounts.length > 0) {
                const hint = tool.args.accountEmail ? String(tool.args.accountEmail) : undefined;
                const matched = getActiveGoogleAccount(hint) ?? googleAccounts[0];
                const isReadOnly =
                  tool.name === 'drive_search_files' ||
                  tool.name === 'gmail_search_inbox' ||
                  tool.name === 'calendar_list_events';

                const extAction: PendingExternalAction = {
                  id: `ext-${Date.now()}`,
                  serviceLabel: tool.name.startsWith('gmail')
                    ? 'Gmail'
                    : tool.name.startsWith('drive')
                    ? 'Google Drive'
                    : 'Google Calendar',
                  providerType: 'google',
                  providerId: 'google',
                  actionName: tool.name,
                  title:
                    tool.name === 'gmail_send_email'
                      ? 'Send Email via Gmail'
                      : tool.name === 'drive_create_folder'
                      ? 'Create Google Drive Folder'
                      : tool.name === 'calendar_create_event'
                      ? 'Create Google Calendar Event'
                      : tool.name === 'drive_search_files'
                      ? 'Search Google Drive'
                      : tool.name === 'gmail_search_inbox'
                      ? 'Search Gmail Inbox'
                      : 'List Google Calendar Events',
                  description: tool.summary || 'Confirm this Google Workspace operation.',
                  details: Object.entries(tool.args)
                    .filter(([, v]) => v !== undefined && v !== '')
                    .map(([k, v]) => ({ label: k, value: String(v) })),
                  availableAccounts: googleAccounts.map((a) => ({
                    id: a.email,
                    label: a.email,
                    sublabel: a.displayName,
                  })),
                  selectedAccountId: matched.email,
                  sensitive: !isReadOnly,
                  params: tool.args,
                };

                if (isReadOnly && (googleAccounts.length === 1 || hint)) {
                  void runVerifiedExternalAction(extAction, matched.email);
                } else {
                  setPendingAction(extAction);
                }
              } else if (
                ['github_create_repo', 'github_upload_file', 'youtube_upload_video'].includes(tool.name)
              ) {
                const providerId = tool.name.startsWith('youtube') ? 'youtube' : 'github';
                const accounts = (oauthOverview?.accounts ?? []).filter(
                  (a) => a.providerId === providerId
                );
                if (accounts.length > 0) {
                  const defaultAcc = accounts.find((a) => a.isDefault) ?? accounts[0];
                  setPendingAction({
                    id: `ext-${Date.now()}`,
                    serviceLabel: providerId === 'youtube' ? 'YouTube' : 'GitHub',
                    providerType: 'third_party',
                    providerId,
                    actionName: tool.name,
                    title:
                      tool.name === 'github_create_repo'
                        ? `Create GitHub Repository "${String(tool.args.name ?? '')}"`
                        : tool.name === 'github_upload_file'
                        ? `Upload "${String(tool.args.filePath ?? '')}" to GitHub`
                        : `Upload Video to YouTube`,
                    description: tool.summary || `Confirm this official ${providerId} API action.`,
                    details: Object.entries(tool.args)
                      .filter(([, v]) => v !== undefined && v !== '')
                      .map(([k, v]) => ({ label: k, value: String(v) })),
                    availableAccounts: accounts.map((a) => ({
                      id: a.accountId,
                      label: a.handle,
                      sublabel: a.displayName,
                    })),
                    selectedAccountId: defaultAcc.accountId,
                    sensitive: true,
                    params: tool.args,
                  });
                }
              }
            }
          }
        }

        if (data.usage) {
          recordUsage(data.usage.promptTokens ?? 0, data.usage.outputTokens ?? 0);
        }

        const reply = String(data.reply ?? 'Ready, sir.');
        const replyLang: DetectedLanguage =
          data.detectedLanguage && data.detectedLanguage.code && data.detectedLanguage.code !== 'unclear'
            ? data.detectedLanguage
            : parsed.detectedLanguage;
        if (replyLang.code !== 'unclear') {
          setActiveLanguage(replyLang);
        }

        pushMessage({
          role: 'assistant',
          text: reply,
          source: source === 'voice' ? 'voice' : 'text',
          tools: data.executedTools,
        });
        appendActivity('ai', 'Response Delivered', `${replyLang.label}: ${trimmed.slice(0, 60)}`, 'success');
        setAssistantState(liveConnected || wakeActiveRef.current ? 'LISTENING' : 'IDLE');

        void speakIfDesired(reply, source === 'voice', replyLang, false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach J.A.R.V.I.S. server.';
        setAssistantState('ERROR');
        setLiveStatusDetail(msg);
        pushMessage({ role: 'system', text: `Connection error: ${msg}`, source: 'local' });
        appendActivity('ai', 'Network Failure', msg, 'error');
        if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
          wakeEngineRef.current?.returnToStandby();
        }
      }
    },
    [
      appendActivity,
      buildConnectedServicesContext,
      deviceEnv,
      googleAccounts,
      handleRunRoutine,
      handleStopSpeaking,
      handleToggleLiveVoice,
      handleUpdateTasks,
      incrementLocalCommandCount,
      liveConnected,
      memories,
      messages,
      oauthOverview,
      preferredLanguage,
      pushMessage,
      recordUsage,
      routines,
      runVerifiedExternalAction,
      security.memoryEnabled,
      security.privacyMode,
      serverHealthy,
      speakIfDesired,
      stopWakeWord,
      tasks,
    ]
  );

  useEffect(() => {
    handleSendCommandRef.current = handleSendCommand;
  }, [handleSendCommand]);

  // Native Android WebView bridge callbacks when packaged in Android APK shell
  useEffect(() => {
    window.__jarvisOnWakeWordDetected = (payload) => {
      const phrase = payload?.phrase?.trim() || 'Hey Jarvis';
      void handleSendCommand(phrase, 'voice');
    };
    window.__jarvisOnVoiceCommand = (transcript) => {
      const cleaned = String(transcript ?? '').trim();
      if (cleaned) {
        void handleSendCommand(cleaned, 'voice');
      }
    };
    window.__jarvisOnServiceStatusChanged = (rawStatus) => {
      try {
        const parsed: NativeWakeServiceStatus =
          typeof rawStatus === 'string' ? JSON.parse(rawStatus) : rawStatus;
        setNativeWakeStatus(parsed);
        wakeActiveRef.current = Boolean(parsed.running);
        setWakeWordActive(Boolean(parsed.running));
        setAssistantState(parsed.running ? 'LISTENING' : 'IDLE');
        setLiveStatusDetail(parsed.detail);
      } catch {
        // ignore malformed bridge event
      }
    };
    return () => {
      delete window.__jarvisOnWakeWordDetected;
      delete window.__jarvisOnVoiceCommand;
      delete window.__jarvisOnServiceStatusChanged;
    };
  }, [handleSendCommand]);

  // Hands-Free "Hey Jarvis" Wake-Word Toggle (Native Android 15 FGS OR Dedicated Browser WakeWordEngine)
  const handleToggleWakeWord = useCallback(async () => {
    if (!security.microphoneAllowed) {
      setLiveStatusDetail('Microphone is disabled in Security Center.');
      return;
    }

    if (wakeActiveRef.current) {
      stopWakeWord();
      setAssistantState('IDLE');
      setLiveStatusDetail('Hey Jarvis hands-free mode turned OFF.');
      appendActivity('voice', 'Hey Jarvis Disabled', 'Turned OFF wake-word detection', 'info');
      return;
    }

    // Stop Live Voice first so both engines never compete for the microphone
    if (liveConnected) {
      jarvisAudio.disconnectLiveVoice();
      setLiveConnected(false);
    }

    // Path A: Native Android 15 APK Shell with Foreground Microphone Service
    if (window.JarvisAndroidBridge?.startWakeWordService) {
      try {
        const res = window.JarvisAndroidBridge.startWakeWordService();
        const started = res === true || res === 'started' || res === 'ok';
        const status = getNativeWakeServiceStatus(
          window.JarvisAndroidBridge,
          deviceEnv.speechRecognitionSupported
        );
        setNativeWakeStatus(status);
        if (started || status.running) {
          wakeActiveRef.current = true;
          setWakeWordActive(true);
          setAssistantState('LISTENING');
          setLiveStatusDetail(status.detail);
          setWakeDiagnostics((prev) => ({
            ...prev,
            state: 'STANDBY',
            micPermission: status.micPermissionGranted ? 'granted' : 'prompt',
            micStreamActive: true,
            backgroundCapable: true,
            engineLabel: 'Native Android 15 Foreground Microphone Service',
            lastError: null,
            detail: status.detail,
          }));
          appendActivity(
            'voice',
            'Native Background Wake Active',
            'Android 15 foreground microphone service listening for "Hey Jarvis"',
            'success'
          );
        } else {
          setWakeWordActive(false);
          setLiveStatusDetail(
            status.detail || 'Native Android permissions required for background wake service.'
          );
          appendActivity('voice', 'Native Wake Blocked', status.detail, 'blocked');
        }
      } catch (err) {
        setWakeWordActive(false);
        setLiveStatusDetail(
          err instanceof Error ? err.message : 'Unable to start native Android wake service.'
        );
      }
      return;
    }

    // Path B: Dedicated Real Browser WakeWordEngine (getUserMedia VAD + fresh SpeechRecognition standby)
    const engine = wakeEngineRef.current;
    if (!engine) return;
    const ok = await engine.start();
    if (ok) {
      appendActivity(
        'voice',
        'Hey Jarvis Standby Active',
        'Real microphone VAD + continuous wake-word listener initialized (foreground tab)',
        'success'
      );
    } else {
      const diag = engine.getDiagnostics();
      appendActivity(
        'voice',
        'Hey Jarvis Initialization Failed',
        diag.lastError || diag.detail,
        'blocked'
      );
    }
  }, [appendActivity, deviceEnv.speechRecognitionSupported, liveConnected, security.microphoneAllowed, stopWakeWord]);

  const handleEmergencyStop = useCallback(() => {
    jarvisAudio.disconnectLiveVoice();
    jarvisAudio.stopSpeaking();
    stopWakeWord();
    setLiveConnected(false);
    setAudioLevel(0);
    setAssistantState('IDLE');
    setLiveStatusDetail('Emergency Stop activated — all streams halted.');
    handleUpdateSecurity({
      ...security,
      privacyMode: true,
      microphoneAllowed: false,
      cameraAllowed: false,
    });
    handleUpdateTasks(
      tasks.map((t) =>
        t.status === 'running'
          ? {
              ...t,
              status: 'paused',
              logs: [...t.logs, `[${nowClock()}] Paused by Emergency Stop.`],
            }
          : t
      )
    );
    appendActivity(
      'security',
      'Emergency Stop Triggered',
      'Terminated audio links, disabled mic/camera, enabled Privacy Mode',
      'blocked'
    );
  }, [appendActivity, handleUpdateSecurity, handleUpdateTasks, security, stopWakeWord, tasks]);

  const handleUnlockAttempt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!security.pinHash || !security.pinSalt) {
      handleUpdateSecurity({ ...security, isLocked: false });
      return;
    }
    const candidate = await hashPin(unlockInput.trim(), security.pinSalt);
    if (candidate === security.pinHash) {
      setUnlockInput('');
      setUnlockError(null);
      handleUpdateSecurity({ ...security, isLocked: false });
      appendActivity('security', 'System Unlocked', 'Verified PIN authentication', 'success');
    } else {
      setUnlockError('Incorrect PIN. Access denied.');
      appendActivity('security', 'Failed Unlock Attempt', 'Invalid PIN entered', 'blocked');
    }
  };

  if (security.isLocked && security.pinHash) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#050811] p-6">
        <form
          onSubmit={handleUnlockAttempt}
          className="w-full max-w-sm rounded-xl border border-sky-500/25 bg-[#080E1E] p-6 space-y-5 text-center"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-sky-500/40 bg-sky-500/10 text-sky-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold tracking-wider text-slate-100">
              J.A.R.V.I.S. LOCKED
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Enter your operator PIN to unlock the personal AI operating system.
            </p>
          </div>
          <label htmlFor="unlock-pin-input" className="sr-only">
            Operator PIN
          </label>
          <input
            id="unlock-pin-input"
            type="password"
            inputMode="numeric"
            value={unlockInput}
            onChange={(e) => setUnlockInput(e.target.value)}
            placeholder="Enter PIN"
            className="w-full rounded-lg border border-slate-700 bg-[#050811] px-4 py-2.5 text-center font-mono text-base tracking-widest text-slate-100 focus:border-sky-400 focus:outline-none"
            autoFocus
          />
          {unlockError && <p className="text-xs text-rose-400">{unlockError}</p>}
          <button
            type="submit"
            className="w-full rounded-lg bg-sky-500 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
          >
            Unlock J.A.R.V.I.S.
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#050811] text-slate-100">
      {/* Clean Top Navigation Bar (No Duplicate Voice Buttons) */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#050811]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6 px-4 sm:px-6 h-16">
          <button
            type="button"
            onClick={() => setActiveModule('command')}
            className="font-display text-lg font-bold tracking-[0.18em] text-sky-400 hover:text-sky-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            J.A.R.V.I.S.
          </button>

          <nav
            aria-label="Primary modules"
            className="hidden lg:flex items-center gap-5 text-sm font-medium text-slate-400"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveModule(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'border-sky-400 text-slate-100'
                      : 'border-transparent hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 sm:px-6 py-6 pb-24 lg:pb-10">
        {activeModule === 'command' && (
          <CommandHub
            assistantState={assistantState}
            audioLevel={audioLevel}
            liveConnected={liveConnected}
            liveStatusDetail={liveStatusDetail}
            wakeWordActive={wakeWordActive}
            handsFreeListening={handsFreeListening}
            nativeWakeStatus={nativeWakeStatus}
            wakeDiagnostics={wakeDiagnostics}
            activeLanguageLabel={activeLanguage.label}
            messages={messages}
            tasks={tasks}
            voiceSettings={voiceSettings}
            proactive={proactive}
            usage={usage}
            deviceEnv={deviceEnv}
            serverHealthy={serverHealthy}
            microphoneAllowed={security.microphoneAllowed}
            onToggleLiveVoice={() => void handleToggleLiveVoice()}
            onToggleWakeWord={() => void handleToggleWakeWord()}
            onSendCommand={(text, source) => void handleSendCommand(text, source)}
            onUpdateProactive={handleUpdateProactive}
            onNavigate={setActiveModule}
          />
        )}

        {activeModule === 'voice' && (
          <VoiceStudio
            settings={voiceSettings}
            liveConnected={liveConnected}
            onSaveSettings={handleSaveVoiceSettings}
            onLogActivity={(action, detail, outcome) =>
              appendActivity('voice', action, detail, outcome)
            }
          />
        )}

        {activeModule === 'marketplace' && (
          <MarketplaceHub
            googleAccounts={googleAccounts}
            oauthOverview={oauthOverview}
            oauthLoading={oauthLoading}
            onConnectGoogle={handleConnectGoogle}
            onSetDefaultGoogle={handleSetDefaultGoogle}
            onDisconnectGoogle={handleDisconnectGoogle}
            onRefreshOAuth={refreshOAuthOverview}
            onLogActivity={(action, detail, outcome) =>
              appendActivity('tool', action, detail, outcome)
            }
          />
        )}

        {activeModule === 'files' && (
          <FilesVisionHub
            files={managedFiles}
            cameraAllowed={security.cameraAllowed}
            fileAccessAllowed={security.fileAccessAllowed}
            surroundingsRequest={surroundingsRequest}
            onSurroundingsResult={(result) => {
              pushMessage({
                role: result.ok ? 'assistant' : 'system',
                text: result.text,
                source: 'local',
              });
              if (result.ok) {
                void speakIfDesired(result.text, true, activeLanguageRef.current, false);
              }
            }}
            onUpdateFiles={handleUpdateManagedFiles}
            onLogActivity={(action, detail, outcome) =>
              appendActivity('files', action, detail, outcome)
            }
            onRecordUsage={recordUsage}
          />
        )}

        {activeModule === 'studio' && (
          <DevStudioHub
            workspaceFiles={workspaceFiles}
            tasks={tasks}
            onUpdateWorkspaceFiles={handleUpdateWorkspaceFiles}
            onUpdateTasks={handleUpdateTasks}
            onLogActivity={(action, detail, outcome) =>
              appendActivity('agent', action, detail, outcome)
            }
            onRecordUsage={recordUsage}
          />
        )}

        {activeModule === 'routines' && (
          <RoutinesMemoryHub
            routines={routines}
            memories={memories}
            memoryEnabled={security.memoryEnabled}
            onUpdateRoutines={handleUpdateRoutines}
            onRunRoutine={handleRunRoutine}
            onUpdateMemories={handleUpdateMemories}
            onToggleMemoryEnabled={() =>
              handleUpdateSecurity({ ...security, memoryEnabled: !security.memoryEnabled })
            }
            onLogActivity={(action, detail, outcome) =>
              appendActivity('routine', action, detail, outcome)
            }
          />
        )}

        {activeModule === 'security' && (
          <SecurityPermissionsHub
            security={security}
            activityLogs={activityLogs}
            serverUrl={serverUrl}
            serverHealthy={serverHealthy}
            onUpdateServerUrl={async (nextRawUrl) => {
              const saved = saveServerUrl(nextRawUrl);
              if (!saved.ok) return { ok: false, error: saved.error };
              setServerUrl(saved.url);
              const healthy = await probeServerHealth(saved.url);
              appendActivity(
                'security',
                saved.url ? 'Server URL Updated' : 'Server URL Reset',
                saved.url
                  ? `${saved.url} (${healthy ? 'Connected' : 'Local fallback until reachable'})`
                  : 'Using default app origin / standalone offline mode',
                healthy ? 'success' : 'info'
              );
              return { ok: true, url: saved.url, healthy };
            }}
            onUpdateSecurity={handleUpdateSecurity}
            onEmergencyStop={handleEmergencyStop}
            onLogActivity={(action, detail, outcome) =>
              appendActivity('security', action, detail, outcome)
            }
          />
        )}
      </main>

      {/* Explicit Confirmation Modal for External API Mutations & Multi-Account Selection */}
      <ActionConfirmModal
        action={pendingAction}
        executing={executingExternal}
        onConfirm={(action, accountId) => void runVerifiedExternalAction(action, accountId)}
        onCancel={() => {
          setPendingAction(null);
          appendActivity('tool', 'Action Cancelled', 'Operator cancelled external API operation', 'info');
          if (wakeActiveRef.current && !window.JarvisAndroidBridge) {
            wakeEngineRef.current?.returnToStandby();
          }
        }}
      />

      {/* Compact Mobile Bottom Thumb Navigation */}
      <nav
        aria-label="Mobile module navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-800 bg-[#050811]/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-7 h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                  active ? 'text-sky-400' : 'text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate max-w-full px-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
