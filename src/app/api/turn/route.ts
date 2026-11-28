import { runTurn, type TurnInput } from "@/lib/story/engine";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => {
  const n = Number(v);
  return v !== undefined && v !== null && v !== "" && Number.isFinite(n) ? n : undefined;
};

async function parse(request: Request): Promise<{ sessionId: string; input: TurnInput } | Response> {
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("multipart/form-data")) {
      const fd = await request.formData();
      const audio = fd.get("audio");
      const blob = audio instanceof Blob ? audio : undefined;
      if (blob && blob.size > MAX_AUDIO_BYTES) {
        return Response.json({ error: "audio_too_large" }, { status: 413 });
      }
      return {
        sessionId: str(fd.get("sessionId")) ?? "",
        input: {
          audio: blob,
          mimeType: str(fd.get("mimeType")) ?? blob?.type,
          durationMs: num(fd.get("durationMs")),
          text: str(fd.get("text")),
          choiceId: str(fd.get("choiceId")) || undefined,
        },
      };
    }
    const body = (await request.json()) as Record<string, unknown>;
    if (!body || typeof body !== "object") return Response.json({ error: "bad_request" }, { status: 400 });
    return {
      sessionId: str(body.sessionId) ?? "",
      input: {
        text: str(body.text)?.slice(0, 1000),
        choiceId: str(body.choiceId) || undefined,
        durationMs: num(body.durationMs),
      },
    };
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
}

// POST handlers are never prerendered or cached (Cache Components), so no segment config is needed.
export async function POST(request: Request) {
  const parsed = await parse(request);
  if (parsed instanceof Response) return parsed;
  const r = await runTurn(parsed.sessionId, parsed.input);
  if (r === "not_found") return Response.json({ error: "session_not_found" }, { status: 404 });
  return Response.json(r);
}
