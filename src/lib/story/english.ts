import { COMMON_ENGLISH } from "@/data/commonEnglish";

const COMMON = new Set(
  COMMON_ENGLISH.split(/\r?\n/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean),
);

// Romanized Hinglish words that collide with common English words; never counted.
const HINGLISH_COLLISIONS = new Set([
  "a", "i", "to", "na", "main", "me", "so", "are", "hi", "he", "the", "par", "us", "use", "bus", "more",
]);

export function englishWordsUsed(
  childTranscripts: string[],
  targetWords: string[],
): { words: string[]; targetHits: string[] } {
  const targets = targetWords.map((x) => x.toLowerCase());
  // A plural ("stones", "boxes") counts for its target word.
  const targetOf = (w: string) => targets.find((t) => w === t || w === `${t}s` || w === `${t}es`);
  const words: string[] = [];
  const targetHits: string[] = [];
  for (const t of childTranscripts) {
    for (const m of t.match(/[a-zA-Z]+/g) ?? []) {
      const w = m.toLowerCase();
      const target = targetOf(w);
      if (!target && (w.length < 3 || HINGLISH_COLLISIONS.has(w))) continue;
      if ((target || COMMON.has(w)) && !words.includes(w)) words.push(w);
      if (target && !targetHits.includes(target)) targetHits.push(target);
    }
  }
  return { words, targetHits };
}
