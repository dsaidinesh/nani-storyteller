import type { Session } from "@/lib/types";

// Sessions are not stored on the server: they travel as sealed tokens.
export { sealSession, openSession, SESSION_TTL_MS } from "@/lib/story/sessionToken";

/** A new session: Nani asks the child's name, in English. */
export function createSession(): Session {
  return {
    id: crypto.randomUUID(),
    phase: "name",
    segmentIndex: 0,
    lang: "en",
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
  };
}
