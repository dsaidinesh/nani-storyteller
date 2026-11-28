import type { Choice } from "@/lib/types";

const PREFIX =
  /(?<![\p{L}\p{M}'])(?:मेरा\s+नाम|my\s+name\s+is|mera\s+naam|mera\s+nam|naam|नाम|मैं|main|mai|i\s+am|i'm|im)\s+/iu;
// Greetings, fillers and copulas that are never a name.
const FILLER = new Set(
  (
    "है हैं hai hain है। नमस्ते namaste namaskar नानी nani हूँ हूं hoon hun hu हाँ हां haan han ha " +
    "जी ji मेरा mera नाम naam my name is okay ok yes नहीं nahi मैं main mai i am i'm im"
  ).split(/\s+/),
);

export function extractName(transcript: string): string | null {
  const t = (transcript ?? "").trim();
  if (!t) return null;
  const m = PREFIX.exec(t);
  if (!m && t.length > 40) return null;
  const rest = m ? t.slice(m.index + m[0].length) : t;
  const tokens = rest
    .split(/\s+/)
    .map((x) => x.replace(/^[^\p{L}\p{M}']+|[^\p{L}\p{M}']+$/gu, ""))
    .filter((x) => x && !FILLER.has(x.toLowerCase()));
  if (!tokens.length) return null;
  return tokens[0].slice(0, 20);
}

export function fillSlots(line: string, slots: Record<string, string | undefined>): string {
  return line
    .replace(/\{(\w+)\}/g, (_, k: string) => slots[k] ?? "")
    .replace(/\s+([?!,.।])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function matchChoice(transcript: string, choices: Choice[]): Choice | undefined {
  const t = (transcript ?? "").toLowerCase();
  return choices.find((c) =>
    c.keywords.some((k) => {
      if (!k) return false;
      const kw = k.toLowerCase();
      if (!/^[a-z0-9 ]+$/.test(kw)) return t.includes(kw);
      return new RegExp(`(?<![a-z0-9])${kw}(?![a-z0-9])`).test(t);
    }),
  );
}

export type NaniLineProblem = "words" | "no-devanagari" | "script" | "sentences" | "question";

const DEVANAGARI = /[\u0900-\u097F]/;
/** Fewest Devanagari word tokens allowed: Hindi in Devanagari, English words in the minority. */
const MIN_DEVANAGARI_RATIO = 0.6;

export type NaniLineOpts = {
  final: boolean;
  /** Story names (child, hero, choices): excluded from the script ratio, in either script. */
  names?: string[];
};

const bare = (w: string) => w.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "").toLowerCase();

/** Every way a Nani line breaks the spec (empty = valid). */
export function naniLineProblems(line: string, opts: NaniLineOpts): NaniLineProblem[] {
  const out: NaniLineProblem[] = [];
  const words = line.split(/\s+/).filter((w) => /[\p{L}\p{M}]/u.test(w));
  if (words.length > 25) out.push("words");
  const names = new Set(
    (opts.names ?? []).flatMap((n) => n.split(/\s+/)).map(bare).filter(Boolean),
  );
  const scored = words.filter((w) => !names.has(bare(w)));
  if (!DEVANAGARI.test(line)) out.push("no-devanagari");
  else if (
    scored.length &&
    scored.filter((w) => DEVANAGARI.test(w)).length / scored.length < MIN_DEVANAGARI_RATIO
  )
    out.push("script");
  // A run like "!?" is one terminator.
  if ((line.match(/[।!?]+/g) ?? []).length > 2) out.push("sentences");
  if (!opts.final && !line.includes("?")) out.push("question");
  return out;
}

export function isValidNaniLine(line: string, opts: NaniLineOpts): boolean {
  return naniLineProblems(line, opts).length === 0;
}
