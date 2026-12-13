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
import { detectLanguage, detectExplicitLanguageRequest, LANGUAGE_PROFILES } from './languageDetect';
import { searchMarketplaceServices, searchPluginsByTask } from '../data/marketplaceCatalog';
import { getNativeWakeServiceStatus } from './androidBridge';
import { matchWakePhrase } from './wakeWordMatcher';
import { normalizeServerUrl, resolveApiUrl, resolveLiveWsUrl } from './serverConfig';
import { extractAutoMemories, mergeLearnedMemories } from './memoryLearner';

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

test('serverConfig: normalizes valid URLs, strips trailing /api paths, rejects invalid/unsafe URLs, and builds API + WS endpoints', () => {
  const clean = normalizeServerUrl('https://jarvis.example.com/api/health/');
  assert.equal(clean.ok, true);
  if (clean.ok) assert.equal(clean.url, 'https://jarvis.example.com');

  const autoHttps = normalizeServerUrl('my-jarvis.run.app');
  assert.equal(autoHttps.ok, true);
  if (autoHttps.ok) assert.equal(autoHttps.url, 'https://my-jarvis.run.app');

  const localHttp = normalizeServerUrl('192.168.1.42:3000');
  assert.equal(localHttp.ok, true);
  if (localHttp.ok) assert.equal(localHttp.url, 'http://192.168.1.42:3000');

  const empty = normalizeServerUrl('');
  assert.equal(empty.ok, true);
  if (empty.ok) assert.equal(empty.url, '');

  const badProto = normalizeServerUrl('javascript:alert(1)');
  assert.equal(badProto.ok, false);

  const creds = normalizeServerUrl('https://user:pass@example.com');
  assert.equal(creds.ok, false);

  assert.equal(resolveApiUrl('/api/chat', 'https://jarvis.example.com/'), 'https://jarvis.example.com/api/chat');
  assert.equal(
    resolveLiveWsUrl('Charon', 'male', 'https://jarvis.example.com'),
    'wss://jarvis.example.com/ws/live?voice=Charon&persona=male'
  );
  assert.equal(
    resolveLiveWsUrl('Charon', 'male', 'http://192.168.1.42:3000'),
    'ws://192.168.1.42:3000/ws/live?voice=Charon&persona=male'
  );
});

test('languageDetect & voiceCommands: detects Kashmiri (Koshur), handles language switching, vocabulary learning, and surroundings camera requests', () => {
  assert.equal(detectLanguage('تُہؠ چِھو وارَے؟ کٲشُر زبان').code, 'ks');
  assert.equal(detectLanguage('Tohi chhiv warai? Koshur bol').code, 'ks');
  assert.equal(detectExplicitLanguageRequest('Speak in Kashmiri please')?.code, 'ks');
  assert.equal(detectExplicitLanguageRequest('Kashmiri mein baat karo')?.code, 'ks');

  const sw = parseVoiceCommand('Speak in Kashmiri');
  assert.equal(sw.type, 'switch_language');
  assert.equal(sw.targetLanguage?.code, 'ks');
  assert.ok(sw.localResponse?.toLowerCase().includes('koshur'));

  const learn = parseVoiceCommand('Learn Kashmiri: Poz means true');
  assert.equal(learn.type, 'learn_kashmiri');
  assert.equal(learn.kashmiriTerm, 'Poz');
  assert.equal(learn.kashmiriMeaning, 'true');

  const ksTime = parseVoiceCommand('What time is it?', LANGUAGE_PROFILES.ks);
  assert.equal(ksTime.type, 'time_check');
  assert.equal(ksTime.detectedLanguage.code, 'ks');
  assert.ok(ksTime.localResponse?.includes('waqt'));

  const cam = parseVoiceCommand('Look around and tell me what you see');
  assert.equal(cam.type, 'view_surroundings');
  assert.ok(cam.surroundingsPrompt && cam.surroundingsPrompt.length > 5);

  const ksCam = parseVoiceCommand('Wuchh kya chhu');
  assert.equal(ksCam.type, 'view_surroundings');
});

test('memoryLearner: automatically extracts name, Kashmiri vocabulary, preferences, and daily routines without duplicates', () => {
  const c1 = extractAutoMemories('My name is Aadil and every morning at 7 AM I drink kahwa.');
  assert.ok(c1.some((c) => c.title === 'User Name' && c.content.includes('Aadil')));
  assert.ok(c1.some((c) => c.project === 'Daily Routines' && c.content.includes('every morning')));

  const c2 = extractAutoMemories('Learn Kashmiri: Waria means very good');
  assert.ok(c2.some((c) => c.title === 'Kashmiri: Waria' && c.project === 'Kashmiri Vocabulary'));

  const merged1 = mergeLearnedMemories([], [...c1, ...c2]);
  assert.equal(merged1.next.length, 3);

  // Re-merging identical facts must not duplicate
  const merged2 = mergeLearnedMemories(merged1.next, [...c1, ...c2]);
  assert.equal(merged2.next.length, 3);
  assert.equal(merged2.added.length, 0);
});

