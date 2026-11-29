import { isLang, parsePace, unpackLine, verifyLine } from "@/lib/story/voiced";
import { ttsStream, ttsWav } from "@/lib/services/sarvam";

// Streaming a long line from Sarvam can outlast the default function limit.
export const maxDuration = 60;

// Reading request.url makes this GET request-time under Cache Components.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  // The engine sends the line packed in `z`; a plain `text` is accepted too (same signature).
  const text = params.has("z") ? (unpackLine(params.get("z")) ?? "") : (params.get("text") ?? "");
  const lang = params.get("lang");
  const paceParam = params.get("pace");
  if (!process.env.SARVAM_API_KEY) return new Response(null, { status: 204 });
  // Only voice lines the engine signed (text, language and pace): not an open TTS proxy.
  if (!verifyLine(text, lang, params.get("sig"), params.get("exp"), paceParam) || !isLang(lang)) {
    return Response.json({ error: "unknown_line" }, { status: 404 });
  }
  // Absent pace: Sarvam uses the NANI_TTS_PACE default. Passed only when signed in.
  const pace: [] | [number] = paceParam === null ? [] : [parsePace(paceParam) as number];

  const stream = await ttsStream(text, lang, ...pace);
  if (stream) {
    return new Response(stream, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
  }
  const wav = await ttsWav(text, lang, ...pace);
  if (wav) {
    return new Response(wav as BodyInit, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
  }
  return Response.json({ error: "tts_unavailable" }, { status: 502 });
}
