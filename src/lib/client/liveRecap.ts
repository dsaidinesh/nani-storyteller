/**
 * The live session's recap on the page: built up from the agent's record/flag messages while the story runs,
 * replaced by the agent's final recap at the end, and kept on the device so a reload still shows it (and any
 * safety flag) to the parent.
 */
import type { UiMsg } from "@/lib/live/protocol";
import type { Recap, Skill, SkillSummary } from "@/lib/types";

export const LIVE_RECAP_KEY = "nani.liveRecap";

const empty = (): Recap => ({
  storyTitle: "",
  questionsAnswered: 0,
  questionsAsked: 0,
  childQuestions: 0,
  childWords: [],
  englishWords: [],
  targetWords: [],
  targetHits: [],
  spokenSeconds: 0,
  flags: [],
  progress: [],
});

const sameFlag = (a: Recap["flags"][number], b: Recap["flags"][number]) => a.kind === b.kind && a.words === b.words;

/** The recap after message `m` (the same object's copy; `stored` is not changed). Null while there is nothing. */
export function applyUiMsg(stored: Recap | null, m: UiMsg): Recap | null {
  switch (m.type) {
    case "record": {
      const r = stored ?? empty();
      return {
        ...r,
        progress: [...(r.progress ?? []), m.record],
        questionsAsked: r.questionsAsked + 1,
        questionsAnswered: r.questionsAnswered + (m.record.result === "not-yet" ? 0 : 1),
      };
    }
    case "flag": {
      const r = stored ?? empty();
      return r.flags.some((f) => sameFlag(f, m.flag)) ? r : { ...r, flags: [...r.flags, m.flag] };
    }
    case "recap": {
      const seen = stored?.flags ?? [];
      const flags = [...m.recap.flags, ...seen.filter((f) => !m.recap.flags.some((g) => sameFlag(f, g)))];
      return { ...m.recap, flags };
    }
    default:
      return stored;
  }
}

export function saveLiveRecap(r: Recap): void {
  try {
    window.localStorage.setItem(LIVE_RECAP_KEY, JSON.stringify(r));
  } catch {
    // Storage full or blocked: the recap still shows this time.
  }
}

export function loadLiveRecap(): Recap | null {
  try {
    const o = JSON.parse(window.localStorage.getItem(LIVE_RECAP_KEY) ?? "null") as Recap | null;
    if (!o || typeof o !== "object" || !Array.isArray(o.flags) || typeof o.storyTitle !== "string") return null;
    return o;
  } catch {
    return null;
  }
}

export function clearLiveRecap(): void {
  try {
    window.localStorage.removeItem(LIVE_RECAP_KEY);
  } catch {
    // nothing to clear
  }
}

const SKILL_LABEL: Record<Skill, string> = {
  recall: "Remembering the story",
  prediction: "Guessing what happens next",
  feelings: "Understanding feelings",
  reasoning: "Explaining why",
  "new-words": "New words",
};

/** A skill in a parent's words. */
export const skillLabel = (s: Skill): string => SKILL_LABEL[s];

/** "3 questions · Strong" / "· Needs a little help" / "· Growing". */
export function skillStatus(s: SkillSummary): string {
  const how = s.strong ? "Strong" : s.needsHelp ? "Needs a little help" : "Growing";
  return `${s.asked} ${s.asked === 1 ? "question" : "questions"} · ${how}`;
}

/** "45 sec", "~2 min" — rounded the way a parent would say it. */
export function formatSpokenTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} sec`;
  return `~${Math.round(s / 60)} min`;
}

/** "3 of 4 right": the recap's line for the end-of-story quiz (Learning setting). */
export function quizLine(quiz: { asked: number; correct: number }): string {
  return `${quiz.correct} of ${quiz.asked} right`;
}
