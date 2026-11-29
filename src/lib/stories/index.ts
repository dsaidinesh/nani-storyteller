/**
 * The pre-written bedtime stories (src/lib/stories/<id>.json, shape in TEMPLATE.json).
 * Every story is validated when this module loads, so a broken JSON file fails
 * the tests and the build instead of a child's story.
 */
import type { Lang, Localized, Pause, PauseKind, QuizQuestion, Segment, Story } from "@/lib/types";
import { fillSlots } from "@/lib/story/text";
import elephantRiver from "./elephant-river.json";
import cleverCrow from "./clever-crow.json";
import monkeyCrocodile from "./monkey-crocodile.json";
import lostKite from "./lost-kite.json";
import sweetsThief from "./sweets-thief.json";

/** Longest spoken chunk (text + its question, or the moral and good-night), per language. */
export const MAX_CHUNK_CHARS = 900;
/** The good-night line names the child; names are capped at 20 characters. */
const LONGEST_NAME = "x".repeat(20);

const KINDS = new Set<PauseKind>(["predict", "recall", "feeling", "open"]);
const DEVANAGARI = /[ऀ-ॿ]/;

/** The key into a Localized text for a turn's language ("mix" speaks the Hindi text). */
export const textKey = (lang: Lang): keyof Localized => (lang === "en" ? "en" : "hi");

/**
 * How the final chunk closes. night = moral + good night (today's default);
 * calm = moral + a softer, sleepier good night (Calm sleep); moral = the moral only,
 * because Nani goes on talking (quiz, or the offer of another story).
 */
export type Closing = "night" | "calm" | "moral";

const CLOSINGS: Record<Closing, Localized> = {
  night: {
    en: "And the lesson of our story is this: {moral} Good night, {childName}. Sweet dreams!",
    hi: "और इस कहानी की सीख यह है: {moral} शुभ रात्रि, {childName}। मीठे सपने देखना!",
  },
  calm: {
    en: "And the lesson of our story is this: {moral} Now close your eyes, {childName}, and breathe slowly. Good night, sleep softly.",
    hi: "और इस कहानी की सीख यह है: {moral} अब आँखें बंद करो, {childName}, और धीरे-धीरे साँस लो। शुभ रात्रि, आराम से सो जाओ।",
  },
  moral: {
    en: "And the lesson of our story is this: {moral}",
    hi: "और इस कहानी की सीख यह है: {moral}",
  },
};

export type Chunk = {
  /** First and last segment index (inclusive). */
  start: number;
  end: number;
  segments: Segment[];
  /** The pause that ends this chunk; undefined for the final chunk. */
  pause?: Pause;
  final: boolean;
};

/** Consecutive segments from `start` up to and including the next one with a pause (or the last). */
export function chunkAt(story: Story, start: number): Chunk | undefined {
  if (start < 0 || start >= story.segments.length) return undefined;
  let end = start;
  while (end < story.segments.length - 1 && !story.segments[end].pause) end++;
  const final = end === story.segments.length - 1;
  return { start, end, segments: story.segments.slice(start, end + 1), pause: story.segments[end].pause, final };
}

/** The closing words after the final chunk: the moral and a soft good-night (or another `closing`). */
export function goodNight(story: Story, key: keyof Localized, childName = "", closing: Closing = "night"): string {
  return fillSlots(CLOSINGS[closing][key], { moral: story.moral[key], childName });
}

/** The stored words of a chunk as Nani says them: its text, then its question (or the closing). */
export function chunkText(
  story: Story,
  chunk: Chunk,
  key: keyof Localized,
  childName = "",
  closing: Closing = "night",
): string {
  const body = chunk.segments.map((s) => s.text[key]).join(" ");
  const close = chunk.pause ? chunk.pause.question[key] : goodNight(story, key, childName, closing);
  return `${body} ${close}`;
}

/** The end-of-story quiz: the story's recall pauses first, then its extra `quiz` questions; at most 2. */
export const QUIZ_QUESTIONS = 2;
export function quizQuestions(story: Story): QuizQuestion[] {
  const recalls = story.segments.flatMap((s) =>
    s.pause?.kind === "recall" ? [{ question: s.pause.question, expect: s.pause.expect ?? [] }] : [],
  );
  return [...recalls, ...(story.quiz ?? [])].slice(0, QUIZ_QUESTIONS);
}

function fail(id: string, why: string): never {
  throw new Error(`story ${id}: ${why}`);
}

function checkLocalized(id: string, where: string, v: unknown): void {
  const l = v as Localized;
  if (!l || typeof l.en !== "string" || typeof l.hi !== "string" || !l.en.trim() || !l.hi.trim()) {
    fail(id, `${where} needs non-empty en and hi`);
  }
  if (DEVANAGARI.test(l.en)) fail(id, `${where}.en must be in Latin script`);
  if (!DEVANAGARI.test(l.hi)) fail(id, `${where}.hi must be in Devanagari`);
}

const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string" && x.trim());

/** Throws if `raw` is not a well-formed story; returns it typed. */
export function validateStory(raw: unknown): Story {
  const s = raw as Story;
  const id = typeof s?.id === "string" ? s.id : "(no id)";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) fail(id, "id must be kebab-case");
  checkLocalized(id, "title", s.title);
  checkLocalized(id, "moral", s.moral);
  if (typeof s.icon !== "string" || !s.icon) fail(id, "icon is required");
  if (!strings(s.keywords) || !s.keywords.length) fail(id, "keywords must be non-empty strings");
  if (!strings(s.targetWords) || s.targetWords.length !== 5) fail(id, "targetWords must be exactly 5 words");
  if (!Array.isArray(s.segments) || s.segments.length < 2) fail(id, "needs at least 2 segments");
  const seen = new Set<string>();
  s.segments.forEach((seg, i) => {
    if (typeof seg?.id !== "string" || !seg.id || seen.has(seg.id)) fail(id, `segment ${i} needs a unique id`);
    seen.add(seg.id);
    checkLocalized(id, `${seg.id}.text`, seg.text);
    const p = seg.pause;
    if (!p) return;
    if (i === s.segments.length - 1) fail(id, "the last segment must not have a pause");
    if (!KINDS.has(p.kind)) fail(id, `${seg.id}.pause.kind is not one of ${[...KINDS].join(", ")}`);
    checkLocalized(id, `${seg.id}.pause.question`, p.question);
    if (!p.question.en.includes("?") || !p.question.hi.includes("?")) fail(id, `${seg.id}.pause.question must ask`);
    if (p.kind === "recall" && (!strings(p.expect) || !p.expect!.length)) fail(id, `${seg.id}: a recall pause needs expect`);
    if (p.kind !== "recall" && p.expect !== undefined) fail(id, `${seg.id}: only recall pauses have expect`);
    if (p.choices !== undefined) {
      if (!Array.isArray(p.choices) || !p.choices.length) fail(id, `${seg.id}.pause.choices must be a non-empty list`);
      for (const c of p.choices) {
        if (typeof c?.id !== "string" || !c.id || c.id === "continue") fail(id, `${seg.id}: bad choice id`);
        if (typeof c.icon !== "string" || !c.icon) fail(id, `${seg.id}.${c.id} needs an icon`);
        checkLocalized(id, `${seg.id}.${c.id}.label`, c.label);
      }
    }
  });
  if (!s.segments.some((seg) => seg.pause)) fail(id, "needs at least one pause");
  if (s.moralRank !== undefined && (!Number.isInteger(s.moralRank) || s.moralRank < 1)) {
    fail(id, "moralRank must be a whole number from 1 (strongest moral)");
  }
  if (s.quiz !== undefined) {
    if (!Array.isArray(s.quiz) || !s.quiz.length) fail(id, "quiz must be a non-empty list");
    s.quiz.forEach((q, i) => {
      checkLocalized(id, `quiz ${i}.question`, q?.question);
      if (!q.question.en.includes("?") || !q.question.hi.includes("?")) fail(id, `quiz ${i}.question must ask`);
      if (!strings(q.expect) || !q.expect.length) fail(id, `quiz ${i} needs expect`);
    });
  }
  for (let i = 0; i < s.segments.length; ) {
    const c = chunkAt(s, i)!;
    for (const key of ["en", "hi"] as const) {
      for (const closing of Object.keys(CLOSINGS) as Closing[]) {
        const n = chunkText(s, c, key, LONGEST_NAME, closing).length;
        if (n > MAX_CHUNK_CHARS) fail(id, `chunk at ${s.segments[i].id} (${key}) is ${n} chars, over ${MAX_CHUNK_CHARS}`);
      }
    }
    i = c.end + 1;
  }
  return s;
}

const STORIES: Story[] = [elephantRiver, cleverCrow, monkeyCrocodile, lostKite, sweetsThief].map(validateStory);

/** Stories with the strongest moral first (Values setting); unranked stories keep their place, last. */
export function byMoral(stories: Story[]): Story[] {
  const rank = (t: Story) => t.moralRank ?? Number.MAX_SAFE_INTEGER;
  return stories.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map(({ t }) => t);
}

/** All stories (default order), or moral-first with `moralFirst`. */
export function listStories(opts: { moralFirst?: boolean } = {}): Story[] {
  return opts.moralFirst ? byMoral(STORIES) : STORIES;
}

export function getStory(id: string): Story | undefined {
  return STORIES.find((t) => t.id === id);
}

/** Voice-pick: the first story (of `among`, default all) with a keyword in the transcript (whole word for Latin keywords). */
export function matchStory(transcript: string, among: Story[] = STORIES): Story | undefined {
  const text = transcript.toLowerCase();
  return among.find((t) =>
    t.keywords.some((k) => {
      const kw = k.toLowerCase();
      if (!/^[a-z0-9 ]+$/.test(kw)) return text.includes(kw);
      return new RegExp(`(?<![a-z0-9])${kw}s?(?![a-z0-9])`).test(text);
    }),
  );
}
