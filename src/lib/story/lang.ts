/**
 * Which language the child just spoke, so Nani can answer in the same one.
 * "en" English, "hi" Hindi (Devanagari or romanized), "mix" Hinglish.
 * null = nothing to judge by (empty, or a single Latin word like "yes" or a name):
 * the caller keeps the previous language.
 */
import type { Lang, StoryLang } from "@/lib/types";

/**
 * Common romanized Hindi words. Words that are also everyday English
 * ("to", "me", "main", "the", "do", "so", "hi", "par") are left out on purpose.
 */
const ROMAN_HINDI = new Set(
  (
    "hai hain hoon hun hu ho tha thi nahi nahin nai kya kyu kyun kyon kaise kaisa kaisi kahan kaha kab kaun " +
    "mera meri mere mujhe mujhko mereko humko hum hamara hamari tum tumhara tumhari tumhe tumko aap aapka aapki " +
    "naam nam accha acha achha achchha haan haa han ji aur bhi phir fir abhi kuch kuchh sab bahut bohot bahot " +
    "woh wo vo yeh ye yah voh ko ka ki ke se ne pe mein mai mujh uska uski uske unka unki inka iska " +
    "raha rahi rahe gaya gayi gaye karo kar karna karta karti karte kiya kiye kari hua hui hue hota hoti hote " +
    "lagta lagti laga lagi dekho dekha suno suna bolo bola boli chalo chala chali jao jana jaata jata jati aaya aayi " +
    "pata matlab lekin kyunki agar toh tou bas thoda thodi zyada jyada bilkul shayad theek thik chahiye chahta chahti " +
    "pasand kahani beta beti dost ghar paani pani khana patthar pathar kauwa kaua haathi hathi bandar magarmach " +
    "patang mithai laddu chor dar darr gussa udaas khush pyaas pyasa ped jamun nadi soond sund laal lal neela " +
    "ek teen chaar paanch aage peeche upar neeche andar bahar wala wali wale"
  ).split(/\s+/),
);

const DEVANAGARI = /[ऀ-ॿ]/;
const LATIN = /[a-z]/i;

/** Letters-only tokens (Devanagari words keep their vowel signs). */
function tokens(text: string): string[] {
  return (text.normalize("NFC").match(/[\p{L}\p{M}']+/gu) ?? []).map((t) => t.replace(/^'+|'+$/g, "")).filter(Boolean);
}

/** A Latin token that reads as English: not romanized Hindi, and not a capitalized name like "Aarav". */
function isEnglish(tok: string, i: number): boolean {
  const lower = tok.toLowerCase();
  if (ROMAN_HINDI.has(lower)) return false;
  // "I" and sentence-initial words are capitalized too; only a capital mid-sentence reads as a name.
  if (i > 0 && /^[A-Z][a-z]/.test(tok)) return false;
  return true;
}

export function detectLang(text: string | null | undefined): Lang | null {
  const toks = tokens(text ?? "");
  if (!toks.length) return null;
  const latin = toks.map((t, i) => ({ t, i })).filter(({ t }) => LATIN.test(t) && !DEVANAGARI.test(t));
  const devanagari = toks.filter((t) => DEVANAGARI.test(t)).length;

  if (devanagari > 0) {
    // Devanagari plus any English word in Latin is Hinglish.
    return latin.some(({ t, i }) => isEnglish(t, i)) ? "mix" : "hi";
  }
  if (latin.length < 2) return null; // "yes", "Aarav", "ok": too short to judge
  const hindi = latin.filter(({ t }) => ROMAN_HINDI.has(t.toLowerCase())).length;
  if (hindi >= 2 || hindi / latin.length >= 0.4) {
    const english = latin.filter(({ t, i }) => isEnglish(t, i)).length;
    // Romanized Hindi with real English in it ("mujhe crow pasand hai, it is clever") is a mix.
    return english >= 2 && english / latin.length >= 0.3 ? "mix" : "hi";
  }
  return "en";
}

/**
 * English words as Sarvam sometimes writes them in Devanagari ("आई एम साई" for "I am Sai").
 * They count as English, never as Hindi.
 */
const DEVANAGARI_ENGLISH = new Set(
  (
    "आई एम माय मायी नेम इज़ इज ईज़ द दि ए एन यस येस नो ओके ओक़े ओकेय थैंक थैंक्यू थैंक्स यू प्लीज़ प्लीज " +
    "स्टोरी क्रो मंकी एलीफेंट काइट स्वीट्स स्वीट माउस हैप्पी सैड गुड नाइस कूल वॉव वाओ लाइक आई'एम " +
    "व्हाट व्हाई हाउ व्हेन व्हेयर ही शी इट दे वी बिकॉज़ बट एंड ऑर सो देन थिंक नो"
  ).split(/\s+/),
);

/** Sounds that say nothing about language. */
const FILLERS = new Set(["uh", "um", "umm", "hmm", "hm", "mm", "ah", "oh", "ok", "okay", "हम्म", "हम", "उम", "आह", "ओह", "अ"]);

export type LangScore = { hi: number; en: number };

/** Count Hindi-ish and English-ish words; names, fillers and unknowns count for neither. */
export function scoreLang(text: string | null | undefined): LangScore {
  const score = { hi: 0, en: 0 };
  tokens(text ?? "").forEach((t, i) => {
    const lower = t.toLowerCase();
    if (FILLERS.has(lower)) return;
    if (DEVANAGARI.test(t)) {
      if (DEVANAGARI_ENGLISH.has(t)) score.en++;
      else score.hi++;
      return;
    }
    if (!LATIN.test(t)) return;
    if (ROMAN_HINDI.has(lower)) score.hi++;
    else if (isEnglish(t, i)) score.en++;
  });
  return score;
}

/** Fewest language words a reply needs before Nani changes language. */
export const MIN_SWITCH_WORDS = 3;

/**
 * Nani's language after the child said `text`. Sticky on purpose: a short reply,
 * a name, a filler, or one stray Hindi word from noisy audio never flips the story.
 * Switching needs at least MIN_SWITCH_WORDS words in the new language.
 */
export function nextLang(current: Lang, text: string | null | undefined): Lang {
  const { hi, en } = scoreLang(text);
  if (hi + en < MIN_SWITCH_WORDS) return current;
  const share = hi / (hi + en);
  const target: Lang = share >= 0.75 ? "hi" : share <= 0.25 ? "en" : "mix";
  if (target === current) return current;
  if (target === "en") return en >= MIN_SWITCH_WORDS ? "en" : current;
  if (target === "hi") return hi >= MIN_SWITCH_WORDS ? "hi" : current;
  // Into Hinglish: both languages must really be there.
  return hi >= 2 && en >= 2 ? "mix" : current;
}

/** True when Nani may speak `lang` with only `allowed` languages ("mix" needs both). */
export function langAllowed(lang: Lang, allowed: readonly StoryLang[]): boolean {
  return lang === "mix" ? allowed.includes("en") && allowed.includes("hi") : allowed.includes(lang);
}

/**
 * nextLang limited to the languages the parent allowed (undefined = all, as today).
 * Never switches into a disallowed language. A Hinglish reply when only one of en / hi is
 * allowed goes to the language the reply leans to if that one is allowed, else Nani stays.
 */
export function nextAllowedLang(current: Lang, text: string | null | undefined, allowed?: readonly StoryLang[]): Lang {
  const next = nextLang(current, text);
  if (!allowed || langAllowed(next, allowed)) return next;
  if (next === "mix") {
    const { hi, en } = scoreLang(text);
    const lean: StoryLang | null = hi > en ? "hi" : en > hi ? "en" : null;
    if (lean && langAllowed(lean, allowed)) return lean;
  }
  // The old turn pipeline speaks en/hi only (Telugu is served by the LiveKit agent).
  const first = allowed.find((l): l is "en" | "hi" => l !== "te");
  return langAllowed(current, allowed) ? current : (first ?? current);
}
