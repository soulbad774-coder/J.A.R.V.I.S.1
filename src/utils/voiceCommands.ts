import { ModuleId } from '../types/jarvis';
import { DetectedLanguage, detectLanguage } from './languageDetect';

export type LocalVoiceCommandType =
  | 'wake'
  | 'sleep'
  | 'stop_listening'
  | 'continue_listening'
  | 'stop_speaking'
  | 'cancel_task'
  | 'repeat_that'
  | 'navigate'
  | 'time_check'
  | 'date_check'
  | 'create_task'
  | 'device_status'
  | 'flashlight'
  | 'integration_status'
  | 'greeting'
  | 'unclear'
  | 'none';

export interface ParsedVoiceCommand {
  type: LocalVoiceCommandType;
  remainingPrompt: string;
  detectedLanguage: DetectedLanguage;
  targetModule?: ModuleId;
  taskTitle?: string;
  flashlightOn?: boolean;
  integrationQuery?: string;
  localResponse?: string;
}

const WAKE_PATTERNS = [
  /^(?:hey|hi|ok|okay|hello)\s+jarvis[,\s.!?-]*/i,
  /^jarvis[,\s.!?-]+/i,
  /^(?:हे|हाय|हेलो|अरे)?\s*जार्विस[,\s।!?-]*/i,
  /^(?:ہی|ہیلو|اے)?\s*جاروس[,\s۔!?-]*/i,
];

function localizedReply(
  lang: DetectedLanguage,
  replies: { en: string; hi: string; ur: string; hinglish: string }
): string {
  if (lang.code === 'hi') return replies.hi;
  if (lang.code === 'ur') return replies.ur;
  if (lang.code === 'hinglish') return replies.hinglish;
  return replies.en;
}

export function parseVoiceCommand(rawInput: string): ParsedVoiceCommand {
  const trimmed = rawInput.trim();
  const detectedLanguage = detectLanguage(trimmed);

  if (!trimmed) {
    return { type: 'none', remainingPrompt: '', detectedLanguage };
  }

  if (detectedLanguage.code === 'unclear') {
    return {
      type: 'unclear',
      remainingPrompt: '',
      detectedLanguage,
      localResponse:
        'I did not clearly catch your preferred language, sir. Would you like to continue in English, Hindi, Hinglish, or Urdu?',
    };
  }

  const lower = trimmed.toLowerCase();

  // Sleep Jarvis (English, Hindi, Hinglish, Urdu)
  if (
    /^(?:hey\s+jarvis[,\s]*)?sleep\s+jarvis[.!?]*$/i.test(lower) ||
    /^(?:hey\s+jarvis[,\s]*)?(?:so\s+jao|sojao)\s*jarvis[.!?]*$/i.test(lower) ||
    /^(?:हे\s+जार्विस[,\s]*)?सो\s*जाओ(?:\s*जार्विस)?[।.!?]*$/i.test(trimmed) ||
    /^(?:ہی\s+جاروس[,\s]*)?سو\s*جاؤ(?:\s*جاروس)?[۔.!?]*$/i.test(trimmed)
  ) {
    return {
      type: 'sleep',
      remainingPrompt: '',
      detectedLanguage,
      localResponse: localizedReply(detectedLanguage, {
        en: 'Entering sleep mode, sir. Say "Hey Jarvis" whenever you need me.',
        hi: 'जी सर, मैं स्लीप मोड में जा रहा हूँ। जब भी ज़रूरत हो, "हे जार्विस" कहें।',
        ur: 'جی سر، میں سلیپ موڈ میں جا رہا ہوں۔ جب ضرورت ہو، "ہی جاروس" کہیں۔',
        hinglish: 'Theek hai sir, sleep mode on kar raha hoon. Jab zaroorat ho, "Hey Jarvis" boliyega.',
      }),
    };
  }

  // Stop listening
  if (
    /^(?:hey\s+jarvis[,\s]*)?stop\s+listening[.!?]*$/i.test(lower) ||
    /^(?:सुनना\s+बंद\s+करो|माइक\s+बंद\s+करो)[।.!?]*$/i.test(trimmed) ||
    /^(?:سننا\s+بند\s+کرو|مائیک\s+بند\s+کرو)[۔.!?]*$/i.test(trimmed)
  ) {
    return {
      type: 'stop_listening',
      remainingPrompt: '',
      detectedLanguage,
      localResponse: localizedReply(detectedLanguage, {
        en: 'Microphone listening paused, sir.',
        hi: 'जी सर, माइक्रोफ़ोन सुनना रोक दिया गया है।',
        ur: 'جی سر، مائیکروفون سننا روک دیا گیا ہے۔',
        hinglish: 'Theek hai sir, listening pause kar di hai.',
      }),
    };
  }

  // Continue listening
  if (
    /^(?:hey\s+jarvis[,\s]*)?(?:continue|resume)\s+listening[.!?]*$/i.test(lower) ||
    /^(?:सुनना\s+शुरू\s+करो|दोबारा\s+सुनो)[।.!?]*$/i.test(trimmed)
  ) {
    return {
      type: 'continue_listening',
      remainingPrompt: '',
      detectedLanguage,
      localResponse: localizedReply(detectedLanguage, {
        en: 'Resuming voice monitoring, sir.',
        hi: 'जी सर, मैं फिर से सुन रहा हूँ।',
        ur: 'جی سر، میں دوبارہ سن رہا ہوں۔',
        hinglish: 'Ji sir, voice listening phir se shuru kar di hai.',
      }),
    };
  }

  // Stop speaking
  if (
    /^(?:hey\s+jarvis[,\s]*)?stop\s+speaking[.!?]*$/i.test(lower) ||
    /^(?:बोलना\s+बंद\s+करो|चुप\s+हो\s+जाओ)[।.!?]*$/i.test(trimmed) ||
    /^(?:بولنا\s+بند\s+کرو|خاموش\s+ہو\s+جاؤ)[۔.!?]*$/i.test(trimmed) ||
    /^(?:bolna\s+band\s+karo|chup\s+ho\s+jao)[.!?]*$/i.test(lower)
  ) {
    return {
      type: 'stop_speaking',
      remainingPrompt: '',
      detectedLanguage,
      localResponse: localizedReply(detectedLanguage, {
        en: 'Audio output halted.',
        hi: 'जी सर, आवाज़ रोक दी गई है।',
        ur: 'جی سر، آواز روک دی گئی ہے۔',
        hinglish: 'Ji sir, audio rok diya hai.',
      }),
    };
  }

  // Cancel task
  if (/^(?:hey\s+jarvis[,\s]*)?cancel\s+task[.!?]*$/i.test(lower)) {
    return {
      type: 'cancel_task',
      remainingPrompt: '',
      detectedLanguage,
      localResponse: localizedReply(detectedLanguage, {
        en: 'Cancelling the active task now, sir.',
        hi: 'जी सर, सक्रिय कार्य रद्द किया जा रहा है।',
        ur: 'جی سر، جاری کام منسوخ کیا جا رہا ہے۔',
        hinglish: 'Ji sir, active task cancel kar raha hoon.',
      }),
    };
  }

  // Repeat that
  if (
    /^(?:hey\s+jarvis[,\s]*)?repeat\s+that[.!?]*$/i.test(lower) ||
    /^(?:दोबारा\s+बोलो|फिर\s+से\s+बताओ)[।.!?]*$/i.test(trimmed) ||
    /^(?:dobara\s+bolo|phir\s+se\s+batao)[.!?]*$/i.test(lower) ||
    /^(?:دوبارہ\s+بتاؤ|پھر\s+سے\s+بولو)[۔.!?]*$/i.test(trimmed)
  ) {
    return {
      type: 'repeat_that',
      remainingPrompt: '',
      detectedLanguage,
    };
  }

  // Strip wake phrase if present
  let stripped = trimmed;
  let hadWake = false;
  for (const pattern of WAKE_PATTERNS) {
    if (pattern.test(stripped)) {
      stripped = stripped.replace(pattern, '').trim();
      hadWake = true;
      break;
    }
  }

  if (hadWake && stripped.length === 0) {
    return {
      type: 'wake',
      remainingPrompt: '',
      detectedLanguage,
      localResponse: localizedReply(detectedLanguage, {
        en: 'Yes, sir.',
        hi: 'जी सर, बताइए।',
        ur: 'جی سر، فرمائیے۔',
        hinglish: 'Ji sir, boliye.',
      }),
    };
  }

  // Re-detect language on the actual command after removing wake phrase
  const commandLang = stripped.length > 0 ? detectLanguage(stripped) : detectedLanguage;

  // Fast local navigation commands
  const navMap: Array<{ regex: RegExp; module: ModuleId; label: string }> = [
    { regex: /^open\s+(?:voice\s+studio|voice\s+settings)$/i, module: 'voice', label: 'Voice Studio' },
    { regex: /^open\s+(?:app\s+marketplace|marketplace|plugins|apps)$/i, module: 'marketplace', label: 'App Marketplace' },
    { regex: /^open\s+(?:file\s+manager|files|vision)$/i, module: 'files', label: 'Files & Vision' },
    { regex: /^open\s+(?:coding\s+workspace|dev\s+studio|developer\s+workspace|tasks)$/i, module: 'studio', label: 'Dev Studio & Tasks' },
    { regex: /^open\s+(?:routines|automations|memory)$/i, module: 'routines', label: 'Routines & Memory' },
    { regex: /^open\s+(?:security|security\s+center|permissions|settings)$/i, module: 'security', label: 'Security Center' },
    { regex: /^open\s+(?:dashboard|command\s+hub|home)$/i, module: 'command', label: 'Command Hub' },
  ];

  for (const item of navMap) {
    if (item.regex.test(stripped)) {
      return {
        type: 'navigate',
        remainingPrompt: '',
        detectedLanguage: commandLang,
        targetModule: item.module,
        localResponse: `Opening ${item.label}, sir.`,
      };
    }
  }

  // Fast local time query in English, Hindi, Hinglish, Urdu
  if (
    /^(?:what(?:'s| is) the time|current time|time kya hai|abhi time kya hai|kitna baja hai|samay kya hua hai)[?.\s]*$/i.test(
      stripped
    ) ||
    /^(?:समय\s+क्या\s+(?:हुआ\s+)?है|अभी\s+कितने\s+बजे\s+हैं|टाइम\s+क्या\s+है)[?।.\s]*$/i.test(
      stripped
    ) ||
    /^(?:وقت\s+کیا\s+(?:ہوا\s+)?ہے|ابھی\s+کتنے\s+بجے\s+ہیں)[؟?۔.\s]*$/i.test(stripped)
  ) {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return {
      type: 'time_check',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      localResponse: localizedReply(commandLang, {
        en: `The current local time is ${now}, sir.`,
        hi: `सर, अभी स्थानीय समय ${now} है।`,
        ur: `سر، اس وقت مقامی وقت ${now} ہے۔`,
        hinglish: `Sir, abhi local time ${now} ho raha hai.`,
      }),
    };
  }

  // Fast local date query in English, Hindi, Hinglish, Urdu
  if (
    /^(?:what(?:'s| is) (?:today'?s )?date|today'?s date|aaj ki tarikh kya hai|aaj date kya hai)[?.\s]*$/i.test(
      stripped
    ) ||
    /^(?:आज\s+की\s+तारीख\s+क्या\s+है|आज\s+क्या\s+तारीख\s+है)[?।.\s]*$/i.test(stripped) ||
    /^(?:آج\s+کی\s+تاریخ\s+کیا\s+ہے|آج\s+کیا\s+تاریخ\s+ہے)[؟?۔.\s]*$/i.test(stripped)
  ) {
    const today = new Date().toLocaleDateString([], {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    return {
      type: 'date_check',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      localResponse: localizedReply(commandLang, {
        en: `Today is ${today}, sir.`,
        hi: `सर, आज ${today} है।`,
        ur: `سر، آج ${today} ہے۔`,
        hinglish: `Sir, aaj ${today} hai.`,
      }),
    };
  }

  // Local Task Creation (works completely offline with zero API keys)
  const taskMatch = stripped.match(
    /^(?:create|add|new|make)\s+(?:a\s+)?task(?:\s+to|\s+for|\s*:)?\s+(.+)$/i
  );
  if (taskMatch && taskMatch[1]?.trim()) {
    const title = taskMatch[1].trim().replace(/[.!?]+$/, '');
    return {
      type: 'create_task',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      taskTitle: title,
      localResponse: localizedReply(commandLang, {
        en: `Task "${title}" has been added to your Task Manager, sir.`,
        hi: `जी सर, "${title}" कार्य आपके टास्क मैनेजर में जोड़ दिया गया है।`,
        ur: `جی سر، "${title}" ٹاسک آپ کے ٹاسک مینیجر میں شامل کر دیا گیا ہے۔`,
        hinglish: `Ji sir, "${title}" task aapke Task Manager mein add kar diya gaya hai.`,
      }),
    };
  }

  // Local Device & Battery Telemetry Check
  if (
    /^(?:check\s+)?(?:battery|battery\s+level|battery\s+status|device\s+info|device\s+status|system\s+status|battery\s+kitni\s+hai)[?.\s]*$/i.test(
      stripped
    ) ||
    /^(?:बैटरी\s+कितनी\s+है|सिस्टम\s+स्टेटस)[?।.\s]*$/i.test(stripped) ||
    /^(?:بیٹری\s+کتنی\s+ہے|سسٹم\s+سٹیٹس)[؟?۔.\s]*$/i.test(stripped)
  ) {
    return {
      type: 'device_status',
      remainingPrompt: '',
      detectedLanguage: commandLang,
    };
  }

  // Local Android Flashlight / Torch Control
  if (/^(?:turn\s+on|enable|start)\s+(?:the\s+)?(?:flashlight|torch)[.!?]*$/i.test(stripped)) {
    return {
      type: 'flashlight',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      flashlightOn: true,
    };
  }
  if (/^(?:turn\s+off|disable|stop)\s+(?:the\s+)?(?:flashlight|torch)[.!?]*$/i.test(stripped)) {
    return {
      type: 'flashlight',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      flashlightOn: false,
    };
  }

  // Local Integration Status Query (Gmail / Google Drive / GitHub / Marketplace)
  const intMatch = stripped.match(
    /^(?:check|show|what(?:'s| is))\s+(gmail|google\s+drive|drive|google|github|integrations?|marketplace)(?:\s+integration)?(?:\s+status)?[?.\s]*$/i
  );
  if (intMatch && intMatch[1]) {
    return {
      type: 'integration_status',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      integrationQuery: intMatch[1].toLowerCase(),
    };
  }

  // Local Multilingual Greetings
  if (
    /^(?:hello|hi|good\s+(?:morning|afternoon|evening)|how\s+are\s+you|kaise\s+ho|kya\s+haal\s+hai|namaste|salam|assalam\s*o?\s*alaikum)[?.\s!]*$/i.test(
      stripped
    ) ||
    /^(?:नमस्ते|नमस्कार|कैसे\s+हो|आप\s+कैसे\s+हैं)[?।.\s!]*$/i.test(stripped) ||
    /^(?:السلام\s+علیکم|سلام|کیسے\s+ہو|آپ\s+کیسے\s+ہیں)[؟?۔.\s!]*$/i.test(stripped)
  ) {
    return {
      type: 'greeting',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      localResponse: localizedReply(commandLang, {
        en: 'At your service, sir. All local J.A.R.V.I.S. subsystems are online and ready.',
        hi: 'जी सर, मैं आपकी सेवा में हूँ। J.A.R.V.I.S. के सभी लोकल सिस्टम तैयार हैं।',
        ur: 'جی سر، میں آپ کی خدمت میں حاضر ہوں۔ J.A.R.V.I.S. کے تمام لوکل سسٹمز تیار ہیں۔',
        hinglish: 'Ji sir, main ready hoon. J.A.R.V.I.S. ke saare local subsystems online hain.',
      }),
    };
  }

  return {
    type: 'none',
    remainingPrompt: stripped,
    detectedLanguage: commandLang,
  };
}
