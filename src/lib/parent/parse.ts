// Pure parser for the parent's setup answers (typed, dictated or heard).
// One sentence may answer several questions ("Hindi mostly, English also fine,
// he's nine, ten minutes"); every field it can find is returned, and each
// screen still asks the parent to confirm its own field.
import { isChildAge } from "@/lib/story/settings";
import type { ParentSettings, Priority, StoryLang } from "@/lib/types";

export type ParsedSetup = Partial<ParentSettings> & {
  /** Languages were named, but none of them is clearly the main one. */
  mainUnclear?: boolean;
};

/** Which screen is asking: settles a bare "10" / "das" (age 10 or 10 minutes). */
export type ParseHint = "language" | "age" | "priorities" | "length";

// ---- normalising -----------------------------------------------------------

const DEVANAGARI_DIGITS = "०१२३४५६७८९";

function normalize(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)))
    .replace(/़/g, "") // nukta: ज़ → ज
    .replace(/ँ/g, "ं") // chandrabindu → anusvara: पाँच → पांच
    .replace(/[’`]/g, "'");
}

/** Splits into clauses on punctuation and joining words, then into tokens. */
function clauses(text: string): string[][] {
  const parts = normalize(text).split(/[,.;:!?।|\n]+/);
  const out: string[][] = [];
  const joiners = new Set(["and", "but", "aur", "par", "lekin", "magar", "और", "पर", "लेकिन", "मगर", "plus"]);
  for (const part of parts) {
    let current: string[] = [];
    for (const raw of part.match(/[\p{L}\p{M}\p{N}']+/gu) ?? []) {
      const tok = raw.replace(/'s$/, "").replace(/'/g, ""); // "he's" → "he"
      if (joiners.has(tok)) {
        if (current.length) out.push(current);
        current = [];
        continue;
      }
      if (tok) current.push(tok);
    }
    if (current.length) out.push(current);
  }
  return out;
}

const set = (...words: string[]) => new Set(words);

// ---- languages -------------------------------------------------------------

const LANG_WORDS: Record<StoryLang, Set<string>> = {
  en: set("english", "eng", "angrezi", "angreji", "angrezee", "inglish", "अंग्रेजी", "अंगरेजी", "इंग्लिश", "इंगलिश"),
  hi: set("hindi", "hindee", "हिंदी", "हिन्दी"),
  te: set("telugu", "telgu", "तेलुगु", "तेलगु", "తెలుగు"),
};
/** "also fine" markers. */
const ALSO_WORDS = set("also", "too", "sometimes", "well", "bhi", "bi", "chalega", "chalegi", "भी", "चलेगा", "चलेगी", "कभी");
/** Only mark "also fine" next to another language: "Hindi is fine" alone means Hindi. */
const WEAK_ALSO_WORDS = set("fine", "ok", "okay", "alright", "theek", "thik", "ठीक");
const MAIN_WORDS = set(
  "mostly", "mainly", "main", "primarily", "usually", "zyada", "jyada", "zyaada", "jyaada",
  "zyadatar", "jyadatar", "mukhya", "ज्यादा", "ज्यादातर", "मुख्य",
);
const ONLY_WORDS = set("only", "just", "sirf", "keval", "kewal", "bas", "सिर्फ", "केवल", "बस");
const NEGATION_WORDS = set("no", "not", "nahi", "nahin", "nai", "mat", "never", "dont", "without", "avoid", "नहीं", "मत", "ना");

function langOf(tok: string): StoryLang | null {
  if (LANG_WORDS.en.has(tok)) return "en";
  if (LANG_WORDS.hi.has(tok)) return "hi";
  if (LANG_WORDS.te.has(tok)) return "te";
  return null;
}

function parseLanguages(cls: string[][]): Pick<ParsedSetup, "mainLang" | "alsoFine" | "mainUnclear"> {
  const main: StoryLang[] = [];
  const plain: StoryLang[] = [];
  const also: StoryLang[] = [];
  const weak: StoryLang[] = [];
  const banned: StoryLang[] = [];
  let only = false;
  for (const c of cls) {
    const langs = c.map(langOf).filter((l): l is StoryLang => l !== null);
    if (!langs.length) continue;
    const has = (words: Set<string>) => c.some((t) => words.has(t));
    if (has(NEGATION_WORDS)) {
      banned.push(...langs);
      continue;
    }
    if (has(ONLY_WORDS)) only = true;
    if (has(MAIN_WORDS)) main.push(...langs);
    else if (has(ALSO_WORDS)) also.push(...langs);
    else if (has(WEAK_ALSO_WORDS)) weak.push(...langs);
    else plain.push(...langs);
  }
  // "English is fine" with nothing else named: that is the main language.
  if (main.length || plain.length) also.push(...weak);
  else plain.push(...weak);
  const allowed = (l: StoryLang) => !banned.includes(l);
  const mainLang = [...main, ...plain].find(allowed);
  const named = [...new Set([...main, ...plain, ...also])].filter(allowed);
  const others = named.filter((l) => l !== mainLang);
  const out: Pick<ParsedSetup, "mainLang" | "alsoFine" | "mainUnclear"> = {};
  if (mainLang) out.mainLang = mainLang;
  if (others.length) out.alsoFine = others;
  else if (mainLang && (only || banned.length)) out.alsoFine = [];
  if (!mainLang && named.length) out.mainUnclear = true;
  return out;
}

// ---- numbers: age and length -----------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20,
  teen: 3, chaar: 4, char: 4, paanch: 5, panch: 5, paach: 5, panc: 5, chhe: 6, chhah: 6, che: 6, saat: 7, sat: 7,
  aath: 8, aat: 8, ath: 8, nau: 9, nao: 9, das: 10, dus: 10, gyarah: 11, gyara: 11, gyaarah: 11, gyaraa: 11,
  igyarah: 11, barah: 12, baarah: 12, bara: 12, baara: 12, terah: 13, chaudah: 14, pandrah: 15, pandra: 15,
  pandhra: 15, bees: 20,
  "तीन": 3, "चार": 4, "पांच": 5, "छह": 6, "छः": 6, "छ": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "ग्यारह": 11,
  "बारह": 12, "तेरह": 13, "चौदह": 14, "पंद्रह": 15, "पन्द्रह": 15, "बीस": 20,
};

const MINUTE_WORDS = set("minute", "minutes", "min", "mins", "minat", "minit", "minut", "minto", "mint", "मिनट", "मिनिट");
/** Age words that follow the number: "nine years", "nau saal". */
const AGE_AFTER = set("saal", "sal", "saala", "saalki", "years", "year", "yrs", "yr", "old", "baras", "साल", "वर्ष", "बरस");
/** Age cues before the number: "she is nine", "umar nau". */
const AGE_BEFORE = set(
  "is", "age", "aged", "umar", "umr", "turning", "turned",
  "he", "she", "son", "daughter", "kid", "child", "boy", "girl", "beta", "beti", "ladka", "ladki", "bachcha", "bacchi",
  "उम्र", "बेटा", "बेटी", "लडका", "लडकी",
);

function numberOf(tok: string): number | null {
  if (/^\d{1,2}$/.test(tok)) return Number(tok);
  const m = /^(\d{1,2})(?:yrs?|y|min|mins|m)$/.exec(tok);
  if (m) return Number(m[1]);
  return NUMBER_WORDS[tok] ?? null;
}

/** A word from `words` within 2 tokens after i, with no other number in between. */
function boundAfter(c: string[], i: number, words: Set<string>): boolean {
  for (let j = i + 1; j <= i + 2 && j < c.length; j++) {
    if (words.has(c[j])) return true;
    if (numberOf(c[j]) !== null) return false;
  }
  return false;
}

/** A word from `words` within 3 tokens before i, with no other number in between. */
function boundBefore(c: string[], i: number, words: Set<string>): boolean {
  for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
    if (numberOf(c[j]) !== null) return false;
    if (words.has(c[j])) return true;
  }
  return false;
}

function snapLength(n: number): 5 | 10 | 15 {
  return n <= 7 ? 5 : n <= 12 ? 10 : 15;
}

function ageBand(age: number): ParentSettings["ageBand"] {
  return age <= 9 ? "8-9" : "10-12";
}

const LENGTH_WORDS: Record<string, 5 | 10 | 15> = {
  short: 5, shorter: 5, quick: 5, chhota: 5, chota: 5, chhoti: 5, choti: 5, "छोटा": 5, "छोटी": 5,
  medium: 10, normal: 10, madhyam: 10, beech: 10, "मध्यम": 10,
  long: 15, longer: 15, lamba: 15, lambi: 15, "लंबा": 15, "लंबी": 15, "लम्बा": 15, "लम्बी": 15,
};

function parseNumbers(cls: string[][], hint?: ParseHint): Pick<ParsedSetup, "age" | "ageBand" | "lengthMin"> {
  let age: number | undefined;
  let length: 5 | 10 | 15 | undefined;
  for (const c of cls) {
    c.forEach((tok, i) => {
      const n = numberOf(tok);
      if (n === null) return;
      // Dictated speech has no commas ("he's nine ten minutes"), so a cue only
      // binds to the nearest number: never across another number.
      const digits = /^\d/.test(tok);
      const unitAge = digits && /y/.test(tok);
      const unitMin = digits && /m/.test(tok);
      const ageAfter = AGE_AFTER.has(c[i + 1] ?? "");
      const minuteAfter = boundAfter(c, i, MINUTE_WORDS);
      const ageBefore = boundBefore(c, i, AGE_BEFORE);
      if (unitAge || ageAfter) age ??= n;
      else if (unitMin || minuteAfter) length ??= snapLength(n);
      else if (ageBefore) age ??= n;
      else if (hint === "length" && (n === 5 || n === 10 || n === 15)) length ??= n;
      else if (hint === "age") age ??= n;
      else if (n === 5 || n === 15) length ??= n;
      else if (n !== 10 && n >= 2 && n <= 17) age ??= n;
      // A bare 10 / "das" with no context and no hint stays unknown.
    });
  }
  if (length === undefined) {
    for (const c of cls) {
      const word = c.find((t) => t in LENGTH_WORDS);
      if (word) {
        length = LENGTH_WORDS[word];
        break;
      }
    }
  }
  const out: Pick<ParsedSetup, "age" | "ageBand" | "lengthMin"> = {};
  if (age !== undefined) {
    out.age = age;
    out.ageBand = ageBand(age);
  }
  if (length !== undefined) out.lengthMin = length;
  return out;
}

// ---- priorities ------------------------------------------------------------

const PRIORITY_WORDS: Record<Priority, Set<string>> = {
  calm: set(
    "calm", "calmer", "sleep", "sleepy", "asleep", "sleeping", "relax", "relaxed", "relaxing", "soothing", "peaceful",
    "sona", "soye", "soy", "neend", "nind", "neendh", "shant", "shaant", "shanti", "shaanti", "sukoon", "aaram", "araam",
    "नींद", "निंद", "शांत", "शान्त", "शांति", "सोना", "सोए", "आराम", "सुकून",
  ),
  values: set(
    "values", "value", "moral", "morals", "morality", "manners", "ethics", "lesson", "lessons", "sanskar",
    "sanskaar", "sanskara", "seekh", "seek", "sikh", "naitik", "naitikta", "sanskari", "संस्कार", "सीख", "नैतिक",
    "मूल्य", "अच्छी",
  ),
  learning: set(
    "learning", "learn", "learns", "curiosity", "curious", "questions", "question", "quiz", "knowledge", "padhai", "padhaai", "padhna", "seekhna", "sikhna", "seekhne", "sikhne", "gyan", "gyaan", "sawal",
    "sawaal", "jigyasa", "सीखना", "सीखने", "पढ़ाई", "पढाई", "पढ़ना", "पढना", "जिज्ञासा", "सवाल", "ज्ञान",
  ),
};

function parsePriorities(cls: string[][]): Priority[] {
  const found: Priority[] = [];
  for (const c of cls) {
    for (const tok of c) {
      for (const p of ["calm", "values", "learning"] as const) {
        if (PRIORITY_WORDS[p].has(tok) && !found.includes(p)) found.push(p);
      }
    }
  }
  return found.slice(0, 2);
}

// ---- entry point -----------------------------------------------------------

/** Extracts every setup field the sentence answers. Unknown fields are left out. */
export function parseSetupAnswer(text: string, hint?: ParseHint): ParsedSetup {
  const cls = clauses(text ?? "");
  if (!cls.length) return {};
  const out: ParsedSetup = { ...parseLanguages(cls), ...parseNumbers(cls, hint) };
  const priorities = parsePriorities(cls);
  if (priorities.length) out.priorities = priorities;
  return out;
}

export function ageBandFor(age: number): ParentSettings["ageBand"] {
  return ageBand(age);
}

/**
 * The age screen's reading of a parsed age: a child's age (1-17, the server's bound) to
 * confirm, or what to tell the parent. An age no child has is never offered for saving.
 */
export function ageAnswer(age: number | undefined): { ok: true; age: number } | { ok: false; notice: "notChildAge" | "notUnderstood" } {
  if (age === undefined) return { ok: false, notice: "notUnderstood" };
  return isChildAge(age) ? { ok: true, age } : { ok: false, notice: "notChildAge" };
}

/** The age screen's starting value: a saved or pre-filled age, unless no child has it. */
export function ageDraft(age: number | undefined): { initial: number | undefined; notice: "notChildAge" | null } {
  if (age === undefined || isChildAge(age)) return { initial: age, notice: null };
  return { initial: undefined, notice: "notChildAge" };
}

/** Suggested story length for an age (8-9 → 10 min, 10-12 → 15 min). */
export function suggestedLength(age: number | undefined): 5 | 10 | 15 {
  if (age === undefined) return 10;
  return ageBand(age) === "8-9" ? 10 : 15;
}

/** Fuzzy match for the microphone test phrase "Story time". */
export function isStoryTime(heard: string): boolean {
  const t = normalize(heard).replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
  return /stor(y|ee|i)t(i|y)?me?|स्टोरीटाइम|स्टोरी|kahani|kahaani|कहानी|storytime/.test(t);
}
