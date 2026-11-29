import { startSession } from "@/lib/story/engine";
import { parseSettings } from "@/lib/story/settings";
import { readBounded } from "@/lib/http";

/** The settings JSON is a few hundred bytes; anything near this is not ours. */
const MAX_BODY_BYTES = 8 * 1024;

/**
 * Optional JSON body `{ "settings": ParentSettings }` (the parent setup). Settings are
 * validated and sealed into the session token; an empty body, bad JSON or invalid
 * settings are ignored and the session starts exactly as without settings.
 * The body is read with a streaming byte cap (413 as soon as it is exceeded).
 */
// POST handlers are never prerendered or cached (Cache Components), so no segment config is needed.
export async function POST(request: Request) {
  const buf = await readBounded(request, MAX_BODY_BYTES);
  if (buf === "too_large") return Response.json({ error: "body_too_large" }, { status: 413 });
  let settings = null;
  try {
    const raw = new TextDecoder().decode(buf);
    if (raw.trim()) settings = parseSettings((JSON.parse(raw) as { settings?: unknown } | null)?.settings);
  } catch {
    settings = null; // not JSON: start without settings
  }
  return Response.json(startSession(settings));
}
