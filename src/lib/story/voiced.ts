import { createHmac, timingSafeEqual } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Lang } from "@/lib/types";
import { subkey } from "@/lib/story/secret";

/**
 * /api/tts only voices lines the engine signed, so it can't be used as an open
 * text-to-speech proxy. Stateless: the signature and its expiry travel in the URL.
 * The language is signed too, so a line can't be replayed in another voice.
 */
export const TTS_URL_TTL_MS = 60 * 60 * 1000;

const LANGS = new Set<string>(["en", "hi", "mix"]);

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && LANGS.has(v);
}

/** Signature over `${exp}.${lang}.${text}`; exp is a Unix time in milliseconds. */
export function signLine(text: string, lang: Lang, exp: number): string {
  return createHmac("sha256", subkey("tts")).update(`${exp}.${lang}.${text}`, "utf8").digest("base64url");
}

export function verifyLine(
  text: string,
  lang: string | null | undefined,
  sig: string | null | undefined,
  exp: string | null | undefined,
): boolean {
  if (!text || !isLang(lang) || !sig || !exp || !/^\d{1,16}$/.test(exp)) return false;
  const expMs = Number(exp);
  if (!Number.isSafeInteger(expMs) || expMs < Date.now()) return false;
  // Compare the canonical strings, so no alternate encoding of the same bytes passes.
  const want = Buffer.from(signLine(text, lang, expMs), "utf8");
  const got = Buffer.from(sig, "utf8");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Longest line /api/tts will unpack (a story chunk is ~1,300 characters at most). */
const MAX_LINE_BYTES = 16 * 1024;

/**
 * A story chunk in Devanagari is ~12 KB percent-encoded, near common URL limits,
 * so the line travels deflated and base64url-encoded in `z` (about 2 KB).
 */
export function packLine(text: string): string {
  return deflateRawSync(Buffer.from(text, "utf8")).toString("base64url");
}

/** The line in a `z` parameter, or null if it is not a valid packed line. */
export function unpackLine(z: string | null | undefined): string | null {
  if (!z || z.length > MAX_LINE_BYTES || !/^[A-Za-z0-9_-]+$/.test(z)) return null;
  try {
    return inflateRawSync(Buffer.from(z, "base64url"), { maxOutputLength: MAX_LINE_BYTES }).toString("utf8");
  } catch {
    return null;
  }
}

/** The URL the client fetches Nani's voice from; valid for TTS_URL_TTL_MS. */
export function ttsPath(text: string, lang: Lang, now = Date.now()): string {
  const exp = now + TTS_URL_TTL_MS;
  return `/api/tts?z=${packLine(text)}&lang=${lang}&exp=${exp}&sig=${signLine(text, lang, exp)}`;
}
