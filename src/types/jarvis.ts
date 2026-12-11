export type AssistantState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'EXECUTING'
  | 'ERROR'
  | 'SLEEPING';

export type ModuleId =
  | 'command'
  | 'voice'
  | 'marketplace'
  | 'files'
  | 'studio'
  | 'routines'
  | 'security';

export type VoicePersona = 'male' | 'female';

export interface VoicePreset {
  id: string;
  displayName: string;
  gender: VoicePersona;
  style: string;
  recommendedPersona: VoicePersona;
}

export interface VoiceSettings {
  persona: VoicePersona;
  voiceName: string;
  speed: number;
  pitch: number;
  volume: number;
  autoSpeakResponses: boolean;
  wakeWordEnabled: boolean;
  continuousListening: boolean;
}

export interface ChatToolRecord {
  name: string;
  args: Record<string, unknown>;
  status: 'executed' | 'requires_setup' | 'pending_confirmation';
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  source?: 'voice' | 'text' | 'local';
  tools?: ChatToolRecord[];
}

export type TaskStatus = 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export interface TaskCheckpoint {
  id: string;
  label: string;
  completed: boolean;
  timestamp?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high';
  status: TaskStatus;
  progress: number; // Computed strictly from actual completed checkpoints
  checkpoints: TaskCheckpoint[];
  logs: string[];
  createdAt: string;
  updatedAt: string;
}

export interface RoutineItem {
  id: string;
  name: string;
  trigger: string;
  schedule: string;
  condition: string;
  actions: string[];
  enabled: boolean;
  lastRunAt: string | null;
  runCount: number;
}

export interface MemoryEntry {
  id: string;
  title: string;
  content: string;
  project: string;
  category: 'preference' | 'decision' | 'project' | 'lesson';
  createdAt: string;
  updatedAt: string;
}

export interface FileBackup {
  id: string;
  timestamp: string;
  note: string;
  content: string;
}

export interface WorkspaceFile {
  id: string;
  name: string;
  folder: string;
  language: string;
  content: string;
  updatedAt: string;
  backups: FileBackup[];
}

export interface ManagedFile {
  id: string;
  name: string;
  folder: string;
  mimeType: string;
  size: number;
  source: 'device' | 'camera' | 'workspace';
  createdAt: string;
  dataUrl?: string;
  textContent?: string;
}

export type IntegrationStatus =
  | 'requires_oauth'
  | 'requires_android_bridge'
  | 'available_local'
  | 'not_configured';

export type MarketplaceCategory =
  | 'Google Services'
  | 'Development'
  | 'AI Tools'
  | 'Cloud Storage'
  | 'Productivity'
  | 'Communication'
  | 'Social Media'
  | 'Design'
  | 'Automation'
  | 'Business'
  | 'File Management'
  | 'Smart Connectivity';

export interface MarketplaceService {
  id: string;
  name: string;
  category: MarketplaceCategory;
  description: string;
  status: IntegrationStatus;
  statusLabel: string;
  actions: string[];
  taskKeywords: string[];
  permissions: string[];
  authMethod: string;
  missingRequirement: string;
  isGoogleWorkspace?: boolean;
  oauthProviderId?: string;
  brandAccent?: string;
}

export interface PluginEntry {
  id: string;
  name: string;
  category: MarketplaceCategory;
  description: string;
  supportedActions: string[];
  taskKeywords: string[];
  requiredPermissions: string[];
  status: IntegrationStatus;
  statusLabel: string;
  providerNote: string;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: 'voice' | 'ai' | 'tool' | 'security' | 'files' | 'agent' | 'routine';
  action: string;
  detail: string;
  outcome: 'success' | 'blocked' | 'error' | 'info';
}

export interface SecurityConfig {
  pinHash: string | null;
  pinSalt: string | null;
  isLocked: boolean;
  privacyMode: boolean;
  microphoneAllowed: boolean;
  cameraAllowed: boolean;
  fileAccessAllowed: boolean;
  requireSensitiveConfirm: boolean;
  memoryEnabled: boolean;
}

export interface ProactiveConfig {
  batteryAlerts: boolean;
  networkAlerts: boolean;
  dailyBriefing: boolean;
  pendingTaskAlerts: boolean;
  reminderAlerts: boolean;
  notificationSummaries: boolean;
}

export interface UsageMetrics {
  promptTokens: number;
  outputTokens: number;
  aiRequests: number;
  localCommandsHandled: number;
}
