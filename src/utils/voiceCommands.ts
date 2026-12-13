import { ModuleId } from '../types/jarvis';
import {
  DetectedLanguage,
  LANGUAGE_PROFILES,
  detectExplicitLanguageRequest,
  detectLanguage,
} from './languageDetect';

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
  | 'switch_language'
  | 'learn_kashmiri'
  | 'view_surroundings'
  | 'unclear'
  | 'none';

export interface ParsedVoiceCommand {
  type: LocalVoiceCommandType;
  remainingPrompt: string;
  detectedLanguage: DetectedLanguage;
  targetModule?: ModuleId;
  targetLanguage?: DetectedLanguage;
  kashmiriTerm?: string;
  kashmiriMeaning?: string;
  surroundingsPrompt?: string;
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
  replies: { en: string; hi: string; ur: string; hinglish: string; ks?: string }
): string {
  if (lang.code === 'ks') return replies.ks ?? replies.en;
  if (lang.code === 'hi') return replies.hi;
  if (lang.code === 'ur') return replies.ur;
  if (lang.code === 'hinglish') return replies.hinglish;
  return replies.en;
}

export function parseVoiceCommand(
  rawInput: string,
  preferredLanguage?: DetectedLanguage | null
): ParsedVoiceCommand {
  const trimmed = rawInput.trim();
  const rawDetected = detectLanguage(trimmed);
  const detectedLanguage =
    preferredLanguage?.code === 'ks' && rawDetected.code === 'en' && !detectExplicitLanguageRequest(trimmed)
      ? preferredLanguage
      : rawDetected;

  if (!trimmed) {
    return { type: 'none', remainingPrompt: '', detectedLanguage };
  }

  if (rawDetected.code === 'unclear') {
    return {
      type: 'unclear',
      remainingPrompt: '',
      detectedLanguage: rawDetected,
      localResponse:
        'I did not clearly catch your preferred language, sir. Would you like to continue in English, Kashmiri (Koshur), Hindi, Hinglish, or Urdu?',
    };
  }

  const lower = trimmed.toLowerCase();

  // Sleep Jarvis (English, Kashmiri, Hindi, Hinglish, Urdu)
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
        ks: 'Theek chhu janaab, bi chhus sleep mode manz gatsan. Yeli zaroorat aasi, "Hey Jarvis" waniv.',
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
        ks: 'Janaab, microphone boozun band kor.',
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
        ks: 'Janaab, bi chhus dobara boozan. Waniv kya karun chhu.',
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
        ks: 'Janaab, aawaaz band karnas aayi.',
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
        ks: 'Janaab, ye kaam chhus cancel karan.',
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
        ks: 'Awa janaab, waniv.',
        hi: 'जी सर, बताइए।',
        ur: 'جی سر، فرمائیے۔',
        hinglish: 'Ji sir, boliye.',
      }),
    };
  }

  // Re-detect language on the actual command after removing wake phrase
  const strippedDetected = stripped.length > 0 ? detectLanguage(stripped) : rawDetected;
  const explicitLang = detectExplicitLanguageRequest(stripped);
  const commandLang =
    explicitLang ??
    (preferredLanguage?.code === 'ks' && strippedDetected.code === 'en'
      ? preferredLanguage
      : strippedDetected);

  // Explicit Kashmiri vocabulary teaching (works completely offline & saves to memory)
  const ksTeach = stripped.match(
    /^(?:learn\s+kashmiri|teach\s+kashmiri|kashmiri\s+word|in\s+kashmiri|in\s+koshur)\s*[:,-]?\s*["']?([^"':=-]{1,40}?)["']?\s+(?:means|is|=|ka\s+matlab\s+hai)\s+["']?(.{1,120})["']?$/i
  );
  if (ksTeach && ksTeach[1] && ksTeach[2]) {
    const term = ksTeach[1].trim();
    const meaning = ksTeach[2].trim().replace(/[.!?]+$/, '');
    return {
      type: 'learn_kashmiri',
      remainingPrompt: '',
      detectedLanguage: LANGUAGE_PROFILES.ks,
      kashmiriTerm: term,
      kashmiriMeaning: meaning,
      localResponse: `Shukriya janaab! Bi chhus yaad thawan — Koshur manz "${term}" matlab chhu "${meaning}". Ye lafz myon Kashmiri memory manz save gov.`,
    };
  }

  // Explicit pure language switch command (e.g. "Speak in Kashmiri", "Talk to me in Kashmiri", "Speak in English")
  if (
    explicitLang &&
    stripped.split(/\s+/).length <= 8 &&
    !/\b(?:camera|surroundings|look|see|task|time|date|weather|email|file)\b/i.test(stripped)
  ) {
    return {
      type: 'switch_language',
      remainingPrompt: '',
      detectedLanguage: explicitLang,
      targetLanguage: explicitLang,
      localResponse: localizedReply(explicitLang, {
        en: 'Understood, sir. Switching back to English.',
        ks: 'Aadaab janaab! Bilkul, woni karav asi Koshur manz kath. Tohi chhiv warai? Waniv bi kya madad karav?',
        hi: 'जी सर, अब मैं हिंदी में बात करूँगा। बताइए मैं आपकी क्या मदद कर सकता हूँ?',
        ur: 'جی سر، اب میں اردو میں بات کروں گا۔ فرمائیے میں آپ کی کیا مدد کر سکتا ہوں؟',
        hinglish: 'Bilkul sir, ab hum Hinglish mein baat karenge. Bataiye kya kaam hai?',
      }),
    };
  }

  // Mobile Camera / View Surroundings voice & text trigger (English, Hindi, Hinglish, Urdu, Kashmiri)
  if (
    /\b(?:look\s+around|view\s+(?:my\s+)?surroundings|check\s+(?:my\s+)?surroundings|scan\s+(?:my\s+)?surroundings|describe\s+(?:my\s+)?surroundings|what\s+do\s+you\s+see|what(?:'s| is)\s+(?:around\s+me|in\s+front\s+of\s+me)|open\s+(?:the\s+|my\s+)?(?:mobile\s+)?camera|use\s+(?:the\s+|my\s+)?(?:mobile\s+)?camera|show\s+(?:me\s+)?(?:the\s+)?camera|start\s+(?:the\s+)?camera|see\s+around\s+me|camera\s+kholo|mere\s+aas\s*paas\s+kya\s+hai|surroundings\s+dikhao|wuchh\s+kya\s+chhu|wuchhiv\s+kya\s+chhu|camera\s+chalaav)\b/i.test(
      stripped
    ) ||
    /(?:कैमरा\s+खोलो|मेरे\s+आस\s*पास\s+क्या\s+है|आसपास\s+देखो|کیمرہ\s+کھولو|میرے\s+آس\s+پاس\s+کیا\s+ہے|وُچھ\s+کیٛاہ\s+چُھ)/.test(
      stripped
    )
  ) {
    return {
      type: 'view_surroundings',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      targetModule: 'files',
      surroundingsPrompt:
        commandLang.code === 'ks'
          ? 'Describe my surroundings clearly in proper Kashmiri (Koshur), noting key objects, lighting, people, text, and any safety details.'
          : commandLang.code === 'hi'
          ? 'मेरे आसपास का दृश्य स्पष्ट हिंदी में बताइए — मुख्य वस्तुएं, रोशनी, लिखावट और माहौल।'
          : commandLang.code === 'ur'
          ? 'میرے آس پاس کا منظر واضح اردو میں بیان کریں — اہم چیزیں، روشنی اور ماحول۔'
          : 'Describe the surroundings in this camera frame clearly and concisely, noting key objects, text, lighting, and context.',
      localResponse: localizedReply(commandLang, {
        en: 'Opening your mobile camera to view your surroundings now, sir.',
        ks: 'Awa janaab, bi chhus camera kholan taaki tohandi aas-paas wuchhav.',
        hi: 'जी सर, आपके आसपास का दृश्य देखने के लिए कैमरा खोल रहा हूँ।',
        ur: 'جی سر، آپ کے آس پاس کا منظر دیکھنے کے لیے کیمرہ کھول رہا ہوں۔',
        hinglish: 'Ji sir, aapke aas-paas dekhne ke liye camera open kar raha hoon.',
      }),
    };
  }

  // Fast local navigation commands
  const navMap: Array<{ regex: RegExp; module: ModuleId; label: string }> = [
    { regex: /^open\s+(?:voice\s+studio|voice\s+settings)$/i, module: 'voice', label: 'Voice Studio' },
    { regex: /^open\s+(?:app\s+marketplace|marketplace|plugins|apps)$/i, module: 'marketplace', label: 'App Marketplace' },
    { regex: /^open\s+(?:file\s+manager|files|vision)$/i, module: 'files', label: 'Files & Vision' },
    { regex: /^open\s+(?:coding\s+workspace|dev\s+studio|developer\s+workspace|tasks)$/i, module: 'studio', label: 'Dev Studio & Tasks' },
    { regex: /^open\s+(?:routines|automations|memory)$/i, module: 'routines', label: 'Routines & Memory' },
    { regex: /^open\s+(?:security|security\s+center|permissions|settings)$/i, module: 'security', label: 'Settings & Security' },
    { regex: /^open\s+(?:dashboard|command\s+hub|home)$/i, module: 'command', label: 'Command Hub' },
  ];

  for (const item of navMap) {
    if (item.regex.test(stripped)) {
      return {
        type: 'navigate',
        remainingPrompt: '',
        detectedLanguage: commandLang,
        targetModule: item.module,
        localResponse: localizedReply(commandLang, {
          en: `Opening ${item.label}, sir.`,
          ks: `Janaab, ${item.label} chhus kholan.`,
          hi: `जी सर, ${item.label} खोल रहा हूँ।`,
          ur: `جی سر، ${item.label} کھول رہا ہوں۔`,
          hinglish: `Ji sir, ${item.label} open kar raha hoon.`,
        }),
      };
    }
  }

  // Fast local time query in English, Kashmiri, Hindi, Hinglish, Urdu
  if (
    /^(?:what(?:'s| is) the time|what time is it|current time|time kya hai|abhi time kya hai|kitna baja hai|samay kya hua hai|waqt kya chhu|waqt kyaah chhu|koot waqt gov)[?.\s]*$/i.test(
      stripped
    ) ||
    /^(?:समय\s+क्या\s+(?:हुआ\s+)?है|अभी\s+कितने\s+बजे\s+हैं|टाइम\s+क्या\s+है)[?।.\s]*$/i.test(
      stripped
    ) ||
    /^(?:وقت\s+کیا\s+(?:ہوا\s+)?ہے|ابھی\s+کتنے\s+بجے\s+ہیں|وقت\s+کیٛاہ\s+چُھ)[؟?۔.\s]*$/i.test(stripped)
  ) {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return {
      type: 'time_check',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      localResponse: localizedReply(commandLang, {
        en: `The current local time is ${now}, sir.`,
        ks: `Janaab, woni chhu local waqt ${now}.`,
        hi: `सर, अभी स्थानीय समय ${now} है।`,
        ur: `سر، اس وقت مقامی وقت ${now} ہے۔`,
        hinglish: `Sir, abhi local time ${now} ho raha hai.`,
      }),
    };
  }

  // Fast local date query in English, Kashmiri, Hindi, Hinglish, Urdu
  if (
    /^(?:what(?:'s| is) (?:today'?s )?date|today'?s date|aaj ki tarikh kya hai|aaj date kya hai|az kya tarikh chha|az kyaah tarikh chha)[?.\s]*$/i.test(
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
        ks: `Janaab, az chha ${today}.`,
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
        ks: `Awa janaab, "${title}" kaam tohandi Task Manager manz add gov.`,
        hi: `जी सर, "${title}" कार्य आपके टास्क मैनेजर में जोड़ दिया गया है।`,
        ur: `جی سر، "${title}" ٹاسک آپ کے ٹاسک مینیجر میں شامل کر دیا گیا ہے۔`,
        hinglish: `Ji sir, "${title}" task aapke Task Manager mein add kar diya gaya hai.`,
      }),
    };
  }

  // Local Device & Battery Telemetry Check
  if (
    /^(?:check\s+)?(?:battery|battery\s+level|battery\s+status|device\s+info|device\s+status|system\s+status|battery\s+kitni\s+hai|battery\s+koot\s+chha)[?.\s]*$/i.test(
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

  // Local Multilingual Greetings (including Kashmiri Koshur greetings)
  if (
    /^(?:hello|hi|good\s+(?:morning|afternoon|evening)|how\s+are\s+you|kaise\s+ho|kya\s+haal\s+hai|namaste|salam|assalam\s*o?\s*alaikum|aadaab|adab|tohi\s+chhiv\s+warai|tohi\s+chhiv\s+theek|kya\s+chhu\s+haal|kyaah\s+chhu\s+haal|warai\s+chhiv)[?.\s!]*$/i.test(
      stripped
    ) ||
    /^(?:नमस्ते|नमस्कार|कैसे\s+हो|आप\s+कैसे\s+हैं)[?।.\s!]*$/i.test(stripped) ||
    /^(?:السلام\s+علیکم|سلام|کیسے\s+ہو|آپ\s+کیسے\s+ہیں|آداب|تُہؠ\s+چھِو\s+وارَے|کیٛاہ\s+چُھ\s+حال)[؟?۔.\s!]*$/i.test(
      stripped
    )
  ) {
    return {
      type: 'greeting',
      remainingPrompt: '',
      detectedLanguage: commandLang,
      localResponse: localizedReply(commandLang, {
        en: 'At your service, sir. All local J.A.R.V.I.S. subsystems are online and ready.',
        ks: 'Aadaab janaab! Bi chhus warai, tohi chhiv theek? J.A.R.V.I.S. chhu tohandi khidmat manz hazir.',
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
