import { SAMPLE_LINES } from "@/lib/parent/strings";
import { ttsStream, ttsWav } from "@/lib/services/sarvam";

// The parent's "Hear the narrator" check. Only the fixed sample lines are voiced: not an open TTS proxy.

export const maxDuration = 30;

// Reading request.url makes this GET request-time under Cache Components.
export async function GET(request: Request) {
  const lang = new URL(request.url).searchParams.get("lang");
  if (lang !== "en" && lang !== "hi") return Response.json({ error: "bad_lang" }, { status: 400 });
  // No key: the client falls back to the browser's own voice.
  if (!process.env.SARVAM_API_KEY) return new Response(null, { status: 204 });

  const text = SAMPLE_LINES[lang];
  const stream = await ttsStream(text, lang);
  if (stream) {
    return new Response(stream, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
  }
  const wav = await ttsWav(text, lang);
  if (wav) {
    return new Response(wav as BodyInit, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
  }
  return Response.json({ error: "tts_unavailable" }, { status: 502 });
}
