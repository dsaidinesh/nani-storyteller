/**
 * Sarvam adapter: Saaras speech-to-text and Bulbul text-to-speech over REST.
 * Every function returns null on a missing key or any failure, so callers can
 * fall back (browser speech / scripted flow). Keys are never logged.
 */

import type { Lang } from "@/lib/types";

const BASE = "https://api.sarvam.ai";
const TIMEOUT_MS = 8000;

const EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/aac": "aac",
};

/** `pace` (signed into the TTS URL, e.g. Calm sleep) wins over the NANI_TTS_PACE default. */
export function voice(pace?: number) {
  const fallback = Number(process.env.NANI_TTS_PACE || 0.85);
  return {
    speaker: process.env.NANI_TTS_VOICE || "ritu",
    pace: pace !== undefined && Number.isFinite(pace) ? pace : Number.isFinite(fallback) ? fallback : 0.85,
    model: "bulbul:v3",
  };
}

/** A language Sarvam voices: the per-turn Lang, or Telugu. */
export type VoiceLang = Lang | "te";

/** English lines use the Indian English voice, Telugu the Telugu one; Hindi and Hinglish the Hindi one. */
export function ttsLanguage(lang: VoiceLang): "en-IN" | "hi-IN" | "te-IN" {
  return lang === "en" ? "en-IN" : lang === "te" ? "te-IN" : "hi-IN";
}

/** Bulbul v3 accepts up to 2,500 characters per request (docs.sarvam.ai, text-to-speech). */
export const MAX_TTS_CHARS = 2500;

/**
 * Nani's lines stay far below the limit (a chunk is at most ~1,300 characters),
 * but never send more: cut at the last sentence end that fits.
 */
export function fitTtsText(text: string): string {
  if (text.length <= MAX_TTS_CHARS) return text;
  const head = text.slice(0, MAX_TTS_CHARS);
  const end = Math.max(head.lastIndexOf("।"), head.lastIndexOf("."), head.lastIndexOf("?"), head.lastIndexOf("!"));
  return end > MAX_TTS_CHARS / 2 ? head.slice(0, end + 1) : head;
}

function errName(e: unknown): string {
  return e instanceof Error ? e.name : "error";
}

/**
 * The child's words. The session language is fixed, so STT is told which one to expect:
 * Hindi keeps codemix (children drop English words into Hindi), English is plain en-IN.
 */
export async function transcribe(audio: Blob, mimeType: string, lang: Lang = "hi"): Promise<string | null> {
  const key = process.env.SARVAM_API_KEY;
  if (!key) return null;
  // Sarvam rejects MIME parameters ("audio/webm;codecs=opus" → 400), which is
  // exactly what Chrome's MediaRecorder reports. Send the bare type.
  const type = (mimeType || audio.type || "audio/webm").split(";")[0].trim().toLowerCase();
  const ext = EXT[type] ?? "webm";
  const fd = new FormData();
  fd.set("file", new Blob([audio], { type }), `child.${ext}`);
  fd.set("model", "saaras:v4");
  fd.set("mode", lang === "en" ? "transcribe" : "codemix");
  fd.set("language_code", lang === "en" ? "en-IN" : "hi-IN");

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/speech-to-text`, {
      method: "POST",
      headers: { "api-subscription-key": key },
      body: fd,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.warn(`sarvam stt: http ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { transcript?: unknown };
    return typeof data.transcript === "string" ? data.transcript.trim() : null;
  } catch (e) {
    console.warn(`sarvam stt: failed (${errName(e)})`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Streams MP3 from POST /text-to-speech/stream (fields per sarvamai's
 * TextToSpeechStreamRequest: note `language_code`, not `target_language_code`).
 * The 8 s timeout covers the wait for the first byte only.
 */
export async function ttsStream(
  text: string,
  lang: VoiceLang = "hi",
  pace?: number,
): Promise<ReadableStream<Uint8Array> | null> {
  const key = process.env.SARVAM_API_KEY;
  if (!key) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/text-to-speech/stream`, {
      method: "POST",
      headers: { "api-subscription-key": key, "content-type": "application/json" },
      body: JSON.stringify({
        text: fitTtsText(text),
        language_code: ttsLanguage(lang),
        output_audio_codec: "mp3",
        ...voice(pace),
      }),
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) {
      console.warn(`sarvam tts stream: http ${res.status}`);
      return null;
    }
    return res.body;
  } catch (e) {
    console.warn(`sarvam tts stream: failed (${errName(e)})`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Non-streaming fallback: POST /text-to-speech, returns the decoded WAV bytes. */
export async function ttsWav(text: string, lang: VoiceLang = "hi", pace?: number): Promise<Uint8Array | null> {
  const key = process.env.SARVAM_API_KEY;
  if (!key) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/text-to-speech`, {
      method: "POST",
      headers: { "api-subscription-key": key, "content-type": "application/json" },
      body: JSON.stringify({ text: fitTtsText(text), target_language_code: ttsLanguage(lang), ...voice(pace) }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.warn(`sarvam tts: http ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { audios?: unknown };
    const b64 = Array.isArray(data.audios) ? data.audios[0] : undefined;
    return typeof b64 === "string" && b64 ? new Uint8Array(Buffer.from(b64, "base64")) : null;
  } catch (e) {
    console.warn(`sarvam tts: failed (${errName(e)})`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
