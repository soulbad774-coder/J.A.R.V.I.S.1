import {
  ActivityLogEntry,
  ManagedFile,
  MemoryEntry,
  ProactiveConfig,
  RoutineItem,
  SecurityConfig,
  TaskItem,
  UsageMetrics,
  VoiceSettings,
  WorkspaceFile,
} from '../types/jarvis';
import { toDisplayString } from '../utils/geminiClient';

const STORAGE_KEYS = {
  voice: 'jarvis_voice_settings_v1',
  tasks: 'jarvis_tasks_v1',
  routines: 'jarvis_routines_v1',
  memories: 'jarvis_memories_v1',
  workspaceFiles: 'jarvis_workspace_files_v1',
  managedFiles: 'jarvis_managed_files_v1',
  activity: 'jarvis_activity_logs_v1',
  security: 'jarvis_security_v1',
  proactive: 'jarvis_proactive_v1',
  usage: 'jarvis_usage_v1',
} as const;

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  persona: 'male',
  voiceName: 'Charon',
  speed: 1.0,
  pitch: 0.96,
  volume: 0.85,
  autoSpeakResponses: false,
  wakeWordEnabled: false,
  continuousListening: false,
};

export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  pinHash: null,
  pinSalt: null,
  isLocked: false,
  privacyMode: false,
  microphoneAllowed: true,
  cameraAllowed: true,
  fileAccessAllowed: true,
  requireSensitiveConfirm: true,
  memoryEnabled: true,
};

export const DEFAULT_PROACTIVE_CONFIG: ProactiveConfig = {
  batteryAlerts: true,
  networkAlerts: true,
  dailyBriefing: true,
  pendingTaskAlerts: true,
  reminderAlerts: true,
  notificationSummaries: false,
};

export const DEFAULT_USAGE_METRICS: UsageMetrics = {
  promptTokens: 0,
  outputTokens: 0,
  aiRequests: 0,
  localCommandsHandled: 0,
};

export const SEED_TASKS: TaskItem[] = [
  {
    id: 'task-init-audio',
    title: 'Verify Voice Studio & Audio Calibration',
    description: 'Run microphone & speaker diagnostics and choose your preferred J.A.R.V.I.S. or F.R.I.D.A.Y. voice preset.',
    priority: 'high',
    status: 'queued',
    progress: 33,
    checkpoints: [
      { id: 'cp-1', label: 'Initialize persistent 24kHz audio playback engine', completed: true, timestamp: 'Ready' },
      { id: 'cp-2', label: 'Run speaker chime & microphone RMS diagnostic', completed: false },
      { id: 'cp-3', label: 'Save custom Voice Studio profile', completed: false },
    ],
    logs: ['Task initialized with 3 verifiable checkpoints.'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'task-security-audit',
    title: 'Configure Security PIN & Permission Boundaries',
    description: 'Set a local SHA-256 Security PIN and review Android bridge vs. browser permission boundaries.',
    priority: 'medium',
    status: 'queued',
    progress: 0,
    checkpoints: [
      { id: 'cp-s1', label: 'Review active microphone and camera kill switches', completed: false },
      { id: 'cp-s2', label: 'Optionally enable local app lock PIN', completed: false },
    ],
    logs: ['Awaiting operator review in Security Center.'],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

export const SEED_ROUTINES: RoutineItem[] = [
  {
    id: 'routine-morning',
    name: 'Good Morning Briefing',
    trigger: 'Hey Jarvis, Good Morning',
    schedule: 'Daily · 08:00 (Manual / Browser Active)',
    condition: 'When app is open & online',
    actions: [
      'Check network & device battery telemetry',
      'Summarize queued high-priority tasks',
      'Speak concise morning status briefing',
    ],
    enabled: true,
    lastRunAt: null,
    runCount: 0,
  },
  {
    id: 'routine-work',
    name: 'Work Mode',
    trigger: 'Hey Jarvis, Work Mode',
    schedule: 'On voice trigger',
    condition: 'Anytime',
    actions: [
      'Open Dev Studio & Coding Workspace',
      'Load active project memories',
      'Log work session checkpoint',
    ],
    enabled: true,
    lastRunAt: null,
    runCount: 0,
  },
  {
    id: 'routine-night',
    name: 'Good Night & Privacy Lock',
    trigger: 'Hey Jarvis, Good Night',
    schedule: 'Daily · 23:00 (Manual trigger)',
    condition: 'Anytime',
    actions: [
      'Stop active microphone & voice streams',
      'Enable Privacy Mode',
      'Record end-of-day activity checkpoint',
    ],
    enabled: false,
    lastRunAt: null,
    runCount: 0,
  },
];

export const SEED_MEMORIES: MemoryEntry[] = [
  {
    id: 'mem-1',
    title: 'Preferred Address Style',
    content: 'Address the operator respectfully as Sir when appropriate; keep spoken responses brief and natural.',
    project: 'Personal',
    category: 'preference',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'mem-2',
    title: 'Phase Scope Constraint',
    content: 'Do not connect GitHub, create repositories, build APKs, or deploy releases until explicitly instructed.',
    project: 'J.A.R.V.I.S. Core',
    category: 'decision',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

export const SEED_WORKSPACE_FILES: WorkspaceFile[] = [
  {
    id: 'wf-1',
    name: 'MainActivity.kt',
    folder: 'android-bridge',
    language: 'kotlin',
    updatedAt: new Date().toISOString(),
    backups: [],
    content: `package com.jarvis.os.bridge

import android.content.Context
import android.webkit.JavascriptInterface

/**
 * Planned Android Native Bridge contract for J.A.R.V.I.S.
 * Compiled inside the future native Android phase when requested.
 */
class JarvisAndroidBridge(private val context: Context) {
    @JavascriptInterface
    fun getBridgeVersion(): String = "1.0.0-spec"

    @JavascriptInterface
    fun hasPermission(permission: String): Boolean {
        return context.checkSelfPermission(permission) ==
            android.content.pm.PackageManager.PERMISSION_GRANTED
    }
}
`,
  },
  {
    id: 'wf-2',
    name: 'demo.html',
    folder: 'web-starter',
    language: 'html',
    updatedAt: new Date().toISOString(),
    backups: [],
    content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>J.A.R.V.I.S. Prototype</title>
</head>
<body>
  <h1>Systems Nominal</h1>
  <p>Edit this file inside the Coding Workspace or ask the Developer Agent to enhance it.</p>
</body>
</html>
`,
  },
  {
    id: 'wf-3',
    name: 'utils.js',
    folder: 'web-starter',
    language: 'javascript',
    updatedAt: new Date().toISOString(),
    backups: [],
    content: `// Pure JavaScript helper you can run and test directly in the Dev Studio sandbox
function calculateCompletion(completed, total) {
  if (total <= 0) return 0;
  return Math.round((completed / total) * 100);
}

return {
  half: calculateCompletion(2, 4),
  empty: calculateCompletion(0, 0),
  full: calculateCompletion(5, 5),
};
`,
  },
];

function safeRead<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined') return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function sanitizeActivityLogs(raw: unknown): ActivityLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const validCategories = new Set(['voice', 'ai', 'tool', 'files', 'agent', 'routine', 'security']);
  const validOutcomes = new Set(['success', 'blocked', 'error', 'info']);
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry, idx) => ({
      id: toDisplayString(entry.id, `act-recovered-${idx}`),
      timestamp: toDisplayString(entry.timestamp, ''),
      category: (validCategories.has(String(entry.category))
        ? String(entry.category)
        : 'ai') as ActivityLogEntry['category'],
      action: toDisplayString(entry.action, 'Event'),
      detail: toDisplayString(entry.detail, ''),
      outcome: (validOutcomes.has(String(entry.outcome))
        ? String(entry.outcome)
        : 'info') as ActivityLogEntry['outcome'],
    }));
}

function sanitizeTasks(raw: unknown): TaskItem[] {
  if (!Array.isArray(raw)) return SEED_TASKS;
  return raw
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t, idx) => ({
      ...(t as unknown as TaskItem),
      id: toDisplayString(t.id, `task-${idx}`),
      title: toDisplayString(t.title, 'Task'),
      description: toDisplayString(t.description, ''),
      logs: Array.isArray(t.logs) ? t.logs.map((l) => toDisplayString(l, '')) : [],
      checkpoints: Array.isArray(t.checkpoints)
        ? t.checkpoints
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
            .map((c, cIdx) => ({
              id: toDisplayString(c.id, `cp-${idx}-${cIdx}`),
              label: toDisplayString(c.label, 'Step'),
              completed: Boolean(c.completed),
              timestamp: c.timestamp !== undefined ? toDisplayString(c.timestamp, '') : undefined,
            }))
        : [],
    }));
}

function sanitizeMemories(raw: unknown): MemoryEntry[] {
  if (!Array.isArray(raw)) return SEED_MEMORIES;
  return raw
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m, idx) => ({
      ...(m as unknown as MemoryEntry),
      id: toDisplayString(m.id, `mem-${idx}`),
      title: toDisplayString(m.title, 'Memory'),
      content: toDisplayString(m.content, ''),
      project: toDisplayString(m.project, 'Personal'),
    }));
}

function sanitizeRoutines(raw: unknown): RoutineItem[] {
  if (!Array.isArray(raw)) return SEED_ROUTINES;
  return raw
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r, idx) => ({
      ...(r as unknown as RoutineItem),
      id: toDisplayString(r.id, `routine-${idx}`),
      name: toDisplayString(r.name, 'Routine'),
      trigger: toDisplayString(r.trigger, 'Manual'),
      schedule: toDisplayString(r.schedule, ''),
      condition: toDisplayString(r.condition, ''),
      actions: Array.isArray(r.actions) ? r.actions.map((a) => toDisplayString(a, '')) : [],
    }));
}

export const jarvisStorage = {
  getVoice: () => ({ ...DEFAULT_VOICE_SETTINGS, ...safeRead(STORAGE_KEYS.voice, DEFAULT_VOICE_SETTINGS) }),
  saveVoice: (v: VoiceSettings) => safeWrite(STORAGE_KEYS.voice, v),

  getTasks: () => sanitizeTasks(safeRead<unknown>(STORAGE_KEYS.tasks, SEED_TASKS)),
  saveTasks: (v: TaskItem[]) => safeWrite(STORAGE_KEYS.tasks, sanitizeTasks(v)),

  getRoutines: () => sanitizeRoutines(safeRead<unknown>(STORAGE_KEYS.routines, SEED_ROUTINES)),
  saveRoutines: (v: RoutineItem[]) => safeWrite(STORAGE_KEYS.routines, sanitizeRoutines(v)),

  getMemories: () => sanitizeMemories(safeRead<unknown>(STORAGE_KEYS.memories, SEED_MEMORIES)),
  saveMemories: (v: MemoryEntry[]) => safeWrite(STORAGE_KEYS.memories, sanitizeMemories(v)),

  getWorkspaceFiles: () => safeRead<WorkspaceFile[]>(STORAGE_KEYS.workspaceFiles, SEED_WORKSPACE_FILES),
  saveWorkspaceFiles: (v: WorkspaceFile[]) => safeWrite(STORAGE_KEYS.workspaceFiles, v),

  getManagedFiles: () => safeRead<ManagedFile[]>(STORAGE_KEYS.managedFiles, []),
  saveManagedFiles: (v: ManagedFile[]) => safeWrite(STORAGE_KEYS.managedFiles, v),

  getActivity: () => {
    const cleaned = sanitizeActivityLogs(safeRead<unknown>(STORAGE_KEYS.activity, []));
    safeWrite(STORAGE_KEYS.activity, cleaned.slice(0, 80));
    return cleaned;
  },
  saveActivity: (v: ActivityLogEntry[]) =>
    safeWrite(STORAGE_KEYS.activity, sanitizeActivityLogs(v).slice(0, 80)),

  getSecurity: () => ({ ...DEFAULT_SECURITY_CONFIG, ...safeRead(STORAGE_KEYS.security, DEFAULT_SECURITY_CONFIG) }),
  saveSecurity: (v: SecurityConfig) => safeWrite(STORAGE_KEYS.security, v),

  getProactive: () => ({ ...DEFAULT_PROACTIVE_CONFIG, ...safeRead(STORAGE_KEYS.proactive, DEFAULT_PROACTIVE_CONFIG) }),
  saveProactive: (v: ProactiveConfig) => safeWrite(STORAGE_KEYS.proactive, v),

  getUsage: () => ({ ...DEFAULT_USAGE_METRICS, ...safeRead(STORAGE_KEYS.usage, DEFAULT_USAGE_METRICS) }),
  saveUsage: (v: UsageMetrics) => safeWrite(STORAGE_KEYS.usage, v),
};

export function computeTaskProgress(checkpoints: TaskItem['checkpoints']): number {
  if (checkpoints.length === 0) return 0;
  const done = checkpoints.filter((c) => c.completed).length;
  return Math.round((done / checkpoints.length) * 100);
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
