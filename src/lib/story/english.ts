import fs from "node:fs";
import path from "node:path";

const COMMON = new Set(
  fs
    .readFileSync(path.join(process.cwd(), "src/data/common-english.txt"), "utf8")
    .split(/\r?\n/)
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
  const words: string[] = [];
  for (const t of childTranscripts) {
    for (const m of t.match(/[a-zA-Z]+/g) ?? []) {
      const w = m.toLowerCase();
      const isTarget = targets.includes(w);
      if (!isTarget && (w.length < 3 || HINGLISH_COLLISIONS.has(w))) continue;
      if ((isTarget || COMMON.has(w)) && !words.includes(w)) words.push(w);
    }
  }
  const targetHits = words.filter((w) => targets.includes(w));
  return { words, targetHits };
}
