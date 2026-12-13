export interface DeviceEnvironmentSnapshot {
  platform: 'android-native-bridge' | 'android-browser' | 'desktop-browser';
  online: boolean;
  batterySupported: boolean;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  nativeBridgeDetected: boolean;
  speechRecognitionSupported: boolean;
  speechSynthesisSupported: boolean;
  mediaDevicesSupported: boolean;
  userAgentSummary: string;
}

export interface AndroidCapabilityStatus {
  id: string;
  label: string;
  permissionName: string;
  browserSupported: boolean;
  nativeRequired: boolean;
  explanation: string;
  privacyImpact: string;
}

export const ANDROID_CAPABILITIES: AndroidCapabilityStatus[] = [
  {
    id: 'microphone',
    label: 'Microphone & Real-Time Voice',
    permissionName: 'RECORD_AUDIO / Browser Microphone',
    browserSupported: true,
    nativeRequired: false,
    explanation: 'Captures live voice for "Hey Jarvis" wake commands and real-time voice streaming.',
    privacyImpact: 'Audio is streamed only while actively listening; instant hardware mute is available in Security Center.',
  },
  {
    id: 'camera',
    label: 'Camera & Vision Capture',
    permissionName: 'CAMERA / Browser Camera',
    browserSupported: true,
    nativeRequired: false,
    explanation: 'Captures snapshots for Vision OCR, object inspection, and document scanning on demand.',
    privacyImpact: 'Camera turns on only when you explicitly trigger a capture in Vision Lab.',
  },
  {
    id: 'files',
    label: 'Selected Files & Media',
    permissionName: 'READ_MEDIA_* / System File Picker',
    browserSupported: true,
    nativeRequired: false,
    explanation: 'Opens user-selected images, video, audio, documents, and code for analysis and editing.',
    privacyImpact: 'J.A.R.V.I.S. only processes files and media you explicitly open or attach.',
  },
  {
    id: 'location',
    label: 'Location & Context Briefings',
    permissionName: 'ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION',
    browserSupported: true,
    nativeRequired: false,
    explanation: 'Provides location-aware briefings, local context, and location-triggered routines.',
    privacyImpact: 'Supports approximate or precise location and can be revoked anytime in Android App Settings.',
  },
  {
    id: 'background_mic',
    label: 'Background Wake-Word Service',
    permissionName: 'FOREGROUND_SERVICE_MICROPHONE',
    browserSupported: false,
    nativeRequired: true,
    explanation: 'Keeps wake-word listening alive when the app is minimized on Android via a visible foreground notification.',
    privacyImpact: 'Android enforces a persistent system indicator. Screen-off listening depends on OEM battery policy and cannot be guaranteed on all devices.',
  },
  {
    id: 'notifications',
    label: 'Notification Summaries',
    permissionName: 'BIND_NOTIFICATION_LISTENER_SERVICE',
    browserSupported: false,
    nativeRequired: true,
    explanation: 'Summarizes urgent notifications and missed calls when explicitly approved in Android Settings.',
    privacyImpact: 'Sensitive permission — never enabled automatically and never reads private messages without explicit opt-in.',
  },
  {
    id: 'phone_sms',
    label: 'Dialer, Contacts & SMS',
    permissionName: 'READ_CONTACTS / CALL_PHONE / SEND_SMS',
    browserSupported: false,
    nativeRequired: true,
    explanation: 'Looks up contacts and opens the dialer or prepares SMS messages with confirmation.',
    privacyImpact: 'Requires explicit confirmation before placing a call or sending any message.',
  },
  {
    id: 'hardware',
    label: 'Flashlight, Brightness, Volume & Bluetooth',
    permissionName: 'WRITE_SETTINGS / BLUETOOTH_CONNECT',
    browserSupported: false,
    nativeRequired: true,
    explanation: 'Controls device hardware toggles and pairs Bluetooth accessories via the native Android bridge.',
    privacyImpact: 'Unavailable in web browser sandbox; activates only inside the native Android package.',
  },
  {
    id: 'accessibility',
    label: 'App Automation Accessibility Service',
    permissionName: 'BIND_ACCESSIBILITY_SERVICE',
    browserSupported: false,
    nativeRequired: true,
    explanation: 'Optional user-enabled Android accessibility workflow for hands-free app navigation.',
    privacyImpact: 'High-sensitivity permission that Android requires the user to enable manually in System Accessibility Settings.',
  },
];

export interface NativeWakeServiceStatus {
  supported: boolean;
  running: boolean;
  foregroundNotificationActive: boolean;
  micPermissionGranted: boolean;
  notificationPermissionGranted: boolean;
  batteryOptimizationIgnored: boolean;
  androidSdkInt?: number;
  mode: 'native-android-foreground-service' | 'browser-foreground-only' | 'unavailable';
  detail: string;
}

export interface NativeRuntimePermissionsStatus {
  allGranted: boolean;
  missingCount: number;
  microphone: boolean;
  camera: boolean;
  storage: boolean;
  location: boolean;
  contacts: boolean;
  notifications: boolean;
  androidSdkInt?: number;
}

export interface JarvisAndroidBridgeApi {
  version?: string;
  androidSdkInt?: number;
  getVersion?: () => string;
  getDeviceTelemetry?: () => string;
  openApp?: (packageName: string) => boolean;
  toggleFlashlight?: (on: boolean) => boolean;
  openAndroidSettings?: (section: string) => boolean;
  speakNative?: (text: string, bcp47: string, speed: number, pitch: number) => boolean;
  stopNativeSpeech?: () => boolean;
  startNativeLiveVoice?: (bcp47: string) => boolean;
  stopNativeLiveVoice?: () => boolean;
  startWakeWordService?: () => boolean | string;
  stopWakeWordService?: () => boolean;
  pauseWakeWordForLiveVoice?: () => boolean;
  resumeWakeWordStandby?: () => boolean;
  getWakeWordServiceStatus?: () => NativeWakeServiceStatus | string;
  requestAndroid15Permissions?: () => boolean;
  requestAllStartupPermissions?: () => boolean;
  getRuntimePermissionsStatus?: () => NativeRuntimePermissionsStatus | string;
  hasNativeGeminiClient?: () => boolean;
  verifyGeminiKeyAsync?: (requestId: string, apiKey: string) => boolean;
  generateGeminiAsync?: (requestId: string, apiKey: string, payloadJson: string) => boolean;
  requestBatteryOptimizationExemption?: () => boolean;
}

declare global {
  interface Window {
    JarvisAndroidBridge?: JarvisAndroidBridgeApi;
    __jarvisOnWakeWordDetected?: (payload?: { phrase?: string; language?: string }) => void;
    __jarvisOnVoiceCommand?: (transcript: string) => void;
    __jarvisOnServiceStatusChanged?: (statusJson: string | NativeWakeServiceStatus) => void;
    __jarvisOnPermissionsChanged?: (statusJson: string | NativeRuntimePermissionsStatus) => void;
    __jarvisOnNativeGeminiResult?: (requestId: string, resultJson: string) => void;
    __jarvisOnNativeTtsDone?: () => void;
    __jarvisOnNativeLiveState?: (state: string, detail: string) => void;
    __jarvisOnNativeInputLevel?: (rms: number) => void;
  }
}

export function getNativeWakeServiceStatus(
  bridge: JarvisAndroidBridgeApi | undefined = typeof window !== 'undefined'
    ? window.JarvisAndroidBridge
    : undefined,
  speechRecognitionSupported = false
): NativeWakeServiceStatus {
  if (bridge && typeof bridge.getWakeWordServiceStatus === 'function') {
    try {
      const raw = bridge.getWakeWordServiceStatus();
      const parsed: Partial<NativeWakeServiceStatus> =
        typeof raw === 'string' ? JSON.parse(raw) : raw;
      return {
        supported: true,
        running: Boolean(parsed.running),
        foregroundNotificationActive: Boolean(parsed.foregroundNotificationActive),
        micPermissionGranted: Boolean(parsed.micPermissionGranted),
        notificationPermissionGranted: Boolean(parsed.notificationPermissionGranted),
        batteryOptimizationIgnored: Boolean(parsed.batteryOptimizationIgnored),
        androidSdkInt: parsed.androidSdkInt ?? bridge.androidSdkInt,
        mode: 'native-android-foreground-service',
        detail:
          parsed.detail ??
          (parsed.running
            ? 'Native Android foreground microphone service active with persistent notification.'
            : 'Native Android foreground service ready (OFF).'),
      };
    } catch {
      return {
        supported: true,
        running: false,
        foregroundNotificationActive: false,
        micPermissionGranted: false,
        notificationPermissionGranted: false,
        batteryOptimizationIgnored: false,
        androidSdkInt: bridge.androidSdkInt,
        mode: 'native-android-foreground-service',
        detail: 'Native Android bridge detected; tap "Hey Jarvis" to start the foreground microphone service.',
      };
    }
  }

  if (speechRecognitionSupported) {
    return {
      supported: false,
      running: false,
      foregroundNotificationActive: false,
      micPermissionGranted: true,
      notificationPermissionGranted: false,
      batteryOptimizationIgnored: false,
      mode: 'browser-foreground-only',
      detail:
        'Browser mode supports hands-free "Hey Jarvis" while this tab is open. Minimized or lock-screen background listening is supported inside the J.A.R.V.I.S. Android APK foreground service.',
    };
  }

  return {
    supported: false,
    running: false,
    foregroundNotificationActive: false,
    micPermissionGranted: false,
    notificationPermissionGranted: false,
    batteryOptimizationIgnored: false,
    mode: 'unavailable',
    detail:
      'Continuous wake-word listening is not supported in this browser. Install the J.A.R.V.I.S. Android APK for native Android 15 foreground-service wake detection.',
  };
}

export async function detectDeviceEnvironment(): Promise<DeviceEnvironmentSnapshot> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      platform: 'desktop-browser',
      online: true,
      batterySupported: false,
      batteryLevel: null,
      batteryCharging: null,
      nativeBridgeDetected: false,
      speechRecognitionSupported: false,
      speechSynthesisSupported: false,
      mediaDevicesSupported: false,
      userAgentSummary: 'Server runtime',
    };
  }

  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const nativeBridgeDetected = Boolean(window.JarvisAndroidBridge);
  const platform: DeviceEnvironmentSnapshot['platform'] = nativeBridgeDetected
    ? 'android-native-bridge'
    : isAndroid
    ? 'android-browser'
    : 'desktop-browser';

  let batterySupported = false;
  let batteryLevel: number | null = null;
  let batteryCharging: boolean | null = null;
  let nativeDeviceLabel = '';
  let nativeSpeechSupported = false;
  let nativeTtsSupported = false;

  // Prefer real Android BatteryManager & hardware telemetry when inside the installed APK
  if (window.JarvisAndroidBridge?.getDeviceTelemetry) {
    try {
      const parsed = JSON.parse(window.JarvisAndroidBridge.getDeviceTelemetry()) as {
        manufacturer?: string;
        model?: string;
        androidRelease?: string;
        batterySupported?: boolean;
        batteryLevel?: number | null;
        batteryCharging?: boolean;
        speechRecognitionAvailable?: boolean;
        ttsReady?: boolean;
      };
      if (parsed.batterySupported && typeof parsed.batteryLevel === 'number') {
        batterySupported = true;
        batteryLevel = parsed.batteryLevel;
        batteryCharging = Boolean(parsed.batteryCharging);
      }
      if (parsed.manufacturer || parsed.model) {
        nativeDeviceLabel = `${parsed.manufacturer ?? ''} ${parsed.model ?? ''} (Android ${parsed.androidRelease ?? ''})`.trim();
      }
      nativeSpeechSupported = Boolean(parsed.speechRecognitionAvailable);
      nativeTtsSupported = Boolean(parsed.ttsReady);
    } catch {
      // Fallback to browser APIs below
    }
  }

  const navWithBattery = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };

  if (!batterySupported && typeof navWithBattery.getBattery === 'function') {
    try {
      const bat = await navWithBattery.getBattery();
      batterySupported = true;
      batteryLevel = Math.round(bat.level * 100);
      batteryCharging = Boolean(bat.charging);
    } catch {
      batterySupported = false;
    }
  }

  const speechWin = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };

  return {
    platform,
    online: navigator.onLine,
    batterySupported,
    batteryLevel,
    batteryCharging,
    nativeBridgeDetected,
    speechRecognitionSupported: Boolean(
      nativeSpeechSupported || speechWin.SpeechRecognition || speechWin.webkitSpeechRecognition
    ),
    speechSynthesisSupported: Boolean(nativeTtsSupported || 'speechSynthesis' in window),
    mediaDevicesSupported: Boolean(navigator.mediaDevices?.getUserMedia),
    userAgentSummary: nativeDeviceLabel
      ? nativeDeviceLabel
      : nativeBridgeDetected
      ? 'Android Native APK'
      : isAndroid
      ? 'Android Mobile Web'
      : 'Desktop Web Browser',
  };
}
