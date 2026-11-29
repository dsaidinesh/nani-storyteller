import { startSession } from "@/lib/story/engine";
import { parseSettings } from "@/lib/story/settings";

/** The settings JSON is a few hundred bytes; anything near this is not ours. */
const MAX_BODY_BYTES = 8 * 1024;

/**
 * Optional JSON body `{ "settings": ParentSettings }` (the parent setup). Settings are
 * validated and sealed into the session token; an empty body, bad JSON or invalid
 * settings are ignored and the session starts exactly as without settings.
 */
// POST handlers are never prerendered or cached (Cache Components), so no segment config is needed.
export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return Response.json({ error: "body_too_large" }, { status: 413 });
  }
  let settings = null;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return Response.json({ error: "body_too_large" }, { status: 413 });
    if (raw.trim()) settings = parseSettings((JSON.parse(raw) as { settings?: unknown } | null)?.settings);
  } catch {
    settings = null; // not JSON: start without settings
  }
  return Response.json(startSession(settings));
}
