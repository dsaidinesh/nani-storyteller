import { createHmac, timingSafeEqual } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Lang } from "@/lib/types";
import { subkey } from "@/lib/story/secret";

/**
 * /api/tts only voices lines the engine signed, so it can't be used as an open
 * text-to-speech proxy. Stateless: the signature and its expiry travel in the URL.
 * The language is signed too, so a line can't be replayed in another voice, and so
 * is the pace when the session has one (Calm sleep), so it can't be changed either.
 */
export const TTS_URL_TTL_MS = 60 * 60 * 1000;

const LANGS = new Set<string>(["en", "hi", "mix"]);

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && LANGS.has(v);
}

/** Slowest and fastest pace a URL may carry (Sarvam Bulbul accepts a wider range). */
export const MIN_PACE = 0.5;
export const MAX_PACE = 1.5;

/** The pace in a URL parameter ("0.75"), or null if it is not a plain, in-range number. */
export function parsePace(v: string | null | undefined): number | null {
  if (!v || !/^\d(?:\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  return n >= MIN_PACE && n <= MAX_PACE ? n : null;
}

/**
 * The signed string. Without a pace it is the original `${exp}.${lang}.${text}` (old URLs keep
 * verifying); with a pace it is a JSON array `["paced",exp,lang,pace,text]`. The two forms can't
 * collide: the old one always starts with a digit (exp), the paced one with "[", and the JSON
 * array fixes every field's bounds. exp is a Unix time in milliseconds.
 */
export function signedString(text: string, lang: Lang, exp: number, pace?: number): string {
  return pace === undefined ? `${exp}.${lang}.${text}` : JSON.stringify(["paced", exp, lang, pace, text]);
}

export function signLine(text: string, lang: Lang, exp: number, pace?: number): string {
  return createHmac("sha256", subkey("tts")).update(signedString(text, lang, exp, pace), "utf8").digest("base64url");
}

/** `pace` is the raw URL parameter: absent (null/undefined) means the line was signed without one. */
export function verifyLine(
  text: string,
  lang: string | null | undefined,
  sig: string | null | undefined,
  exp: string | null | undefined,
  pace?: string | null,
): boolean {
  if (!text || !isLang(lang) || !sig || !exp || !/^\d{1,16}$/.test(exp)) return false;
  const paceNum = pace === undefined || pace === null ? undefined : parsePace(pace);
  if (paceNum === null) return false;
  const expMs = Number(exp);
  if (!Number.isSafeInteger(expMs) || expMs < Date.now()) return false;
  // Compare the canonical strings, so no alternate encoding of the same bytes passes.
  const want = Buffer.from(signLine(text, lang, expMs, paceNum), "utf8");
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

/** The URL the client fetches Nani's voice from; valid for TTS_URL_TTL_MS. A `pace` is signed in when given. */
export function ttsPath(text: string, lang: Lang, now = Date.now(), pace?: number): string {
  const exp = now + TTS_URL_TTL_MS;
  const p = pace === undefined ? "" : `&pace=${pace}`;
  return `/api/tts?z=${packLine(text)}&lang=${lang}${p}&exp=${exp}&sig=${signLine(text, lang, exp, pace)}`;
}
