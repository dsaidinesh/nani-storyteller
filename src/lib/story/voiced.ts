import { createHmac, timingSafeEqual } from "node:crypto";
import { subkey } from "@/lib/story/secret";

/**
 * /api/tts only voices lines the engine signed, so it can't be used as an open
 * text-to-speech proxy. Stateless: the signature and its expiry travel in the URL.
 */
export const TTS_URL_TTL_MS = 60 * 60 * 1000;

/** Signature over `${exp}.${text}`; exp is a Unix time in milliseconds. */
export function signLine(text: string, exp: number): string {
  return createHmac("sha256", subkey("tts")).update(`${exp}.${text}`, "utf8").digest("base64url");
}

export function verifyLine(
  text: string,
  sig: string | null | undefined,
  exp: string | null | undefined,
): boolean {
  if (!text || !sig || !exp || !/^\d{1,16}$/.test(exp)) return false;
  const expMs = Number(exp);
  if (!Number.isSafeInteger(expMs) || expMs < Date.now()) return false;
  // Compare the canonical strings, so no alternate encoding of the same bytes passes.
  const want = Buffer.from(signLine(text, expMs), "utf8");
  const got = Buffer.from(sig, "utf8");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The URL the client fetches Nani's voice from; valid for TTS_URL_TTL_MS. */
export function ttsPath(text: string, now = Date.now()): string {
  const exp = now + TTS_URL_TTL_MS;
  return `/api/tts?text=${encodeURIComponent(text)}&exp=${exp}&sig=${signLine(text, exp)}`;
}
