import fs from "node:fs";
import path from "node:path";

const COMMON = new Set(
  fs
    .readFileSync(path.join(process.cwd(), "src/data/common-english.txt"), "utf8")
    .split(/\r?\n/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean),
);

export function englishWordsUsed(
  childTranscripts: string[],
  targetWords: string[],
): { words: string[]; targetHits: string[] } {
  const words: string[] = [];
  for (const t of childTranscripts) {
    for (const m of t.match(/[a-zA-Z]+/g) ?? []) {
      const w = m.toLowerCase();
      if (COMMON.has(w) && !words.includes(w)) words.push(w);
    }
  }
  const targetHits = words.filter((w) => targetWords.map((x) => x.toLowerCase()).includes(w));
  return { words, targetHits };
}
