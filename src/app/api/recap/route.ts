import { getRecap } from "@/lib/story/engine";

const MAX_BODY_BYTES = 64 * 1024;
const notFound = () => Response.json({ error: "session_not_found" }, { status: 404 });

// POST, not GET: the session token is a few KB and should not end up in URLs or access logs.
// POST handlers are never prerendered or cached (Cache Components).
export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return Response.json({ error: "body_too_large" }, { status: 413 });
  }
  let token: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return Response.json({ error: "body_too_large" }, { status: 413 });
    token = (JSON.parse(raw) as { sessionToken?: unknown } | null)?.sessionToken;
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if (typeof token !== "string") return notFound();
  const recap = getRecap(token);
  if (recap === "not_found") return notFound();
  return Response.json(recap);
}
