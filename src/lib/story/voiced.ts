import { createHmac, timingSafeEqual } from "node:crypto";
import { subkey } from "@/lib/story/secret";

/**
 * /api/tts only voices lines the engine signed, so it can't be used as an open
 * text-to-speech proxy. Stateless: the signature travels in the URL.
 */
export function signLine(text: string): string {
  return createHmac("sha256", subkey("tts")).update(text, "utf8").digest("base64url");
}

export function verifyLine(text: string, sig: string | null | undefined): boolean {
  if (!text || !sig) return false;
  // Compare the canonical strings, so no alternate encoding of the same bytes passes.
  const want = Buffer.from(signLine(text), "utf8");
  const got = Buffer.from(sig, "utf8");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** The URL the client fetches Nani's voice from. */
export function ttsPath(text: string): string {
  return `/api/tts?text=${encodeURIComponent(text)}&sig=${signLine(text)}`;
}
