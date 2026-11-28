/**
 * Validation of Gemini's narrator reply before Nani speaks it. Anything that
 * fails here falls back to the stored (scripted) telling.
 */
import type { Lang, Narration } from "@/lib/types";
import { classifyChild } from "@/lib/story/safety";

/** Hard cap on a Gemini telling, whatever the stored text. */
export const MAX_TELLING_CHARS = 1000;
export const MAX_REACTION_CHARS = 300;

export type NarrationCheck = {
  lang: Lang;
  /** Length of the stored chunk Nani is retelling (text + its question, or the closing). */
  storedChars: number;
  /** The pause question the telling must end with; absent on the final chunk. */
  question?: string;
  /** Names (the child's, the story's) that may appear in either script. */
  names?: string[];
};

export type NarrationProblem = "shape" | "empty" | "unsafe" | "script" | "too-long" | "too-short" | "reaction";

const DEVANAGARI = /[ऀ-ॿ]/;
/** Any letter that is neither Latin nor Devanagari (Urdu, Bengali, Cyrillic, ...). */
const OTHER_SCRIPT = /(?![a-zA-ZÀ-ɏऀ-ॿ])\p{L}/u;
/** Share of Devanagari words needed when Nani speaks Hindi / Hinglish. */
const MIN_DEVANAGARI: Record<Exclude<Lang, "en">, number> = { hi: 0.6, mix: 0.5 };

const bare = (w: string) => w.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "").toLowerCase();

/** Longest telling allowed for a stored chunk of `storedChars`. */
export function maxTellingChars(storedChars: number): number {
  return Math.min(MAX_TELLING_CHARS, Math.floor(storedChars * 1.6) + 200);
}

/** True when `text` is written in the script `lang` calls for. */
export function scriptFits(text: string, lang: Lang, names: string[] = []): boolean {
  if (OTHER_SCRIPT.test(text)) return false;
  if (lang === "en") return !DEVANAGARI.test(text);
  const skip = new Set(names.flatMap((n) => n.split(/\s+/)).map(bare).filter(Boolean));
  const words = text.split(/\s+/).filter((w) => /[\p{L}\p{M}]/u.test(w) && !skip.has(bare(w)));
  if (!words.length) return false;
  return words.filter((w) => DEVANAGARI.test(w)).length / words.length >= MIN_DEVANAGARI[lang];
}

/** The reply's problems (empty = valid), plus the telling with its pause question ensured. */
export function checkNarration(
  raw: unknown,
  c: NarrationCheck,
): { ok: Omit<Narration, "source"> } | { problems: NarrationProblem[] } {
  const o = raw as Record<string, unknown>;
  if (
    !o ||
    typeof o !== "object" ||
    typeof o.reaction !== "string" ||
    typeof o.telling !== "string" ||
    typeof o.childAskedQuestion !== "boolean" ||
    typeof o.understood !== "boolean" ||
    typeof o.offTopic !== "boolean"
  ) {
    return { problems: ["shape"] };
  }
  const reaction = o.reaction.replace(/\s+/g, " ").trim();
  let telling = o.telling.replace(/\s+/g, " ").trim();
  const problems: NarrationProblem[] = [];
  if (!telling) return { problems: ["empty"] };
  // The telling must end by asking the pause question; if the model dropped it, Nani adds the stored one.
  if (c.question && !telling.slice(-200).includes("?")) telling = `${telling} ${c.question}`;

  if (reaction.length > MAX_REACTION_CHARS) problems.push("reaction");
  if (classifyChild(reaction) === "disclosure" || classifyChild(telling) === "disclosure") problems.push("unsafe");
  if (!scriptFits(`${reaction} ${telling}`, c.lang, c.names)) problems.push("script");
  if (telling.length > maxTellingChars(c.storedChars)) problems.push("too-long");
  // A telling far shorter than the stored text has dropped plot events.
  if (telling.length < c.storedChars * 0.5) problems.push("too-short");
  if (problems.length) return { problems };
  return {
    ok: {
      reaction,
      telling,
      childAskedQuestion: o.childAskedQuestion,
      understood: o.understood,
      offTopic: o.offTopic,
    },
  };
}
