import type { ParentSettings, Session } from "@/lib/types";

// Sessions are not stored on the server: they travel as sealed tokens.
export { sealSession, openSession, SESSION_TTL_MS } from "@/lib/story/sessionToken";

/**
 * A new session: Nani asks the child's name, in English, or in the parent's main
 * language when settings were given (they are sealed into the session with it).
 */
export function createSession(settings?: ParentSettings | null): Session {
  return {
    id: crypto.randomUUID(),
    phase: "name",
    segmentIndex: 0,
    // The old turn pipeline speaks en/hi only; Telugu is served by the LiveKit agent.
    lang: settings?.mainLang === "hi" ? "hi" : "en",
    pauseSilences: 0,
    answered: 0,
    pausesAsked: 0,
    talksAtPause: 0,
    childQuestions: 0,
    answers: [],
    history: [],
    childTranscripts: [],
    spokenMs: 0,
    flags: [],
    createdAt: Date.now(),
    ...(settings ? { settings, told: [], elapsedMs: 0 } : {}),
  };
}
