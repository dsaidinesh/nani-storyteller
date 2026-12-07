import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/livekit-token/route";

const settings = { mainLang: "te", alsoFine: [], age: 8, ageBand: "8-9", priorities: ["values"], lengthMin: 10 };
const req = (body: unknown) =>
  new Request("http://x/api/livekit-token", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));

function configured() {
  vi.stubEnv("LIVEKIT_URL", "wss://nani.example.livekit.cloud");
  vi.stubEnv("LIVEKIT_API_KEY", "APIkey");
  vi.stubEnv("LIVEKIT_API_SECRET", "secret-secret-secret-secret-secret-secret");
}

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/livekit-token", () => {
  it("400 without valid settings", async () => {
    configured();
    expect((await POST(req({}))).status).toBe(400);
    expect(await (await POST(req({ settings: { mainLang: "fr" } }))).json()).toEqual({ error: "settings_required" });
    expect((await POST(req("not json"))).status).toBe(400);
  });

  it("503 when LiveKit isn't configured", async () => {
    vi.stubEnv("LIVEKIT_URL", "");
    vi.stubEnv("LIVEKIT_API_KEY", "");
    vi.stubEnv("LIVEKIT_API_SECRET", "");
    const res = await POST(req({ settings }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "livekit_not_configured" });
  });

  it("413 over 8 KB", async () => {
    configured();
    expect((await POST(req({ settings, pad: "x".repeat(9000) }))).status).toBe(413);
  });

  it("200: a token for a fresh room that dispatches Nani with the settings", async () => {
    configured();
    const res = await POST(req({ settings }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.serverUrl).toBe("wss://nani.example.livekit.cloud");
    expect(body.room).toMatch(/^nani-[0-9a-f-]{36}$/);
    const c = claims(body.token);
    expect(c.sub).toMatch(/^child-[0-9a-f-]{36}$/);
    expect(c.video).toMatchObject({ roomJoin: true, room: body.room });
    expect(c.exp - c.nbf).toBeLessThanOrEqual(30 * 60);
    expect(c.roomConfig.agents[0].agentName).toBe("nani");
    expect(JSON.parse(c.roomConfig.agents[0].metadata)).toEqual(settings);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("two requests get two different rooms", async () => {
    configured();
    const a = await (await POST(req({ settings }))).json();
    const b = await (await POST(req({ settings }))).json();
    expect(a.room).not.toBe(b.room);
  });
});
