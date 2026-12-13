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
import {
  buildJarvisChatPrompt,
  callGeminiServer,
  clearCustomApiKey,
  formatVerificationSummary,
  isNativeAndroidGeminiBridgeAvailable,
  maskApiKey,
  parseSseEventLine,
  saveCustomApiKey,
  streamGeminiServer,
  toDisplayString,
  validateApiKeyFormat,
  verifyGeminiApiKey,
} from './geminiClient';
import { sanitizeActivityLogs } from '../services/storage';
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

test('geminiClient: parses SSE stream events, builds multilingual prompts, and safely flattens error objects', () => {
  const chunkEvt = parseSseEventLine('data: {"chunk":"All systems online, sir."}');
  assert.equal(chunkEvt?.chunk, 'All systems online, sir.');
  assert.equal(chunkEvt?.done, false);

  const doneEvt = parseSseEventLine('data: {"done":true,"usage":{"promptTokens":12,"outputTokens":8}}');
  assert.equal(doneEvt?.done, true);
  assert.equal(doneEvt?.usage?.promptTokens, 12);
  assert.equal(doneEvt?.usage?.outputTokens, 8);

  const errEvt = parseSseEventLine('data: {"error":{"code":429,"message":"Rate limit reached","status":"RESOURCE_EXHAUSTED"}}');
  assert.equal(errEvt?.error, 'Rate limit reached');

  assert.equal(parseSseEventLine(': keepalive'), null);
  assert.equal(parseSseEventLine('data: not-json'), null);

  const prompt = buildJarvisChatPrompt({
    message: 'Check status',
    persona: 'male',
    languageLabel: 'English',
    languageCode: 'en',
    isVoiceMode: false,
    memories: [{ title: 'User Name', content: 'Aadil' }],
    history: [{ role: 'user', text: 'Hello' }],
  });
  assert.ok(prompt.includes('J.A.R.V.I.S.'));
  assert.ok(prompt.includes('User Name: Aadil'));
  assert.ok(prompt.includes('User: Check status'));

  assert.equal(validateApiKeyFormat('AIzaSyExampleKey1234567890').ok, true);
  assert.equal(validateApiKeyFormat('').ok, false);
  assert.equal(validateApiKeyFormat('https://example.com').ok, false);
  assert.equal(validateApiKeyFormat('key with spaces').ok, false);
  assert.equal(maskApiKey('AIzaSyExampleKey1234567890'), 'AIzaSy••••••••7890');
  assert.equal(maskApiKey(''), 'Default server key');

  assert.equal(
    formatVerificationSummary(
      {
        ok: true,
        verified: true,
        latencyMs: 920,
        checks: {
          format: { ok: true },
          textModel: { ok: true, latencyMs: 600 },
          liveVoice: { ok: true, latencyMs: 320 },
        },
      },
      'Default server key'
    ),
    'Default server key verified (Text & Vision OK · Live Voice OK · 920ms).'
  );
  assert.equal(
    formatVerificationSummary(
      { ok: false, verified: false, error: 'API key not valid.' },
      'Custom key'
    ),
    'Custom key failed: API key not valid.'
  );

  assert.equal(
    toDisplayString({ code: 400, message: 'Invalid argument.', status: 'INVALID_ARGUMENT' }),
    'Invalid argument.'
  );
  assert.equal(
    toDisplayString({ error: { code: 403, message: 'Permission denied', status: 'PERMISSION_DENIED' } }),
    'Permission denied'
  );
  assert.equal(
    toDisplayString({ code: 500, status: 'INTERNAL' }),
    'HTTP 500 INTERNAL'
  );

  const sanitized = sanitizeActivityLogs([
    {
      id: 'act-1',
      timestamp: '09:00:00',
      category: 'ai',
      action: 'API Failed',
      detail: { code: 400, message: 'Structured error object stored previously', status: 'INVALID_ARGUMENT' },
      outcome: 'error',
    },
  ]);
  assert.equal(sanitized.length, 1);
  assert.equal(typeof sanitized[0].detail, 'string');
  assert.equal(sanitized[0].detail, 'Structured error object stored previously');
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

test('geminiClient: native Android APK bridge verifies API keys and executes generate/stream without 503 offline errors', async () => {
  const store = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
    JarvisAndroidBridge: {
      hasNativeGeminiClient: () => true,
      verifyGeminiKeyAsync: (requestId: string, apiKey: string) => {
        queueMicrotask(() => {
          const cb = (globalThis as unknown as { window?: { __jarvisOnNativeGeminiResult?: (id: string, json: string) => void } }).window?.__jarvisOnNativeGeminiResult;
          if (apiKey === 'AIzaSyValidAndroidKey123456') {
            cb?.(
              requestId,
              JSON.stringify({
                ok: true,
                verified: true,
                mode: 'custom',
                model: 'gemini-2.5-flash',
                latencyMs: 420,
                checks: {
                  format: { ok: true, detail: 'Key format valid' },
                  textModel: { ok: true, model: 'gemini-2.5-flash', latencyMs: 420 },
                  liveVoice: { ok: true, detail: 'Native Android voice engine ready' },
                },
              })
            );
          } else {
            cb?.(
              requestId,
              JSON.stringify({
                ok: false,
                verified: false,
                mode: 'custom',
                error: 'API key not valid. Please pass a valid API key.',
              })
            );
          }
        });
        return true;
      },
      generateGeminiAsync: (requestId: string, _apiKey: string, payloadJson: string) => {
        queueMicrotask(() => {
          const parsed = JSON.parse(payloadJson) as { parts: Array<{ text?: string }> };
          const cb = (globalThis as unknown as { window?: { __jarvisOnNativeGeminiResult?: (id: string, json: string) => void } }).window?.__jarvisOnNativeGeminiResult;
          cb?.(
            requestId,
            JSON.stringify({
              ok: true,
              status: 200,
              reply: `Android native reply for: ${parsed.parts[0]?.text ?? ''}`,
              usage: { promptTokens: 15, outputTokens: 9 },
            })
          );
        });
        return true;
      },
    },
  };

  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  (globalThis as unknown as { window?: unknown }).window = mockWindow;
  try {
    assert.equal(isNativeAndroidGeminiBridgeAvailable(), true);

    // 1. Missing saved key gives clear guidance instead of 503
    const emptyCheck = await verifyGeminiApiKey();
    assert.equal(emptyCheck.ok, false);
    assert.ok(emptyCheck.error?.includes('Paste your personal Gemini API key'));

    // 2. Invalid key rejected cleanly via native bridge
    const badCheck = await verifyGeminiApiKey('AIzaSyBadAndroidKey999999');
    assert.equal(badCheck.ok, false);
    assert.equal(badCheck.error, 'API key not valid. Please pass a valid API key.');

    // 3. Valid key verified cleanly via native bridge
    const goodCheck = await verifyGeminiApiKey('AIzaSyValidAndroidKey123456');
    assert.equal(goodCheck.ok, true);
    assert.equal(goodCheck.verified, true);
    assert.equal(goodCheck.model, 'gemini-2.5-flash');
    assert.equal(goodCheck.checks?.textModel.ok, true);

    // 4. Saved key executes both callGeminiServer and streamGeminiServer through native bridge
    saveCustomApiKey('AIzaSyValidAndroidKey123456');
    const genRes = await callGeminiServer({ parts: [{ text: 'Hello APK' }] });
    assert.equal(genRes.ok, true);
    assert.equal(genRes.reply, 'Android native reply for: Hello APK');
    assert.equal(genRes.usage?.outputTokens, 9);

    let streamedText = '';
    const streamRes = await streamGeminiServer({
      parts: [{ text: 'Stream APK' }],
      onChunk: (acc) => {
        streamedText = acc;
      },
    });
    assert.equal(streamRes.ok, true);
    assert.equal(streamedText, 'Android native reply for: Stream APK');

    clearCustomApiKey();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
    }
  }
});


