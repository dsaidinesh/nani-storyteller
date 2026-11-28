import { verifyLine } from "@/lib/story/voiced";
import { ttsStream, ttsWav } from "@/lib/services/sarvam";

// Streaming a long line from Sarvam can outlast the default function limit.
export const maxDuration = 60;

// Reading request.url makes this GET request-time under Cache Components.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const text = params.get("text") ?? "";
  if (!process.env.SARVAM_API_KEY) return new Response(null, { status: 204 });
  // Only voice lines the engine signed: not an open TTS proxy.
  if (!verifyLine(text, params.get("sig"), params.get("exp")))return Response.json({ error: "unknown_line" }, { status: 404 });

  const stream = await ttsStream(text);
  if (stream) {
    return new Response(stream, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
  }
  const wav = await ttsWav(text);
  if (wav) {
    return new Response(wav as BodyInit, { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
  }
  return Response.json({ error: "tts_unavailable" }, { status: 502 });
}
