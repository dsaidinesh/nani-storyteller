import type { Choice } from "@/lib/types";

const PREFIX = /(?:मेरा\s+नाम|my\s+name\s+is|mera\s+naam|mera\s+nam|naam|नाम)\s+/i;
const FILLER = new Set(["है", "हैं", "hai", "hain", "है।"]);

export function extractName(transcript: string): string | null {
  const t = (transcript ?? "").trim();
  if (!t) return null;
  const m = PREFIX.exec(t);
  if (!m && t.length > 40) return null;
  const rest = m ? t.slice(m.index + m[0].length) : t;
  const tokens = rest
    .split(/\s+/)
    .map((x) => x.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, ""))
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

export function isValidNaniLine(line: string, opts: { final: boolean }): boolean {
  const words = line.split(/\s+/).filter((w) => /[\p{L}]/u.test(w));
  if (words.length > 25) return false;
  if (!/[\u0900-\u097F]/.test(line)) return false;
  if (!opts.final && !line.includes("?")) return false;
  return true;
}
