/**
 * Parent settings (sent once with POST /api/session, sealed into the session token)
 * and what they change in the story. No settings = today's behaviour exactly.
 */
import type { AgeBand, Lang, ParentSettings, Priority, Session, StoryLang } from "@/lib/types";

const STORY_LANGS: readonly StoryLang[] = ["en", "hi", "te"];
const PRIORITIES: readonly Priority[] = ["calm", "values", "learning"];
const AGE_BANDS: readonly AgeBand[] = ["8-9", "10-12"];
const LENGTHS = [5, 10, 15] as const;

/** Ages the app accepts (client and server share this): a whole number a child could be. */
export const MIN_CHILD_AGE = 1;
export const MAX_CHILD_AGE = 17;

export function isChildAge(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= MIN_CHILD_AGE && v <= MAX_CHILD_AGE;
}

const isOneOf =<T>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

/** A list of distinct items from `list`, `min`..`max` long, or null. */
function distinct<T>(list: readonly T[], v: unknown, min: number, max: number): T[] | null {
  if (!Array.isArray(v) || v.length < min || v.length > max) return null;
  if (!v.every((x) => isOneOf(list, x)) || new Set(v).size !== v.length) return null;
  return [...v] as T[];
}

/**
 * The settings in `x` if every field is valid, else null (the caller then behaves as today).
 * Unknown extra keys are dropped; the age may be outside 8-12 ("Continue anyway") but must be a
 * whole number a child could be.
 */
export function parseSettings(x: unknown): ParentSettings | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (!isOneOf(STORY_LANGS, o.mainLang)) return null;
  const alsoFine = distinct(STORY_LANGS, o.alsoFine, 0, STORY_LANGS.length);
  if (!alsoFine) return null;
  if (!isChildAge(o.age)) return null;
  if (!isOneOf(AGE_BANDS, o.ageBand)) return null;
  const priorities = distinct(PRIORITIES, o.priorities, 1, 2);
  if (!priorities) return null;
  if (!isOneOf(LENGTHS, o.lengthMin)) return null;
  // Within 8-12 the band follows the age (a mismatched band is ignored); outside it the given band stands.
  const ageBand = bandFor(o.age) ?? o.ageBand;
  return { mainLang: o.mainLang, alsoFine, age: o.age, ageBand, priorities, lengthMin: o.lengthMin };
}

/** The age band for an age in 8-12, else null. */
export function bandFor(age: number): AgeBand | null {
  if (age >= 8 && age <= 9) return "8-9";
  if (age >= 10 && age <= 12) return "10-12";
  return null;
}

/** Languages Nani may speak: the main one plus the also-fine ones. */
export function allowedLangs(settings: ParentSettings): StoryLang[] {
  return STORY_LANGS.filter((l) => l === settings.mainLang || settings.alsoFine.includes(l));
}

const has = (s: Session, p: Priority) => !!s.settings?.priorities.includes(p);

/** Sarvam pace for Calm sleep; otherwise the NANI_TTS_PACE default applies. */
export const CALM_TTS_PACE = 0.75;
/** The default Sarvam pace (NANI_TTS_PACE unset). */
export const DEFAULT_TTS_PACE = 0.85;

/** The pace to sign into this session's TTS URLs, or undefined for the server default. */
export function ttsPace(s: Session): number | undefined {
  return has(s, "calm") ? CALM_TTS_PACE : undefined;
}

/** Conversation turns allowed at one pause: 1 for Calm sleep, else 2 (today's default). */
export function maxTalks(s: Session): number {
  return has(s, "calm") ? 1 : 2;
}

/** Learning and curiosity: an end-of-story quiz. */
export const quizOn = (s: Session) => has(s, "learning");
/** Values: stories with the strongest moral first, and the moral said clearly at the end. */
export const valuesOn = (s: Session) => has(s, "values");
/** Calm sleep: a softer closing. */
export const calmOn = (s: Session) => has(s, "calm");

/** Characters per second Nani speaks at the default pace (estimate for the time budget). */
const CHARS_PER_SECOND: Record<StoryLang, number> = { en: 14, hi: 11, te: 11 };

/** Estimated milliseconds Nani takes to say `line` in `lang` at `pace`. */
export function speakMs(line: string, lang: Lang, pace = DEFAULT_TTS_PACE): number {
  const rate = CHARS_PER_SECOND[lang === "en" ? "en" : "hi"];
  return Math.round((line.length / rate) * 1000 * (DEFAULT_TTS_PACE / pace));
}

/**
 * Time a child turn adds to the estimate: listening for the answer, thinking, speaking and the
 * round trip (or the child's recorded speech, if longer).
 */
export const TURN_GAP_MS = 12_000;

export function turnMs(durationMs = 0): number {
  return Math.max(TURN_GAP_MS, durationMs);
}

/** Nani offers another story only when at least this much of the budget is left. */
export const OFFER_MARGIN_MS = 2 * 60 * 1000;

/** True when the session's story-length budget (plus `extraMs` still to come) leaves room for one more story. */
export function budgetLeft(s: Session, extraMs = 0): boolean {
  if (!s.settings) return false;
  return (s.elapsedMs ?? 0) + extraMs < s.settings.lengthMin * 60 * 1000 - OFFER_MARGIN_MS;
}

/** One line in every Gemini prompt on how simply to speak. */
export const AGE_RULE: Record<AgeBand, string> = {
  "8-9": "The child is 8 or 9: use very simple words and short sentences.",
  "10-12": "The child is 10 to 12: you may use a little richer vocabulary, but keep sentences short.",
};

export const CALM_RULE = "It is nearly sleep time: keep every line soft, slow and soothing; nothing exciting or loud.";
