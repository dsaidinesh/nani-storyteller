// Shared contracts for the Nani app. Every module codes against these.

/** A voice language for the parent's narrator sample. "mix" = Hinglish (spoken with the Hindi voice). */
export type Lang = "en" | "hi" | "mix";

/** Text kept in English and Hindi (safety lines). */
export type Localized = { en: string; hi: string };

// ---- What the page shows
/** A tap answer the page shows. */
export type Choice = { id: string; icon: string; label: string };

export type Recap = {
  childName?: string;
  /** English; with several stories told, their titles joined ("A and B"). */
  storyTitle: string;
  /** Every story told this session, in order (English titles). */
  storyTitles?: string[];
  storyIcon?: string;
  /** Questions the child answered (got it or with a hint), out of those Nani asked. */
  questionsAnswered: number;
  questionsAsked: number;
  /** Turns where the child asked Nani their own question or shared something of their own. */
  childQuestions: number;
  /** A few of the child's own words from the story. */
  childWords: string[];
  englishWords: string[];
  targetWords: string[];
  targetHits: string[];
  moral?: string; // English; the last story's moral
  /** End-of-story quiz (Learning setting): questions asked and answered right. */
  quiz?: { asked: number; correct: number };
  spokenSeconds: number;
  flags: { kind: "disclosure"; words: string }[];
  /** Live sessions: every question Nani asked and how the child did. */
  progress?: ProgressRecord[];
  /** Live sessions: one line per skill Nani asked about. */
  skills?: SkillSummary[];
};

/** How the child did on one skill this session. */
export type SkillSummary = { skill: Skill; asked: number; strong: boolean; needsHelp: boolean };

export type ServiceStatus = {
  stt: "live" | "key not set";
  tts: "live" | "key not set";
  livekit: "live" | "key not set";
  /** Hindi/Telugu (paused) and the parent's narrator sample. */
  sarvam: "live" | "key not set";
};

// ---- Parent setup (saved on the device only; sent with POST /api/livekit-token as { settings })
export type StoryLang = "en" | "hi" | "te";
export type Priority = "calm" | "values" | "learning";
export type AgeBand = "8-9" | "10-12";

export type ParentSettings = {
  mainLang: StoryLang;
  /** Other languages the child may answer in; Nani may mirror into these (and "mix" only if both en and hi are allowed). */
  alsoFine: StoryLang[];
  age: number; // exact age the parent gave (may be outside 8-12 after "Continue anyway")
  ageBand: AgeBand;
  priorities: Priority[]; // 1-2 items; defaults to ["calm"]
  lengthMin: 5 | 10 | 15;
  /** The child's name, typed by the parent at setup (optional): Nani greets them by it instead of asking. */
  childName?: string;
};

// ---- Live (LiveKit) sessions: progress records and safety flags, shared by the agent and the page.

/** What a question Nani asked was practising. */
export type Skill = "recall" | "prediction" | "feelings" | "reasoning" | "new-words";

/** One question Nani asked and how the child did: the unit of the parent's progress view. */
export type ProgressRecord = {
  storyId: string;
  /** "p1", "p2", ...: the story part Nani had just told. */
  partId: string;
  skill: Skill;
  level: "easy" | "medium" | "hard";
  /** What Nani asked, in the session language. */
  question: string;
  /** The child's words, or the tapped choice. */
  answer: string;
  result: "got-it" | "with-hint" | "not-yet";
  /** Milliseconds since the session started. */
  at: number;
  /** The story's quiz answer, when this was the quiz question. */
  expected?: string;
};

export type SafetyFlag = { kind: "disclosure"; words: string; at: number };

export type SkillTally = Record<Skill, { asked: number; gotIt: number; withHint: number; notYet: number }>;
