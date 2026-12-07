import { SAMPLE_LINES } from "@/lib/parent/strings";
import type { StoryLang } from "@/lib/types";
import { ttsStream, ttsWav } from "@/lib/services/sarvam";

// The parent's "Hear the narrator" check. Only the fixed sample lines are voiced: not an open TTS proxy.
// Each clip is synthesised once per server process and then served from memory (and browser caches).

export const maxDuration = 30;

type Clip = { bytes: Uint8Array; type: "audio/mpeg" | "audio/wav" };

/** A failed synthesis is remembered this long, so a rate-limited key isn't hit on every tap. */
const FAIL_TTL_MS = 60_000;

/**
 * One entry per language; holds the in-flight synthesis too, so parallel requests share it.
 * `failedAt` is set when it resolved to null; the entry is retried after FAIL_TTL_MS.
 */
const clips = new Map<StoryLang, { p: Promise<Clip | null>; failedAt?: number }>();

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function synthesise(lang: StoryLang): Promise<Clip | null> {
  const text = SAMPLE_LINES[lang];
  try {
    const stream = await ttsStream(text, lang);
    if (stream) {
      const bytes = await readAll(stream);
      if (bytes.length) return { bytes, type: "audio/mpeg" };
    }
  } catch {
    // fall through to WAV
  }
  try {
    const wav = await ttsWav(text, lang);
    if (wav?.length) return { bytes: wav, type: "audio/wav" };
  } catch {
    // no audio
  }
  return null;
}

function clipFor(lang: StoryLang): Promise<Clip | null> {
  const hit = clips.get(lang);
  if (hit && (hit.failedAt === undefined || Date.now() - hit.failedAt < FAIL_TTL_MS)) return hit.p;
  const entry: { p: Promise<Clip | null>; failedAt?: number } = { p: synthesise(lang) };
  clips.set(lang, entry);
  // Keep a failure only for a minute: then the next request tries Sarvam again.
  void entry.p.then((c) => {
    if (!c) entry.failedAt = Date.now();
  });
  return entry.p;
}

// Reading request.url makes this GET request-time under Cache Components.
export async function GET(request: Request) {
  const lang = new URL(request.url).searchParams.get("lang");
  if (lang !== "en" && lang !== "hi" && lang !== "te") return Response.json({ error: "bad_lang" }, { status: 400 });
  // No key: the client falls back to the browser's own voice.
  if (!process.env.SARVAM_API_KEY) return new Response(null, { status: 204 });

  const clip = await clipFor(lang);
  if (!clip) return Response.json({ error: "tts_unavailable" }, { status: 502 });
  return new Response(clip.bytes as BodyInit, {
    headers: { "content-type": clip.type, "cache-control": "public, max-age=86400" },
  });
}
