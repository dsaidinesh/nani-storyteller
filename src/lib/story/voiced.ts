import { createHash } from "node:crypto";

/**
 * Lines the engine produced recently. /api/tts only voices these, so it can't
 * be used as an open text-to-speech proxy. Only hashes are kept.
 */
const TTL_MS = 5 * 60 * 1000;
const lines = new Map<string, number>(); // hash -> expiresAt

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

function evict(now: number): void {
  for (const [k, exp] of lines) if (exp <= now) lines.delete(k);
}

export function rememberLine(text: string): void {
  const now = Date.now();
  evict(now);
  lines.set(hash(text), now + TTL_MS);
}

export function isRememberedLine(text: string): boolean {
  const exp = lines.get(hash(text));
  return exp !== undefined && exp > Date.now();
}
