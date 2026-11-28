// Pure helpers for the lyrics-style captions: split Nani's line into sentence
// lines, and map speech progress (a character position) to the line being said.

/** Sentence enders: Latin . ! ?, the Devanagari danda । (and ॥), and the ellipsis character. */
const ENDERS = new Set([".", "!", "?", "।", "॥", "…"]);
/** Closing marks that belong to the sentence they follow. */
const CLOSERS = new Set(['"', "'", "”", "’", ")", "»"]);

/** Lines shorter than this are merged into a neighbour ("Plop!", "Ooh!"). */
export const MIN_LINE_CHARS = 12;

/**
 * Splits text into sentence lines. A sentence ends after . ! ? । … (and any run
 * of them, plus closing quotes) when whitespace or the end follows, so "2.5"
 * and "a.m." inside a word stay whole. Fragments shorter than MIN_LINE_CHARS
 * join the previous line (or the next one, if they come first).
 */
export function splitLyrics(text: string | null | undefined): string[] {
  const src = (text ?? "").replace(/\s+/g, " ").trim();
  if (!src) return [];

  const raw: string[] = [];
  let start = 0;
  let i = 0;
  while (i < src.length) {
    if (!ENDERS.has(src[i])) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < src.length && (ENDERS.has(src[end]) || CLOSERS.has(src[end]))) end++;
    if (end === src.length || src[end] === " ") {
      const piece = src.slice(start, end).trim();
      if (piece) raw.push(piece);
      start = end;
    }
    i = end;
  }
  const tail = src.slice(start).trim();
  if (tail) raw.push(tail);

  const lines: string[] = [];
  let carry = "";
  for (const piece of raw) {
    const joined = carry ? `${carry} ${piece}` : piece;
    if (joined.length < MIN_LINE_CHARS) {
      // Too short to stand alone: glue onto the line before, or wait for the next.
      if (lines.length > 0) lines[lines.length - 1] = `${lines[lines.length - 1]} ${joined}`;
      else carry = joined;
      continue;
    }
    lines.push(joined);
    carry = "";
  }
  if (carry) {
    if (lines.length > 0) lines[lines.length - 1] = `${lines[lines.length - 1]} ${carry}`;
    else lines.push(carry);
  }
  return lines;
}

/** Total characters the lines cover, counting one space between lines. */
export function lyricsLength(lines: readonly string[]): number {
  if (lines.length === 0) return 0;
  return lines.reduce((n, l) => n + l.length, 0) + lines.length - 1;
}

/** Index of the line that contains character `charIndex` (clamped to the lines). */
export function lineAtChar(lines: readonly string[], charIndex: number): number {
  if (lines.length === 0) return -1;
  let end = 0;
  for (let i = 0; i < lines.length; i++) {
    end += lines[i].length + 1; // +1: the space after it
    if (charIndex < end) return i;
  }
  return lines.length - 1;
}

/** Index of the line being said once `fraction` (0..1) of the text is spoken. */
export function lineAtFraction(lines: readonly string[], fraction: number): number {
  const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  return lineAtChar(lines, Math.floor(f * lyricsLength(lines)));
}
