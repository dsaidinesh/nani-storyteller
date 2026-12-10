/**
 * Parent settings: validated here, sent with the LiveKit token request (POST /api/livekit-token) and
 * read by the agent from its job metadata.
 */
import type { AgeBand, ParentSettings, Priority, StoryLang } from "@/lib/types";

const STORY_LANGS: readonly StoryLang[] = ["en", "hi", "te"];
/**
 * Languages live sessions run in right now. Hindi and Telugu are paused while English is perfected (their code
 * stays): the parent setup offers only these, and a saved Hindi/Telugu setup gets an English session.
 */
export const LIVE_LANGS: readonly StoryLang[] = ["en"];
export const liveSettings = (s: ParentSettings): ParentSettings =>
  LIVE_LANGS.includes(s.mainLang) ? s : { ...s, mainLang: "en", alsoFine: [] };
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
 * A child's name as the parent typed it, tidied, or undefined if it is not plainly a name. It goes into Nani's
 * instructions, so only letters (any script), spaces, apostrophes, hyphens and dots: up to three words, 30 characters.
 */
export function cleanChildName(v: unknown): string | undefined {
  if (typeof v !== "string" || /\p{C}/u.test(v)) return undefined;
  const n = v.trim().replace(/ +/g, " ");
  if (!n || n.length > 30 || n.split(" ").length > 3) return undefined;
  if (!/^[\p{L}\p{M}][\p{L}\p{M} '\-.]*$/u.test(n) || /\.\s/.test(n)) return undefined;
  return n;
}

/**
 * The settings in `x` if every field is valid, else null.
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
  const childName = cleanChildName(o.childName);
  return { mainLang: o.mainLang, alsoFine, age: o.age, ageBand, priorities, lengthMin: o.lengthMin, ...(childName ? { childName } : {}) };
}

/** The age band for an age in 8-12, else null. */
export function bandFor(age: number): AgeBand | null {
  if (age >= 8 && age <= 9) return "8-9";
  if (age >= 10 && age <= 12) return "10-12";
  return null;
}

/** One line in Nani's instructions on how simply to speak. */
export const AGE_RULE: Record<AgeBand, string> = {
  "8-9": "The child is 8 or 9: use very simple words and short sentences.",
  "10-12": "The child is 10 to 12: you may use a little richer vocabulary, but keep sentences short.",
};

export const CALM_RULE = "It is nearly sleep time: keep every line soft, slow and soothing; nothing exciting or loud.";
