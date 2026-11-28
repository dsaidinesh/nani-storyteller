const PREFIX =
  /(?<![\p{L}\p{M}'])(?:मेरा\s+नाम|my\s+name\s+is|my\s+name's|my\s+name|mera\s+naam|mera\s+nam|call\s+me|naam|नाम|मैं|main|mai|i\s+am|i'm|im)\s+/iu;
// Greetings, fillers and copulas that are never a name.
const FILLER = new Set(
  (
    "है हैं hai hain है। नमस्ते namaste namaskar नानी nani हूँ हूं hoon hun hu हाँ हां haan han ha " +
    "जी ji मेरा mera नाम naam my name is okay ok yes नहीं nahi मैं main mai i am i'm im " +
    "hello hi hey hii dear the a and so well um uh"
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
    .replace(/,\s*([?!.।])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * True if any keyword is in the transcript: whole words (an optional plural "s") for
 * Latin keywords, substrings for Devanagari ones (they carry suffixes and matras).
 */
export function matchesKeyword(transcript: string, keywords: string[] | undefined): boolean {
  const t = (transcript ?? "").toLowerCase();
  return (keywords ?? []).some((k) => {
    const kw = k.trim().toLowerCase();
    if (!kw) return false;
    if (!/^[a-z0-9 ]+$/.test(kw)) return t.includes(kw);
    return new RegExp(`(?<![a-z0-9])${kw}(?:s|es)?(?![a-z0-9])`).test(t);
  });
}
