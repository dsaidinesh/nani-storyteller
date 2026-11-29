import { runTurn, type TurnInput } from "@/lib/story/engine";
import { readBounded } from "@/lib/http";

/** Under Vercel's 4.5 MB request limit, so the app answers 413 itself. A 29 s 16 kHz WAV is ~0.9 MB. */
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
/** Multipart overhead allowance on top of the audio. */
const MAX_MULTIPART_BYTES = MAX_AUDIO_BYTES + 64 * 1024;
/** Text (1000 chars) plus the session token (a few KB). */
const MAX_JSON_BYTES = 64 * 1024;

const tooLarge = () => Response.json({ error: "body_too_large" }, { status: 413 });

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => {
  const n = Number(v);
  return v !== undefined && v !== null && v !== "" && Number.isFinite(n) ? n : undefined;
};

async function parse(request: Request): Promise<{ sessionToken: string; input: TurnInput } | Response> {
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("multipart/form-data")) {
      const buf = await readBounded(request, MAX_MULTIPART_BYTES);
      if (buf === "too_large") return tooLarge();
      const fd = await new Response(buf as BodyInit, { headers: { "content-type": type } }).formData();
      const audio = fd.get("audio");
      const blob = audio instanceof Blob ? audio : undefined;
      if (blob && blob.size > MAX_AUDIO_BYTES) {
        return Response.json({ error: "audio_too_large" }, { status: 413 });
      }
      return {
        sessionToken: str(fd.get("sessionToken")) ?? "",
        input: {
          audio: blob,
          mimeType: str(fd.get("mimeType")) ?? blob?.type,
          durationMs: num(fd.get("durationMs")),
          text: str(fd.get("text")),
          choiceId: str(fd.get("choiceId")) || undefined,
        },
      };
    }
    const buf = await readBounded(request, MAX_JSON_BYTES);
    if (buf === "too_large") return tooLarge();
    const body = JSON.parse(new TextDecoder().decode(buf)) as Record<string, unknown>;
    if (!body || typeof body !== "object") return Response.json({ error: "bad_request" }, { status: 400 });
    return {
      sessionToken: str(body.sessionToken) ?? "",
      input: {
        text: str(body.text),
        choiceId: str(body.choiceId) || undefined,
        durationMs: num(body.durationMs),
      },
    };
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
}

// POST handlers are never prerendered or cached (Cache Components).
// STT plus Gemini can take several seconds; give the serverless function room.
export const maxDuration = 30;

export async function POST(request: Request) {
  const parsed = await parse(request);
  if (parsed instanceof Response) return parsed;
  const r = await runTurn(parsed.sessionToken, parsed.input);
  if (r === "not_found") return Response.json({ error: "session_not_found" }, { status: 404 });
  return Response.json(r);
}
