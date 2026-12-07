// Shared contracts for the Nani app. Every module codes against these.

/** The language Nani speaks this turn; mirrors the child. "mix" = Hinglish. */
export type Lang = "en" | "hi" | "mix";

/** Text kept in both languages. "mix" turns use the Hindi text. */
export type Localized = { en: string; hi: string };

// ---- Stories (hand-written JSON in src/lib/stories/*.json, see TEMPLATE.json)
export type PauseKind = "predict" | "recall" | "feeling" | "open";

export type PauseChoice = { id: string; icon: string; label: Localized };

export type Pause = {
  kind: PauseKind;
  question: Localized;
  /** recall only: keywords (English, romanized Hindi, Devanagari) of a right answer. */
  expect?: string[];
  /** Optional tap answers for children without a mic. */
  choices?: PauseChoice[];
};

export type Segment = {
  id: string;
  text: Localized; // 2-4 short sentences
  pause?: Pause; // a pause ends a spoken chunk
};

export type Story = {
  id: string;
  title: Localized;
  icon: string;
  keywords: string[]; // for voice-picking the story
  targetWords: string[]; // exactly 5
  moral: Localized;
  /** Values setting: stories are listed by this rank, 1 = the strongest, clearest moral (unranked last). */
  moralRank?: number;
  segments: Segment[];
  /**
   * Extra end-of-story quiz questions (Learning setting). The quiz asks the story's recall
   * pauses first, then these, 2 questions in all.
   */
  quiz?: QuizQuestion[];
};

/** A recall question for the end-of-story quiz: `expect` as on a recall pause. */
export type QuizQuestion = { question: Localized; expect: string[] };

// ---- Session (never stored server-side: sealed into an encrypted token the client holds)
/**
 * quiz = end-of-story recall questions (Learning setting); offer = "Shall I tell you one more story?"
 * (time budget left). Both only happen with parent settings.
 */
export type Phase = "name" | "pickStory" | "story" | "quiz" | "offer" | "done" | "disclosure-ended";

export type Session = {
  id: string;
  phase: Phase;
  storyId?: string;
  /** The next segment to tell. While in "story", segments[segmentIndex - 1] holds the open pause. */
  segmentIndex: number;
  lang: Lang;
  /** Silent turns at the current pause (1 = re-asked, 2 = story moved on). */
  pauseSilences: number;
  /** Pauses the child answered with on-topic speech (or a picture tap). */
  answered: number;
  /** Pauses Nani has asked so far. */
  pausesAsked: number;
  /**
   * Conversation turns (Nani answered the child's own question or chat) at the open pause;
   * back to 0 when the story moves on. Optional so v2 tokens sealed before it still open.
   */
  talksAtPause?: number;
  /** Turns where the child asked Nani a question or shared something of their own (recap). Optional, as above. */
  childQuestions?: number;
  childName?: string;
  /** A few of the child's own answers during the story, for the recap. */
  answers: string[];
  history: { who: "nani" | "child"; text: string }[];
  childTranscripts: string[];
  spokenMs: number;
  flags: { kind: "disclosure"; words: string }[];
  createdAt: number;
  // ---- Optional (added with parent setup; older v2 tokens still open)
  /** Validated parent settings from POST /api/session; absent = today's behaviour. */
  settings?: ParentSettings;
  /** Story ids started this session, in order (the current one included). */
  told?: string[];
  /**
   * Estimated bedtime time so far, for the story-length budget: Nani's lines (characters /
   * speaking rate) plus a fixed gap per child turn (listening, thinking, speaking).
   */
  elapsedMs?: number;
  /** End-of-story quiz totals across all stories. */
  quiz?: { asked: number; correct: number };
  /** The open quiz question (phase "quiz"): an index into the current story's quiz questions. */
  quizIndex?: number;
  /**
   * Quiz questions of the current story that met silence before an answer. When every
   * question did, the child is drifting off: a silence at the offer says good night at once.
   */
  quizQuiet?: number;
};

// ---- LLM
/**
 * What the child's turn at a pause was:
 * answer = replied to Nani's pause question; question = asked their own question;
 * chat = shared something of their own / off-topic; continue = "go on", "no question", "next".
 */
export type Intent = "answer" | "question" | "chat" | "continue";

/** Gemini's narrator reply, already validated for this turn. */
export type NarrationBody =
  /** Nani converses: the story does not move. `talk` is null when Gemini's line failed validation. */
  | { mode: "talk"; intent: Intent; talk: string | null }
  /** Nani reacts and tells the next chunk. */
  | { mode: "tell"; intent: Intent; reaction: string; understood: boolean; telling: string };

export type Narration = NarrationBody & { source: "gemini" | "gemini-fallback" };

// ---- API contract (server -> client)
/** A tap answer the client shows (labels are English: the UI is English only). */
export type Choice = { id: string; icon: string; label: string };

/** Choice id that always moves the story on (for children who can't use the mic). */
export const CONTINUE_CHOICE_ID = "continue";

export type TurnResult = {
  sessionId: string; // for logging/compatibility; the token is what the server reads
  /** Encrypted session state; send it with the next /api/turn and /api/recap, replace it on every reply. */
  sessionToken: string;
  transcript: string;
  naniLine: string;
  ttsUrl: string | null; // null => client uses browser speechSynthesis
  phase: Phase;
  /** The language of naniLine; the client picks browser voice/recognition by it. */
  lang: Lang;
  /** The segment whose pause is open (story phase only). */
  segmentId?: string;
  /** Pause tap answers plus a "continue" option, in the story phase. */
  choices: Choice[];
  stories?: { id: string; icon: string; title: string }[];
  sources: { stt: string; llm: string };
};

export type Recap = {
  childName?: string;
  /** English; with several stories told, their titles joined ("A and B"). */
  storyTitle: string;
  /** Every story told this session, in order (English titles). */
  storyTitles?: string[];
  storyIcon?: string;
  /** Pauses answered with on-topic speech, out of the pauses asked. */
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
  llm: "live" | "key not set";
  tts: "live" | "key not set";
};

// ---- Parent setup (saved on the device only; sent with POST /api/session as { settings })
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
