/**
 * Deterministic language and script detection for J.A.R.V.I.S.
 * Supports English, Hindi (Devanagari), Urdu (Perso-Arabic/Nastaliq),
 * Hinglish (Romanized Hindi/Urdu), other non-Latin scripts, and unclear input detection.
 */

export type DetectedLangCode = 'hi' | 'ur' | 'ks' | 'hinglish' | 'en' | 'other' | 'unclear';

export interface DetectedLanguage {
  code: DetectedLangCode;
  bcp47: string;
  label: string;
  ttsStyleCue: string;
  aiDirective: string;
}

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const URDU_ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
// Distinct Kashmiri Perso-Arabic letters (ٲ، ٳ، ؠ، ۆ، وٗ، ۄ، یٛ)
const KASHMIRI_SCRIPT_RE = /[\u0672\u0673\u0620\u06C6\u06C4\u0657\u0656]/;
const OTHER_NON_LATIN_RE = /[\u0980-\u09FF\u0A00-\u0A7F\u0A80-\u0AFF\u0B80-\u0BFF\u0C00-\u0C7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u0400-\u04FF]/;

// Distinct Kashmiri (Koshur) vocabulary in Perso-Arabic, Devanagari, and Romanized Kashmiri
const KASHMIRI_PERSO_ARABIC_WORDS = [
  'کٲشُر',
  'کٲشر',
  'تُہؠ',
  'توہہ',
  'چھِو',
  'چُھس',
  'چُھکھ',
  'چُھ',
  'چَھ',
  'وارَے',
  'واریاہ',
  'کیٛاہ',
  'کِتھ',
  'پَٲٹھؠ',
  'بِہ',
  'میون',
  'چون',
  'پَنُن',
  'وُچھ',
  'وَنِو',
  'کَرِو',
  'شُکریہ',
  'آداب',
];

const KASHMIRI_DEVANAGARI_WORDS = [
  'कॉशुर',
  'कश्मीरी',
  'तोह्य',
  'छिव',
  'छुस',
  'छुख',
  'वारय',
  'वारियाह',
  'क्याह',
  'म्योन',
  'चोन',
  'पनुन',
  'वुछ',
];

const KASHMIRI_ROMAN_KEYWORDS = new Set([
  'koshur',
  'kashur',
  'kashmiri',
  'chhiv',
  'chhukh',
  'chhus',
  'chhu',
  'chha',
  'chu',
  'chiv',
  'tohi',
  'toh',
  'tseh',
  'tsah',
  'warai',
  'waria',
  'wariah',
  'waray',
  'myon',
  'myoon',
  'chon',
  'choon',
  'panun',
  'panin',
  'kariv',
  'karun',
  'vaniv',
  'waniv',
  'wanun',
  'wuchh',
  'wuchhiv',
  'kyaah',
  'kyah',
  'kith',
  'peth',
  'paeth',
  'manz',
  'yeti',
  'tati',
  'yoor',
  'toor',
  'mouj',
  'moul',
  'kahwa',
  'posh',
  'sheen',
  'treesh',
  'batte',
  'gash',
  'nab',
  'khosh',
  'poz',
  'thav',
  'booz',
  'booziv',
  'aadaab',
  'adab',
]);

// Distinct high-signal Hinglish / Roman-Hindi / Roman-Urdu vocabulary
const HINGLISH_KEYWORDS = new Set([
  'kya',
  'hai',
  'hain',
  'kaise',
  'kaisa',
  'kaisi',
  'ho',
  'hoon',
  'hun',
  'mera',
  'meri',
  'mere',
  'mujhe',
  'mujhko',
  'tum',
  'tumhara',
  'aap',
  'aapka',
  'aapki',
  'karo',
  'karna',
  'karke',
  'kardo',
  'kijiye',
  'batao',
  'bataiye',
  'banao',
  'banado',
  'samjhao',
  'theek',
  'thik',
  'accha',
  'achha',
  'nahi',
  'nahin',
  'haan',
  'hanji',
  'shukriya',
  'dhanyavaad',
  'dhanyawad',
  'namaste',
  'namaskar',
  'salam',
  'walaikum',
  'yaar',
  'bhai',
  'kal',
  'aaj',
  'abhi',
  'samay',
  'waqt',
  'baje',
  'kitna',
  'kitne',
  'chalu',
  'band',
  'suno',
  'bolo',
  'boliye',
  'madad',
  'kaam',
  'kyun',
  'kyon',
  'kahan',
  'kab',
  'kaun',
  'sab',
  'baat',
  'naam',
  'kholo',
  'bhejo',
  'likho',
  'padho',
  'ruko',
  'jao',
  'dobara',
  'haal',
  'chaal',
  'mausam',
  'sunao',
  'dikhao',
  'chahiye',
  'zaroori',
  'phir',
  'fir',
  'bilkul',
  'zaroor',
  'bahut',
  'bohot',
  'kuch',
  'mat',
  'yeh',
  'woh',
  'mein',
  'main',
  'hum',
]);

// Common unambiguous English tokens so short English commands are never flagged unclear
const ENGLISH_COMMON = new Set([
  'the', 'is', 'are', 'was', 'were', 'be', 'am', 'i', 'you', 'he', 'she', 'it', 'we', 'they',
  'what', 'when', 'where', 'why', 'how', 'who', 'can', 'could', 'would', 'should', 'will',
  'please', 'help', 'open', 'close', 'start', 'stop', 'create', 'make', 'build', 'check',
  'send', 'email', 'file', 'task', 'time', 'date', 'weather', 'news', 'hello', 'hi', 'hey',
  'yes', 'no', 'thanks', 'thank', 'good', 'morning', 'night', 'sleep', 'wake', 'repeat',
  'cancel', 'continue', 'resume', 'listening', 'speaking', 'jarvis', 'sir', 'voice', 'studio',
  'marketplace', 'security', 'files', 'vision', 'routines', 'memory', 'code', 'project',
  'status', 'battery', 'search', 'find', 'show', 'tell', 'me', 'my', 'a', 'an', 'to', 'of',
  'in', 'on', 'for', 'with', 'about', 'that', 'this', 'today', 'tomorrow', 'now', 'ok', 'okay',
  'camera', 'look', 'around', 'surroundings', 'see', 'speak', 'talk', 'learn', 'remember',
]);

export const LANGUAGE_PROFILES: Record<DetectedLangCode, DetectedLanguage> = {
  ks: {
    code: 'ks',
    bcp47: 'ks-IN',
    label: 'Kashmiri (Koshur)',
    ttsStyleCue:
      'Authentic, natural Kashmiri (Koshur) pronunciation with genuine Kashmiri vowel cadence, gentle palatalization, and warm respectful tone',
    aiDirective:
      'The user wants KASHMIRI (Koshur / کٲشُر). You MUST reply strictly in proper, idiomatic, grammatically accurate Kashmiri (Koshur) — using natural Kashmiri verbs (chhu, chha, chhiv, chhus, kariv, waniv, wuchhiv), polite pronouns (tohi / janaab / sir), and genuine Kashmiri expressions rather than Hindi or Urdu. Match the user\'s script (Perso-Arabic Kashmiri کٲشُر if they write in Perso-Arabic, Devanagari Kashmiri if they write in Devanagari, or clear natural Romanized Kashmiri when speaking or writing in Latin script). If the user teaches you a Kashmiri word or phrase, acknowledge it warmly in Kashmiri and call save_memory to store it under project "Kashmiri Vocabulary".',
  },
  hi: {
    code: 'hi',
    bcp47: 'hi-IN',
    label: 'Hindi',
    ttsStyleCue:
      'Natural native Hindi (India) pronunciation, authentic Hindi cadence and intonation, warm respectful delivery',
    aiDirective:
      'The user is speaking HINDI. You MUST reply strictly in natural, fluent Hindi (Devanagari script). Do NOT reply in English and do NOT translate the user message unless explicitly asked.',
  },
  ur: {
    code: 'ur',
    bcp47: 'ur-PK',
    label: 'Urdu',
    ttsStyleCue:
      'Natural native Urdu pronunciation, refined soft Urdu diction and rhythm, respectful conversational delivery',
    aiDirective:
      'The user is speaking URDU. You MUST reply strictly in natural, polite Urdu (Urdu Perso-Arabic script). Do NOT reply in English and do NOT translate the user message unless explicitly asked.',
  },
  hinglish: {
    code: 'hinglish',
    bcp47: 'hi-IN',
    label: 'Hinglish',
    ttsStyleCue:
      'Natural Indian Hinglish pronunciation and conversational cadence, smooth blend of Hindi and English words',
    aiDirective:
      'The user is speaking HINGLISH (Hindi/Urdu written in Latin script mixed with English). You MUST reply naturally in Hinglish matching their exact conversational tone and blend. Do NOT switch to pure English and do NOT translate unless explicitly asked.',
  },
  en: {
    code: 'en',
    bcp47: 'en-GB',
    label: 'English',
    ttsStyleCue:
      'Natural, crisp, articulate English pronunciation and poised conversational cadence',
    aiDirective:
      'The user is speaking ENGLISH. Reply naturally in concise, intelligent English.',
  },
  other: {
    code: 'other',
    bcp47: 'en-US',
    label: 'Auto-Matched',
    ttsStyleCue:
      'Native pronunciation and natural cadence matching the exact language of the spoken text',
    aiDirective:
      'Reply strictly in the exact same language and script as the user message. Match their conversational style and do NOT translate unless explicitly asked.',
  },
  unclear: {
    code: 'unclear',
    bcp47: 'en-GB',
    label: 'Unclear',
    ttsStyleCue: 'Calm, polite conversational English pronunciation',
    aiDirective:
      'The user input language is unclear or ambiguous. Briefly and politely ask which language they prefer (for example: English, Kashmiri, Hindi, Hinglish, or Urdu).',
  },
};

/**
 * Detects explicit user requests to switch J.A.R.V.I.S.'s spoken/reply language
 * (e.g. "speak in Kashmiri", "Kashmiri mein baat karo", "reply in English").
 */
export function detectExplicitLanguageRequest(rawText: string): DetectedLanguage | null {
  const lower = rawText.trim().toLowerCase();
  if (!lower) return null;

  const isSwitchVerb =
    /\b(?:speak|talk|reply|respond|answer|chat|switch|use|converse|bolo|bol|boliye|baat\s+karo|kariv|waniv)\b/i.test(
      lower
    ) || /(?:بات\s+کرو|بولو|بولیں|बात\s+करो|बोलो|बोलिए|کٲشُر\s*وَنِو)/.test(rawText);

  if (
    (isSwitchVerb && /\b(?:kashmiri|koshur|kashur)\b/i.test(lower)) ||
    /^(?:kashmiri|koshur)\s*(?:mode|please|mein|me)?[.!?]*$/i.test(lower) ||
    /(?:کٲشُر|کٲشر|کشمیری)\s*(?:منز|میں|وَنِو|بولو|بات)/.test(rawText) ||
    /(?:कश्मीरी|कॉशुर)\s*(?:में|बोलो|बात)/.test(rawText)
  ) {
    return LANGUAGE_PROFILES.ks;
  }

  if (isSwitchVerb && /\b(?:hindi)\b/i.test(lower)) {
    return LANGUAGE_PROFILES.hi;
  }
  if (isSwitchVerb && /\b(?:urdu)\b/i.test(lower)) {
    return LANGUAGE_PROFILES.ur;
  }
  if (isSwitchVerb && /\b(?:hinglish)\b/i.test(lower)) {
    return LANGUAGE_PROFILES.hinglish;
  }
  if (isSwitchVerb && /\b(?:english)\b/i.test(lower)) {
    return LANGUAGE_PROFILES.en;
  }

  return null;
}

export function detectLanguage(rawText: string): DetectedLanguage {
  const text = rawText.trim();
  if (!text) return LANGUAGE_PROFILES.unclear;

  // Explicit request like "speak in Kashmiri" immediately activates Kashmiri
  const explicit = detectExplicitLanguageRequest(text);
  if (explicit) return explicit;

  // Strip pure punctuation/numbers check
  const lettersOnly = text.replace(/[\s\d\p{P}\p{S}]+/gu, '');
  if (lettersOnly.length === 0) {
    return LANGUAGE_PROFILES.unclear;
  }

  // 1. Perso-Arabic script -> distinguish Kashmiri (Koshur) vs Urdu
  if (URDU_ARABIC_RE.test(text)) {
    if (
      KASHMIRI_SCRIPT_RE.test(text) ||
      KASHMIRI_PERSO_ARABIC_WORDS.some((w) => text.includes(w))
    ) {
      return LANGUAGE_PROFILES.ks;
    }
    return LANGUAGE_PROFILES.ur;
  }

  // 2. Devanagari script -> distinguish Kashmiri vs Hindi
  if (DEVANAGARI_RE.test(text)) {
    if (KASHMIRI_DEVANAGARI_WORDS.some((w) => text.includes(w))) {
      return LANGUAGE_PROFILES.ks;
    }
    return LANGUAGE_PROFILES.hi;
  }

  // 3. Other non-Latin scripts -> Auto-matched other language
  if (OTHER_NON_LATIN_RE.test(text)) {
    return LANGUAGE_PROFILES.other;
  }

  // 4. Latin script: distinguish Romanized Kashmiri vs Hinglish vs English vs unclear
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s']/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return LANGUAGE_PROFILES.unclear;
  }

  let kashmiriHits = 0;
  let hinglishHits = 0;
  let englishHits = 0;

  for (const w of words) {
    if (KASHMIRI_ROMAN_KEYWORDS.has(w)) kashmiriHits++;
    if (HINGLISH_KEYWORDS.has(w)) hinglishHits++;
    if (ENGLISH_COMMON.has(w)) englishHits++;
  }

  // Distinct high-signal Romanized Kashmiri tokens (even 1 unmistakable Kashmiri word like "chhiv", "tohi", "koshur", "wuchh", "warai")
  const strongKashmiriHits = words.filter(
    (w) =>
      KASHMIRI_ROMAN_KEYWORDS.has(w) &&
      !['aadaab', 'adab', 'ab', 'nab', 'sheen', 'posh'].includes(w)
  ).length;

  if (strongKashmiriHits >= 1 || kashmiriHits >= 2) {
    return LANGUAGE_PROFILES.ks;
  }

  // Strong Hinglish signal: even 1 distinct Hinglish word like "kya", "kaise", "batao", "namaste"
  const nonAmbiguousHinglishHits = words.filter(
    (w) => HINGLISH_KEYWORDS.has(w) && w !== 'main' && w !== 'band' && w !== 'hum' && w !== 'mat'
  ).length;

  if (nonAmbiguousHinglishHits >= 1 || hinglishHits >= 2) {
    return LANGUAGE_PROFILES.hinglish;
  }

  if (englishHits >= 1) {
    return LANGUAGE_PROFILES.en;
  }

  // Single short nonsense / consonant-only token with no vowels (e.g. "xkcdq", "zzzzz", "??")
  const hasVowels = /[aeiouy]/i.test(lettersOnly);
  if (!hasVowels || (words.length === 1 && words[0].length <= 2)) {
    return LANGUAGE_PROFILES.unclear;
  }

  // Standard Latin sentence (English or another Latin language — AI will mirror exact language)
  return LANGUAGE_PROFILES.en;
}
