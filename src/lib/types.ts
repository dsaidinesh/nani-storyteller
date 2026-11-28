// Shared contracts for the Nani app. Every module codes against these.

// ---- Themes (hand-written JSON in src/lib/themes/*.json)
export type Choice = {
  id: string;
  label: string; // what Nani says/fills into slots, e.g. "बंदर"
  icon: string; // emoji
  keywords: string[]; // Devanagari + Latin variants for voice matching
};

export type Step = {
  id: string;
  goal: string; // instruction for the LLM
  maxTurns: number;
  choices: Choice[]; // 2-3
  scripted: string[]; // fallback Nani lines; may contain {childName} {heroName} {choice}
  reask: string; // gentle re-ask offering two choices
};

export type Theme = {
  id: string;
  title: { hi: string; en: string };
  icon: string;
  keywords: string[];
  targetWords: string[]; // exactly 5
  moral: string;
  steps: Step[];
};

// ---- Session (never stored server-side: sealed into an encrypted token the client holds)
export type Phase = "name" | "pickTheme" | "story" | "done" | "disclosure-ended";

export type Session = {
  id: string;
  phase: Phase;
  themeId?: string;
  stepIndex: number;
  turnInStep: number;
  misses: number;
  childName?: string;
  slots: Record<string, string>;
  history: { who: "nani" | "child"; text: string }[];
  childTranscripts: string[];
  spokenMs: number;
  flags: { kind: "disclosure"; words: string }[];
  createdAt: number;
  offTopicStreak?: number; // consecutive Gemini offTopic replies
};

// ---- LLM
export type NaniReply = {
  naniLine: string;
  stepDone: boolean;
  offTopic: boolean;
  choice?: string;
  source: "gemini" | "gemini-fallback" | "scripted";
};

// ---- API contract (server -> client)
export type TurnResult = {
  sessionId: string; // for logging/compatibility; the token is what the server reads
  /** Encrypted session state; send it with the next /api/turn and /api/recap, replace it on every reply. */
  sessionToken: string;
  transcript: string;
  naniLine: string;
  ttsUrl: string | null; // null => client uses browser speechSynthesis
  phase: Phase;
  stepId?: string;
  choices: Choice[];
  themes?: { id: string; icon: string; title: string }[];
  sources: { stt: string; llm: string };
};

export type Recap = {
  childName?: string;
  storyTitle: string;
  englishWords: string[];
  targetHits: string[];
  spokenSeconds: number;
  flags: { kind: "disclosure"; words: string }[];
};

export type ServiceStatus = {
  stt: "live" | "key not set";
  llm: "live" | "key not set";
  tts: "live" | "key not set";
};
