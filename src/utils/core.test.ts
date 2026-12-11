import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resampleFloat32,
  float32ToInt16,
  int16ToFloat32,
  int16ToBase64,
  base64ToInt16,
  computeRmsLevel,
} from './audioPcm';
import { parseVoiceCommand } from './voiceCommands';
import { detectLanguage } from './languageDetect';
import { searchMarketplaceServices, searchPluginsByTask } from '../data/marketplaceCatalog';
import { getNativeWakeServiceStatus } from './androidBridge';
import { matchWakePhrase } from './wakeWordMatcher';

test('wakeWordMatcher: detects exact "Hey Jarvis", inline commands, phonetic STT variants, Hindi/Urdu, and rejects false triggers', () => {
  const exact = matchWakePhrase('Hey Jarvis');
  assert.equal(exact.matched, true);
  assert.equal(exact.isExactWakeOnly, true);
  assert.equal(exact.commandRemainder, '');

  const inline = matchWakePhrase('Hey Jarvis, create a GitHub repository named Demo');
  assert.equal(inline.matched, true);
  assert.equal(inline.isExactWakeOnly, false);
  assert.equal(inline.commandRemainder, 'create a GitHub repository named Demo');

  const phonetic = matchWakePhrase('hey jarviz');
  assert.equal(phonetic.matched, true);
  assert.equal(phonetic.isExactWakeOnly, true);

  const hindi = matchWakePhrase('हे जार्विस');
  assert.equal(hindi.matched, true);
  assert.equal(hindi.isExactWakeOnly, true);

  const urdu = matchWakePhrase('ہی جاروس');
  assert.equal(urdu.matched, true);
  assert.equal(urdu.isExactWakeOnly, true);

  const nonMatch = matchWakePhrase('Hey there how is the weather today');
  assert.equal(nonMatch.matched, false);
});

test('audioPcm: resamples 48kHz audio cleanly down to 16kHz', () => {
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * i) / 48);
  }
  const output = resampleFloat32(input, 48000, 16000);
  assert.equal(output.length, 160);
  assert.ok(output.every((v) => v >= -1 && v <= 1));
});

test('audioPcm: round-trips Float32 -> Int16 -> Base64 -> Int16 -> Float32', () => {
  const original = new Float32Array([0, 0.5, -0.5, 0.99, -0.99]);
  const pcm = float32ToInt16(original);
  const b64 = int16ToBase64(pcm);
  const decoded = base64ToInt16(b64);
  const recovered = int16ToFloat32(decoded);

  assert.equal(recovered.length, original.length);
  for (let i = 0; i < original.length; i++) {
    assert.ok(Math.abs(recovered[i] - original[i]) < 0.001);
  }
});

test('audioPcm: computes accurate RMS level', () => {
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0, 0])), 0);
  const half = computeRmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]));
  assert.ok(Math.abs(half - 0.5) < 0.0001);
});

test('languageDetect: accurately distinguishes English, Hindi, Urdu, Hinglish, and unclear input', () => {
  assert.equal(detectLanguage('Check my tasks for today').code, 'en');
  assert.equal(detectLanguage('Check my tasks for today').bcp47, 'en-GB');

  assert.equal(detectLanguage('नमस्ते जार्विस, आज का मौसम कैसा है?').code, 'hi');
  assert.equal(detectLanguage('नमस्ते जार्विस, आज का मौसम कैसा है?').bcp47, 'hi-IN');

  assert.equal(detectLanguage('السلام علیکم جاروس، آج موسم کیسا ہے؟').code, 'ur');
  assert.equal(detectLanguage('السلام علیکم جاروس، آج موسم کیسا ہے؟').bcp47, 'ur-PK');

  assert.equal(detectLanguage('Hey Jarvis aaj ka plan kya hai?').code, 'hinglish');
  assert.equal(detectLanguage('Hey Jarvis aaj ka plan kya hai?').bcp47, 'hi-IN');

  assert.equal(detectLanguage('??? 1234').code, 'unclear');
  assert.equal(detectLanguage('xkcdq').code, 'unclear');
});

test('voiceCommands: recognizes exact wake phrase in English, Hindi, and Urdu', () => {
  const en = parseVoiceCommand('Hey Jarvis');
  assert.equal(en.type, 'wake');
  assert.equal(en.localResponse, 'Yes, sir.');
  assert.equal(en.detectedLanguage.code, 'en');

  const hi = parseVoiceCommand('हे जार्विस');
  assert.equal(hi.type, 'wake');
  assert.equal(hi.detectedLanguage.code, 'hi');
  assert.ok(hi.localResponse?.includes('जी सर'));

  const ur = parseVoiceCommand('ہی جاروس');
  assert.equal(ur.type, 'wake');
  assert.equal(ur.detectedLanguage.code, 'ur');
  assert.ok(ur.localResponse?.includes('جی سر'));
});

test('voiceCommands: replies in exact matching language for local time queries', () => {
  const hiTime = parseVoiceCommand('समय क्या हुआ है');
  assert.equal(hiTime.type, 'time_check');
  assert.equal(hiTime.detectedLanguage.code, 'hi');
  assert.ok(hiTime.localResponse?.includes('स्थानीय समय'));

  const urTime = parseVoiceCommand('وقت کیا ہوا ہے');
  assert.equal(urTime.type, 'time_check');
  assert.equal(urTime.detectedLanguage.code, 'ur');
  assert.ok(urTime.localResponse?.includes('مقامی وقت'));

  const hinglishTime = parseVoiceCommand('Time kya hai');
  assert.equal(hinglishTime.type, 'time_check');
  assert.equal(hinglishTime.detectedLanguage.code, 'hinglish');
  assert.ok(hinglishTime.localResponse?.includes('abhi local time'));
});

test('voiceCommands: handles Sleep Jarvis, Stop listening, Continue listening, Stop speaking, Cancel task, Repeat that', () => {
  assert.equal(parseVoiceCommand('Sleep Jarvis').type, 'sleep');
  assert.equal(parseVoiceCommand('Stop listening').type, 'stop_listening');
  assert.equal(parseVoiceCommand('Continue listening').type, 'continue_listening');
  assert.equal(parseVoiceCommand('Stop speaking').type, 'stop_speaking');
  assert.equal(parseVoiceCommand('Cancel task').type, 'cancel_task');
  assert.equal(parseVoiceCommand('Repeat that').type, 'repeat_that');
});

test('voiceCommands: asks briefly when input language is unclear', () => {
  const res = parseVoiceCommand('xzqpt');
  assert.equal(res.type, 'unclear');
  assert.ok(res.localResponse?.toLowerCase().includes('preferred language'));
});

test('voiceCommands: strips wake phrase and passes through conversational prompt with detected language', () => {
  const res = parseVoiceCommand('Hey Jarvis, aaj ka schedule batao');
  assert.equal(res.type, 'none');
  assert.equal(res.remainingPrompt, 'aaj ka schedule batao');
  assert.equal(res.detectedLanguage.code, 'hinglish');
});

test('voiceCommands: routes local module navigation without AI cost', () => {
  const res = parseVoiceCommand('Hey Jarvis, open Voice Studio');
  assert.equal(res.type, 'navigate');
  assert.equal(res.targetModule, 'voice');
});

test('androidBridge: honestly reports browser foreground-only vs native Android 15 foreground service', () => {
  const browserOnly = getNativeWakeServiceStatus(undefined, true);
  assert.equal(browserOnly.mode, 'browser-foreground-only');
  assert.equal(browserOnly.supported, false);
  assert.equal(browserOnly.foregroundNotificationActive, false);

  const nativeStatus = getNativeWakeServiceStatus(
    {
      getWakeWordServiceStatus: () =>
        JSON.stringify({
          running: true,
          foregroundNotificationActive: true,
          batteryOptimizationIgnored: true,
          micPermissionGranted: true,
          notificationPermissionGranted: true,
          androidSdkInt: 35,
          detail: 'Android 15 foreground microphone service active.',
        }),
    },
    false
  );
  assert.equal(nativeStatus.mode, 'native-android-foreground-service');
  assert.equal(nativeStatus.supported, true);
  assert.equal(nativeStatus.running, true);
  assert.equal(nativeStatus.androidSdkInt, 35);
});

test('marketplaceCatalog: task-based search "Send email" finds Gmail and Email plugin honestly', () => {
  const services = searchMarketplaceServices('Send email');
  assert.ok(services.some((s) => s.id === 'gmail'));
  const gmail = services.find((s) => s.id === 'gmail')!;
  assert.equal(gmail.status, 'requires_oauth');

  const plugins = searchPluginsByTask('Send email');
  assert.ok(plugins.some((p) => p.id === 'plugin-google-workspace'));
});

test('marketplaceCatalog: never reports external OAuth services as falsely connected unless explicitly in connectedServiceIds', () => {
  const external = searchMarketplaceServices('', 'Google Services');
  assert.ok(external.length >= 6);
  for (const svc of external) {
    assert.notEqual(svc.status, 'available_local');
  }

  const activeBefore = searchMarketplaceServices('', 'Development', 'active');
  assert.equal(activeBefore.length, 0);

  const activeWithGithub = searchMarketplaceServices('', 'Development', 'active', new Set(['github']));
  assert.equal(activeWithGithub.length, 1);
  assert.equal(activeWithGithub[0].id, 'github');
});
