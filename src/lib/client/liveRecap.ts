/**
 * The live session's recap on the page: built up from the agent's record/flag messages while the story runs,
 * replaced by the agent's final recap at the end, and kept on the device so a reload still shows it (and any
 * safety flag) to the parent.
 *
 * Disclosure flags outlive the recap: they are also kept under their own key, a new session (which the child can
 * start) carries them into its recap, and only the parent's "I've read this" on parent home clears them.
 */
import type { UiMsg } from "@/lib/live/protocol";
import type { Recap, Skill, SkillSummary } from "@/lib/types";

type Flag = Recap["flags"][number];

export const LIVE_RECAP_KEY = "nani.liveRecap";
/** Disclosure flags no parent has acknowledged yet. */
export const PENDING_FLAGS_KEY = "nani.pendingFlags";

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

const sameFlag = (a: Flag, b: Flag) => a.kind === b.kind && a.words === b.words;
const mergeFlags = (a: Flag[], b: Flag[]) => [...a, ...b.filter((f) => !a.some((g) => sameFlag(f, g)))];

/** Something a parent should see (a flag, progress, or a story): shown on a drop rather than "resting". */
export const worthShowing = (r: Recap | null): r is Recap =>
  !!r && (r.flags.length > 0 || (r.progress?.length ?? 0) > 0 || !!r.storyTitle);

/** The recap's heading: the story, "N stories tonight", or a fallback while no story has started. */
export function recapHeading(r: Recap): string {
  const titles = r.storyTitles?.length ? r.storyTitles : [r.storyTitle];
  if (titles.length > 1) return `${titles.length} stories tonight`;
  return r.storyTitle.trim() || "Tonight's story";
}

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
      return { ...m.recap, flags: mergeFlags(m.recap.flags, stored?.flags ?? []) };
    }
    default:
      return stored;
  }
}

const write = (key: string, value: unknown) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: what is on screen still shows this time.
  }
};

/** Saves the recap; any flag in it is also kept as pending until a parent acknowledges it. */
export function saveLiveRecap(r: Recap): void {
  write(LIVE_RECAP_KEY, r);
  if (r.flags.length > 0) write(PENDING_FLAGS_KEY, mergeFlags(loadPendingFlags(), r.flags));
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

export function loadPendingFlags(): Flag[] {
  try {
    const o = JSON.parse(window.localStorage.getItem(PENDING_FLAGS_KEY) ?? "[]") as unknown;
    return Array.isArray(o) ? o.filter((f): f is Flag => !!f && typeof f.words === "string" && typeof f.kind === "string") : [];
  } catch {
    return [];
  }
}

/**
 * A new session starts: last session's recap goes, but unacknowledged flags stay and seed the new recap (saved
 * at once), so a child tapping "Start a new story" or "Try again" cannot erase one. Null when there are none.
 */
export function beginLiveRecap(): Recap | null {
  const flags = mergeFlags(loadPendingFlags(), loadLiveRecap()?.flags ?? []);
  if (flags.length === 0) {
    write(LIVE_RECAP_KEY, null);
    return null;
  }
  const r = { ...empty(), flags };
  saveLiveRecap(r);
  return r;
}

/** The parent has read the flags (parent home): clear them everywhere. */
export function acknowledgeFlags(): void {
  write(PENDING_FLAGS_KEY, null);
  const r = loadLiveRecap();
  if (r) write(LIVE_RECAP_KEY, { ...r, flags: [] });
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
