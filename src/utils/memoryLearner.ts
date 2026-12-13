import { MemoryEntry } from '../types/jarvis';

export interface LearnedMemoryCandidate {
  title: string;
  content: string;
  project: string;
  category: MemoryEntry['category'];
  dedupeKey: string;
}

export interface DailyHabitStats {
  totalInteractions: number;
  morningCount: number;
  afternoonCount: number;
  eveningCount: number;
  nightCount: number;
  topTopics: Record<string, number>;
  recentRoutines: string[];
  lastUpdated: string;
}

const HABIT_STATS_KEY = 'jarvis_daily_habit_stats_v1';

/**
 * Deterministic, zero-API-key learner that extracts important personal facts,
 * preferences, daily routines, explicit reminders, and Kashmiri vocabulary
 * from user interactions and merges them cleanly into J.A.R.V.I.S. Memory.
 */
export function extractAutoMemories(rawInput: string): LearnedMemoryCandidate[] {
  const text = rawInput.trim();
  if (text.length < 4 || text.length > 1000) return [];

  const found: LearnedMemoryCandidate[] = [];

  // 1. Kashmiri vocabulary teaching:
  //    e.g. "Learn Kashmiri: 'Poz' means true" / "In Kashmiri, waria means very good"
  const ksTeach1 = text.match(
    /(?:learn\s+kashmiri|teach\s+kashmiri|kashmiri\s+word|in\s+kashmiri|in\s+koshur)\s*[:,-]?\s*["']?([^"':=-]{1,40}?)["']?\s+(?:means|is|=|ka\s+matlab\s+hai)\s+["']?(.{1,120})["']?$/i
  );
  if (ksTeach1 && ksTeach1[1] && ksTeach1[2]) {
    const term = ksTeach1[1].trim();
    const meaning = ksTeach1[2].trim().replace(/[.!?]+$/, '');
      found.push({
        title: `Kashmiri: ${term}`,
        content: `"${term}" in Kashmiri (Koshur) means "${meaning}".`,
        project: 'Kashmiri Vocabulary',
        category: 'lesson',
        dedupeKey: `ks:${term.toLowerCase()}`,
      });
    }

  // 2. Explicit memory save requests (English, Hindi, Hinglish, Urdu, Kashmiri)
  const explicitMem = text.match(
    /^(?:hey\s+jarvis[,\s]*)?(?:remember\s+that|remember|save\s+to\s+memory|note\s+that|don'?t\s+forget\s+that|don'?t\s+forget|yaad\s+rakhna|yaad\s+thav|memory\s+mein\s+save\s+karo)\s*[:,-]?\s+(.{4,240})$/i
  );
  if (explicitMem && explicitMem[1]) {
    const note = explicitMem[1].trim().replace(/[.!?]+$/, '');
    if (note.length >= 4) {
      found.push({
        title: `Saved Note: ${note.slice(0, 42)}${note.length > 42 ? '…' : ''}`,
        content: note,
        project: 'Personal',
        category: 'lesson',
        dedupeKey: `note:${note.toLowerCase().slice(0, 60)}`,
      });
    }
  }

  // 3. Identity: name, location, role/occupation
  const nameMatch = text.match(
    /\b(?:my\s+name\s+is|call\s+me|mera\s+naam|myon\s+naav\s+chhu)\s+([A-Za-z\u0600-\u06FF\u0900-\u097F][A-Za-z\u0600-\u06FF\u0900-\u097F\s.'-]{1,36}?)(?=\s+(?:and|hai|chhu|from|who|i)\b|[.,!?]|$)/i
  );
  if (nameMatch && nameMatch[1]) {
    const name = nameMatch[1].trim();
    if (name.length >= 2 && !/^(sir|jarvis|what|who|how)$/i.test(name)) {
      found.push({
        title: 'User Name',
        content: `The user's preferred name is ${name}.`,
        project: 'Personal',
        category: 'lesson',
        dedupeKey: 'identity:name',
      });
    }
  }

  const locationMatch = text.match(
    /\b(?:i\s+live\s+in|i\s+am\s+from|i'm\s+from|main\s+.{0,12}\s+se\s+hoon|bi\s+chhus\s+from)\s+([A-Za-z\u0600-\u06FF\u0900-\u097F][A-Za-z\u0600-\u06FF\u0900-\u097F\s,-]{1,48}?)(?=\s+and\b|[.!?]|$)/i
  );
  if (locationMatch && locationMatch[1]) {
    const place = locationMatch[1].trim();
    found.push({
      title: 'Home Location',
      content: `User is from / lives in ${place}.`,
      project: 'Personal',
      category: 'lesson',
      dedupeKey: 'identity:location',
    });
  }

  // 4. Preferences & language preference
  const prefMatch = text.match(
    /\b(?:i\s+prefer|i\s+always\s+like|my\s+favorite\s+[a-z\s]{1,24}\s+is|i\s+love)\s+([^.!?]{3,140})/i
  );
  if (prefMatch && prefMatch[0]) {
    const fullPref = prefMatch[0].trim();
    found.push({
      title: `Preference: ${fullPref.slice(0, 40)}${fullPref.length > 40 ? '…' : ''}`,
      content: fullPref,
      project: 'Personal',
      category: 'preference',
      dedupeKey: `pref:${fullPref.toLowerCase().slice(0, 50)}`,
    });
  }

  if (/\b(?:speak|talk|reply)\s+(?:to\s+me\s+)?(?:in\s+)?(?:proper\s+)?(?:kashmiri|koshur)\b/i.test(text)) {
    found.push({
      title: 'Preferred Language: Kashmiri (Koshur)',
      content: 'User requested J.A.R.V.I.S. to learn and speak proper Kashmiri (Koshur) upon request.',
      project: 'Kashmiri Vocabulary',
      category: 'preference',
      dedupeKey: 'pref:language:kashmiri',
    });
  }

  // 5. Daily schedules & routines learned from conversation
  const routineMatch = text.match(
    /\b(?:every\s+(?:morning|day|evening|night|weekday|weekend)|daily\s+at|i\s+usually\s+(?:wake\s+up|sleep|work|study|exercise|pray|eat)|my\s+daily\s+routine\s+is)\b[^.!?]{4,160}/i
  );
  if (routineMatch && routineMatch[0]) {
    const habit = routineMatch[0].trim();
    found.push({
      title: `Daily Routine: ${habit.slice(0, 38)}${habit.length > 38 ? '…' : ''}`,
      content: habit,
      project: 'Daily Routines',
      category: 'project',
      dedupeKey: `routine:${habit.toLowerCase().slice(0, 55)}`,
    });
  }

  return found;
}

/**
 * Merges newly extracted memory candidates into existing memories without duplicates.
 * Updates existing entries that share the same logical title/topic.
 */
export function mergeLearnedMemories(
  existing: MemoryEntry[],
  candidates: LearnedMemoryCandidate[]
): { next: MemoryEntry[]; added: LearnedMemoryCandidate[] } {
  if (candidates.length === 0) {
    return { next: existing, added: [] };
  }

  const now = new Date().toISOString();
  let updated = [...existing];
  const added: LearnedMemoryCandidate[] = [];

  for (const cand of candidates) {
    const normTitle = cand.title.toLowerCase().trim();
    const normContent = cand.content.toLowerCase().trim();

    const exactIdx = updated.findIndex(
      (m) =>
        m.title.toLowerCase().trim() === normTitle ||
        m.content.toLowerCase().trim() === normContent
    );

    if (exactIdx >= 0) {
      if (updated[exactIdx].content.trim() !== cand.content.trim()) {
        updated[exactIdx] = {
          ...updated[exactIdx],
          content: cand.content,
          updatedAt: now,
        };
        added.push(cand);
      }
      continue;
    }

    const entry: MemoryEntry = {
      id: `mem-auto-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cand.title,
      content: cand.content,
      project: cand.project,
      category: cand.category,
      createdAt: now,
      updatedAt: now,
    };
    updated = [entry, ...updated];
    added.push(cand);
  }

  return { next: updated.slice(0, 120), added };
}

function loadHabitStats(): DailyHabitStats {
  const fallback: DailyHabitStats = {
    totalInteractions: 0,
    morningCount: 0,
    afternoonCount: 0,
    eveningCount: 0,
    nightCount: 0,
    topTopics: {},
    recentRoutines: [],
    lastUpdated: new Date().toISOString(),
  };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(HABIT_STATS_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<DailyHabitStats>) };
  } catch {
    return fallback;
  }
}

function saveHabitStats(stats: DailyHabitStats): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(HABIT_STATS_KEY, JSON.stringify(stats));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Tracks daily interaction cadence and executed routines to build an evolving
 * "Daily Interaction & Routine Habits" memory profile automatically.
 */
export function recordDailyInteractionLearning(
  existingMemories: MemoryEntry[],
  event: { topic?: string; routineName?: string; hour?: number }
): { nextMemories: MemoryEntry[]; summaryUpdated: boolean } {
  const stats = loadHabitStats();
  const hour = event.hour ?? new Date().getHours();
  stats.totalInteractions += 1;

  if (hour >= 5 && hour < 12) stats.morningCount += 1;
  else if (hour >= 12 && hour < 17) stats.afternoonCount += 1;
  else if (hour >= 17 && hour < 22) stats.eveningCount += 1;
  else stats.nightCount += 1;

  if (event.topic) {
    const key = event.topic.trim().slice(0, 30);
    if (key) stats.topTopics[key] = (stats.topTopics[key] ?? 0) + 1;
  }

  if (event.routineName) {
    stats.recentRoutines = [
      event.routineName,
      ...stats.recentRoutines.filter((r) => r !== event.routineName),
    ].slice(0, 5);
  }

  stats.lastUpdated = new Date().toISOString();
  saveHabitStats(stats);

  // Sync the learned habits summary into Memory on routine runs or every 3 interactions
  const shouldSync = Boolean(event.routineName) || stats.totalInteractions === 1 || stats.totalInteractions % 3 === 0;
  if (!shouldSync) {
    return { nextMemories: existingMemories, summaryUpdated: false };
  }

  const slots: Array<[string, number]> = [
    ['morning (5am–12pm)', stats.morningCount],
    ['afternoon (12pm–5pm)', stats.afternoonCount],
    ['evening (5pm–10pm)', stats.eveningCount],
    ['late night', stats.nightCount],
  ];
  slots.sort((a, b) => b[1] - a[1]);
  const peakWindow = slots[0][1] > 0 ? slots[0][0] : 'varied hours';

  const topTopicsStr = Object.entries(stats.topTopics)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k]) => k)
    .join(', ');

  const routinesStr =
    stats.recentRoutines.length > 0
      ? ` Frequent routines: ${stats.recentRoutines.join(', ')}.`
      : '';

  const summary = `Observed ${stats.totalInteractions} daily interaction(s); most active during ${peakWindow}.${
    topTopicsStr ? ` Key focus areas: ${topTopicsStr}.` : ''
  }${routinesStr}`;

  const merged = mergeLearnedMemories(existingMemories, [
    {
      title: 'Daily Interaction & Routine Habits',
      content: summary,
      project: 'Daily Routines',
      category: 'project',
      dedupeKey: 'habits:daily-summary',
    },
  ]);

  return {
    nextMemories: merged.next,
    summaryUpdated: merged.added.length > 0,
  };
}
