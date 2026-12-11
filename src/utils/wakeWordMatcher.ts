/**
 * Lightweight local wake-word matcher for "Hey Jarvis".
 * Handles exact matches and common microphone STT phonetic variations
 * (e.g., "hey jarviz", "hey jarvish", "he jarvis", Hindi/Urdu scripts)
 * while rejecting unrelated speech to avoid false triggers.
 */
export interface WakePhraseMatch {
  matched: boolean;
  exactPhrase: string;
  commandRemainder: string;
  isExactWakeOnly: boolean;
}

// Primary patterns prioritizing "Hey Jarvis" and close STT phonetic variants
const WAKE_TRIGGER_REGEXES: RegExp[] = [
  // Exact or near-exact English "Hey Jarvis" anywhere in the utterance (e.g., after brief background noise)
  /\b(?:hey|he|hay|hey,|a|ay|ok|okay|hi|hello)\s+(?:jarvis|jarviz|jarvish|jarvus|jarvas|jarves|charvis|garvis|jarviss|jarvice)\b[,\s.!?-]*/i,
  // Standalone "Jarvis" at the start of an utterance
  /^\s*(?:jarvis|jarviz|jarvish|jarvus)\b[,\s.!?-]*/i,
  // Hindi Devanagari "हे जार्विस" / "जार्विस"
  /(?:हे|हाय|हेलो|अरे)?\s*(?:जार्विस|जारविस|जर्विस)[,\s।!?-]*/i,
  // Urdu script "ہی جاروس" / "جاروس"
  /(?:ہی|ہیلو|اے)?\s*(?:جاروس|جاروِس)[,\s۔!?-]*/i,
];

export function matchWakePhrase(rawTranscript: string): WakePhraseMatch {
  const trimmed = rawTranscript.trim();
  if (!trimmed) {
    return {
      matched: false,
      exactPhrase: '',
      commandRemainder: '',
      isExactWakeOnly: false,
    };
  }

  for (const regex of WAKE_TRIGGER_REGEXES) {
    const match = regex.exec(trimmed);
    if (match) {
      const matchedText = match[0].trim();
      const afterIndex = match.index + match[0].length;
      const remainder = trimmed.slice(afterIndex).trim();
      return {
        matched: true,
        exactPhrase: matchedText,
        commandRemainder: remainder,
        isExactWakeOnly: remainder.length === 0,
      };
    }
  }

  return {
    matched: false,
    exactPhrase: '',
    commandRemainder: '',
    isExactWakeOnly: false,
  };
}
