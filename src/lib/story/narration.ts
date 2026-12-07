/**
 * Validation of Gemini's narrator reply before Nani speaks it. A telling that
 * fails here falls back to the stored (scripted) telling; a talk line that
 * fails falls back to the scripted talk line.
 */
import type { Intent, Lang, NarrationBody } from "@/lib/types";
import { classifyChild } from "@/lib/story/safety";

/** Hard cap on a Gemini telling, whatever the stored text. */
export const MAX_TELLING_CHARS = 1000;
/** One short, specific sentence. */
export const MAX_REACTION_CHARS = 200;
/** 2-3 short sentences of conversation. */
export const MAX_TALK_CHARS = 320;

export const INTENTS: readonly Intent[] = ["answer", "question", "chat", "continue"];

export type NarrationCheck = {
  lang: Lang;
  /** Length of the stored chunk Nani is retelling (text + its question, or the closing). */
  storedChars: number;
  /** The pause question the telling must end with; absent on the final chunk. */
  question?: string;
  /** Names (the child's, the story's) that may appear in either script. */
  names?: string[];
  /** Nani may answer a question / chat without moving the story (fewer than 2 talks at this pause). */
  talkAllowed?: boolean;
  /** End-of-story quiz: only a one-sentence `reaction` is wanted (no telling). */
  reactionOnly?: boolean;
};

export type NarrationProblem = "shape" | "empty" | "unsafe" | "script" | "too-long" | "too-short" | "reaction";

const DEVANAGARI = /[ऀ-ॿ]/;
/** Any letter that is neither Latin nor Devanagari (Urdu, Bengali, Cyrillic, ...). */
const OTHER_SCRIPT = /(?![a-zA-ZÀ-ɏऀ-ॿ])\p{L}/u;
/** Share of Devanagari words needed when Nani speaks Hindi (everyday English words in Latin are allowed). */
const MIN_DEVANAGARI: Record<Exclude<Lang, "en">, number> = { hi: 0.5, mix: 0.5 };

const bare = (w: string) => w.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "").toLowerCase();
const squash = (t: string) => t.replace(/\s+/g, " ").trim();

/** Longest telling allowed for a stored chunk of `storedChars`: the stored length plus one short aside. */
export function maxTellingChars(storedChars: number): number {
  return Math.min(MAX_TELLING_CHARS, Math.floor(storedChars * 1.25) + 80);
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

/** Gemini's talk line if it is safe to speak (same checks as any Nani line), else null. */
export function checkTalk(raw: unknown, c: NarrationCheck): string | null {
  if (typeof raw !== "string") return null;
  const talk = squash(raw);
  if (!talk || talk.length > MAX_TALK_CHARS) return null;
  if (classifyChild(talk) === "disclosure") return null;
  if (!scriptFits(talk, c.lang, c.names)) return null;
  return talk;
}

/**
 * The validated reply, or its problems.
 * Talk mode (the child asked a question or chatted, and Nani may still talk at this pause):
 * only `talk` matters, and a bad talk line comes back as null for the scripted talk line.
 * Tell mode (everything else): reaction + telling are checked, with the pause question ensured.
 */
export function checkNarration(
  raw: unknown,
  c: NarrationCheck,
): { ok: NarrationBody } | { problems: NarrationProblem[] } {
  const o = raw as Record<string, unknown>;
  if (!o || typeof o !== "object" || typeof o.intent !== "string") return { problems: ["shape"] };
  // An unknown intent is read as an answer: the story goes on.
  const intent: Intent = (INTENTS as readonly string[]).includes(o.intent) ? (o.intent as Intent) : "answer";
  if (c.reactionOnly) {
    // Quiz: the reaction gets the same checks as a reaction before a telling; the engine asks what comes next.
    if (typeof o.reaction !== "string") return { problems: ["shape"] };
    const reaction = squash(o.reaction);
    const problems: NarrationProblem[] = [];
    if (!reaction) return { problems: ["empty"] };
    // No question of its own: Nani's next question (or good night) follows it.
    if (reaction.length > MAX_REACTION_CHARS || reaction.includes("?")) problems.push("reaction");
    if (classifyChild(reaction) === "disclosure") problems.push("unsafe");
    if (!scriptFits(reaction, c.lang, c.names)) problems.push("script");
    if (problems.length) return { problems };
    return { ok: { mode: "tell", intent, reaction, understood: true, telling: "" } };
  }
  if (c.talkAllowed && (intent === "question" || intent === "chat")) {
    return { ok: { mode: "talk", intent, talk: checkTalk(o.talk, c) } };
  }
  if (typeof o.reaction !== "string" || typeof o.telling !== "string") return { problems: ["shape"] };
  if (o.understood !== undefined && typeof o.understood !== "boolean") return { problems: ["shape"] };
  const reaction = squash(o.reaction);
  let telling = squash(o.telling);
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
  return { ok: { mode: "tell", intent, reaction, understood: o.understood !== false, telling } };
}
