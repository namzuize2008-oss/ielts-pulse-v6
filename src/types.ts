export type WordStatus = 'learning' | 'review' | 'mastered';
export type ThemeId = 'mint' | 'sage' | 'butter' | 'blush';

export interface VocabWord {
  id: string;
  word: string;
  ipa: string;
  pos: string;
  band: number;
  stage: number;
  topic: string;
  source: string;
  /** Daily schedule date ("YYYY-MM-DD") assigned by user or AI roadmap. */
  scheduledDate: string;
  /** Optional relative day number inside an imported pack (1, 2, 3...). */
  dayIndex: number;
  /** Non-displacing sticky repeat date ("YYYY-MM-DD") set by nightly Tinder swipe-left. */
  pinnedDate: string;
  meaning: string;
  writingExample: string;
  writingExampleVi: string;
  speakingExample: string;
  speakingExampleVi: string;
  status: WordStatus;
  importedAt: number;
  missed: boolean;
  seenToday: boolean;
}

export interface RoadmapItem {
  id: string;
  dayIndex?: number;
  scheduledDate?: string;
  week: string;
  label: string;
  topic: string;
  targetWords: string[];
  note?: string;
}

export interface McqQuestion {
  word: string;
  ipa?: string;
  band?: number;
  topic?: string;
  prompt: string;
  options: string[];
  correct: number;
  explanation?: string;
}

export interface ClozeQuestion {
  word: string;
  pos?: string;
  band?: number;
  meaning: string;
  sentence: string;
  hint?: string;
  explanation?: string;
}

export interface PassageQuiz {
  title: string;
  text: string;
  targetWords: string[];
  questions: {
    prompt: string;
    options: string[];
    correct: number;
    explanation?: string;
  }[];
}

export interface RoadmapQuizPack {
  packName: string;
  source?: string;
  startDate?: string;
  schemaVersion?: number;
  roadmap: RoadmapItem[];
  words?: Partial<VocabWord>[];
  quizzes: {
    mcq: McqQuestion[];
    cloze: ClozeQuestion[];
    passage: PassageQuiz;
  };
}

export interface AppSettings {
  startHour: number;
  endHour: number;
  quizStartHour: number;
  autoNotify: boolean;
  autoIncludeSpeaking: boolean;
  themeId: ThemeId;
  darkMode: boolean;
  streak: number;
  longestStreak: number;
  lastStudyDate: string;
  streakHistory: string[];
  monthlyTarget: number;
  monthlyDone: number;
  syncUrl: string;
  syncKey: string;
  lastPackName: string;
}

export interface WordFilter {
  search?: string;
  topic?: string;
  source?: string;
  stage?: number;
  band?: string;
  scheduledDate?: string;
  onlyMissed?: boolean;
  onlyPinned?: boolean;
  limit?: number;
  offset?: number;
}
