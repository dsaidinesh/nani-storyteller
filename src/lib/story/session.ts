import type { Session, Theme } from "@/lib/types";

// Sessions are not stored on the server: they travel as sealed tokens.
export { sealSession, openSession, SESSION_TTL_MS } from "@/lib/story/sessionToken";

export function createSession(): Session {
  const s: Session = {
    id: crypto.randomUUID(),
    phase: "name",
    stepIndex: 0,
    turnInStep: 0,
    misses: 0,
    slots: {},
    history: [],
    childTranscripts: [],
    spokenMs: 0,
    flags: [],
    createdAt: Date.now(),
  };
  return s;
}

function nextStep(s: Session, theme: Theme): Session {
  const stepIndex = s.stepIndex + 1;
  const base = { ...s, stepIndex, turnInStep: 0, misses: 0 };
  return stepIndex >= theme.steps.length ? { ...base, phase: "done" } : base;
}

/** Pure step machine; only applies in the "story" phase. */
export function advance(
  s: Session,
  theme: Theme,
  r: { stepDone: boolean; heard: boolean },
): Session {
  if (s.phase !== "story") return s;
  const step = theme.steps[s.stepIndex];
  if (!step) return { ...s, phase: "done" };

  if (!r.heard) {
    const misses = s.misses + 1;
    if (misses >= 2) {
      return nextStep({ ...s, slots: { ...s.slots, [step.id]: step.choices[0].label } }, theme);
    }
    return { ...s, misses };
  }
  if (r.stepDone) return nextStep(s, theme);
  const turnInStep = s.turnInStep + 1;
  if (turnInStep >= step.maxTurns) return nextStep(s, theme);
  return { ...s, turnInStep };
}
