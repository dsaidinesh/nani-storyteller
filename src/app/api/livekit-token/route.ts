import { randomUUID } from "node:crypto";
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { readBounded } from "@/lib/http";
import { AGENT_NAME } from "@/lib/live/protocol";
import { clientIp, sameOrigin, takeSession } from "@/lib/live/tokenLimits";
import { liveSettings, parseSettings } from "@/lib/story/settings";

// One child session = one fresh LiveKit room. The token lets the page join it and dispatches the "nani"
// agent into it with the parent's settings as job metadata (agent/main.ts reads them). Every token starts a
// paid agent job, so only this app's own page may ask (Origin check), and sessions are capped per IP and overall.

const MAX_BODY = 8 * 1024;
const TOKEN_TTL = "30m";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: Request) {
  if (!sameOrigin(request.headers)) return json({ error: "bad_origin" }, 403);
  const raw = await readBounded(request, MAX_BODY);
  if (raw === "too_large") return json({ error: "too_large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return json({ error: "settings_required" }, 400);
  }
  const parsed = parseSettings((body as { settings?: unknown } | null)?.settings);
  if (!parsed) return json({ error: "settings_required" }, 400);
  const settings = liveSettings(parsed);

  const { LIVEKIT_URL: serverUrl, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
  if (!serverUrl || !key || !secret) return json({ error: "livekit_not_configured" }, 503);

  const slot = takeSession(clientIp(request.headers));
  if (!slot.ok)
    return Response.json(
      { error: "too_many" },
      { status: 429, headers: { "cache-control": "no-store", "retry-after": String(slot.retryAfterS) } },
    );

  const room = `nani-${randomUUID()}`;
  const at = new AccessToken(key, secret, { identity: `child-${randomUUID()}`, ttl: TOKEN_TTL });
  at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: true });
  at.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(settings) })],
  });
  return json({ serverUrl, token: await at.toJwt(), room });
}
