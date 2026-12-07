/**
 * Nani's story library: Team Nani's own retellings of traditional tales, one JSON file per story in
 * `src/lib/stories/library/`. Read by the agent (Node) at start-up; the parts are English, and Nani
 * tells them in the session language herself.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Mood = "gentle" | "funny" | "exciting" | "surprising" | "sad" | "dark";

export type LibStory = {
  id: string;
  title: string;
  title_hi: string;
  collection: string;
  themes: string[];
  mood: Mood;
  bedtime: boolean;
  age_min: number;
  minutes: number;
  characters: string[];
  summary: string;
  parts: string[];
  moral: string;
  moral_hi: string;
  quiz: { question: string; answer: string };
  /** How to handle a sad or scary moment; "" when there is none. */
  note: string;
};

export const LIBRARY_DIR = fileURLToPath(new URL("../stories/library/", import.meta.url));

const MOODS: readonly Mood[] = ["gentle", "funny", "exciting", "surprising", "sad", "dark"];
const MIN_PARTS = 4;
const MAX_PARTS = 8;

const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

/** The problems with one story file's contents, or [] when it is a valid story. */
function problems(o: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of ["id", "title", "title_hi", "collection", "summary", "moral", "moral_hi"]) if (!isStr(o[k])) out.push(k);
  if (!isStrList(o.themes)) out.push("themes");
  if (!isStrList(o.characters)) out.push("characters");
  if (!MOODS.includes(o.mood as Mood)) out.push("mood");
  if (typeof o.bedtime !== "boolean") out.push("bedtime");
  if (!Number.isInteger(o.age_min)) out.push("age_min");
  if (typeof o.minutes !== "number") out.push("minutes");
  if (!isStrList(o.parts) || o.parts.length < MIN_PARTS || o.parts.length > MAX_PARTS) out.push("parts");
  const quiz = o.quiz as Record<string, unknown> | undefined;
  if (!quiz || !isStr(quiz.question) || !isStr(quiz.answer)) out.push("quiz");
  if (o.note !== undefined && typeof o.note !== "string") out.push("note");
  return out;
}

/** Every story in `dir` (all `*.json` but `index.json`), validated. Throws one error naming every bad file. */
export function loadLibrary(dir: string = LIBRARY_DIR): LibStory[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f !== "index.json")
    .sort();
  const stories: LibStory[] = [];
  const bad: string[] = [];
  for (const f of files) {
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(readFileSync(join(dir, f), "utf8"));
    } catch {
      bad.push(`${f} (not JSON)`);
      continue;
    }
    const p = o && typeof o === "object" ? problems(o) : ["shape"];
    if (p.length) bad.push(`${f} (${p.join(", ")})`);
    else stories.push({ ...(o as LibStory), note: (o.note as string | undefined) ?? "" });
  }
  if (bad.length) throw new Error(`Invalid stories: ${bad.join("; ")}`);
  return stories;
}

let cached: LibStory[] | undefined;
/** The library from LIBRARY_DIR, loaded once per process. */
export function getLib(): LibStory[] {
  cached ??= loadLibrary();
  return cached;
}

/** Stories this child may hear: old enough for it, and bedtime-friendly unless `allStories`. */
export function eligible(lib: LibStory[], o: { age: number; allStories?: boolean }): LibStory[] {
  return lib.filter((s) => s.age_min <= o.age && (o.allStories || s.bedtime));
}

/** One emoji per story for its card (the library has none). */
export const STORY_EMOJI: Record<string, string> = {
  monkey_crocodile: "🐊",
  stork_crab: "🦀",
  cats_judgement: "🐈",
  musical_donkey: "🫏",
  lion_rabbit: "🐇",
  loyal_mongoose: "🦦",
  brahmins_dream: "🍯",
  union_is_strength: "🪵",
  tiger_brahmin_jackal: "🐅",
  elephants_mice: "🐘",
  mice_ate_iron: "🐁",
  tortoise_geese: "🐢",
  brahmin_crooks: "🐐",
  lion_sprang_to_life: "🦁",
  blue_jackal: "🐺",
  three_fishes: "🐟",
  unforgiving_monkey: "🐒",
  two_snakes: "🐍",
  trickster_disciple: "🧘",
  jackal_drum: "🥁",
  greedy_bird: "🐦",
  loyal_camel: "🐪",
  old_stag: "🦌",
  elephant_dog: "🐕",
  elephant_sparrows: "🐤",
  cave_that_talked: "🕳️",
  frogs_rode_snake: "🐸",
  warrior_potter: "🏺",
  four_learned_fools: "📚",
  sesame_seeds: "🌾",
  camel_with_bell: "🔔",
  crows_owls: "🦉",
  tittibha_sea: "🌊",
  goats_jackal: "🐏",
  monkey_wedge: "🪚",
  jackal_strategy: "🦊",
  lioness_young_jackal: "🐾",
  mouse_maid: "👰",
  bird_monkeys: "🪺",
  hermit_mouse: "🐭",
  bulls_lion: "🐂",
  four_friends_hunter: "🦌",
  thirsty_crow: "🐦‍⬛",
};

export const storyEmoji = (id: string): string => STORY_EMOJI[id] ?? "📖";
