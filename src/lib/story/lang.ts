/**
 * Which language the child just spoke, so Nani can answer in the same one.
 * "en" English, "hi" Hindi (Devanagari or romanized), "mix" Hinglish.
 * null = nothing to judge by (empty, or a single Latin word like "yes" or a name):
 * the caller keeps the previous language.
 */
import type { Lang } from "@/lib/types";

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
