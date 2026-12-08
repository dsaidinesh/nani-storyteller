import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/livekit-token/route";
import { resetTokenLimits } from "@/lib/live/tokenLimits";

const settings = { mainLang: "en", alsoFine: [], age: 8, ageBand: "8-9", priorities: ["values"], lengthMin: 10 };
let n = 0;
/** A same-origin browser request, each from its own IP unless one is given. */
const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://nani.app/api/livekit-token", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      host: "nani.app",
      origin: "http://nani.app",
      "x-forwarded-for": `10.0.0.${++n % 250}`,
      ...headers,
    },
  });
const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));

function configured() {
  vi.stubEnv("LIVEKIT_URL", "wss://nani.example.livekit.cloud");
  vi.stubEnv("LIVEKIT_API_KEY", "APIkey");
  vi.stubEnv("LIVEKIT_API_SECRET", "secret-secret-secret-secret-secret-secret");
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetTokenLimits();
});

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

  it("403 from another site, or with no Origin at all", async () => {
    configured();
    const evil = await POST(req({ settings }, { origin: "https://evil.example" }));
    expect(evil.status).toBe(403);
    expect(await evil.json()).toEqual({ error: "bad_origin" });
    const bare = req({ settings });
    bare.headers.delete("origin");
    expect((await POST(bare)).status).toBe(403);
  });

  it("allows an origin listed in NANI_ALLOWED_ORIGINS (app behind a proxy on another host)", async () => {
    configured();
    vi.stubEnv("NANI_ALLOWED_ORIGINS", "https://nani.example.com, https://other.example");
    expect((await POST(req({ settings }, { origin: "https://nani.example.com" }))).status).toBe(200);
  });

  it("a caller can't dodge the IP limit by writing fake IPs at the front of x-forwarded-for", async () => {
    configured();
    for (let i = 0; i < 10; i++)
      expect((await POST(req({ settings }, { "x-forwarded-for": `1.2.3.${i}, 198.51.100.9` }))).status).toBe(200);
    expect((await POST(req({ settings }, { "x-forwarded-for": "9.9.9.9, 198.51.100.9" }))).status).toBe(429);
  });

  it("ignores x-forwarded-host when checking the origin (only Host or NANI_ALLOWED_ORIGINS count)", async () => {
    configured();
    const res = await POST(req({ settings }, { origin: "https://evil.example", "x-forwarded-host": "evil.example" }));
    expect(res.status).toBe(403);
  });

  it("429 after 10 sessions in 10 minutes from one IP, with Retry-After; other IPs still get in", async () => {
    configured();
    const ip = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < 10; i++) expect((await POST(req({ settings }, ip))).status).toBe(200);
    const res = await POST(req({ settings }, ip));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await POST(req({ settings }))).status).toBe(200);
  });

  it("Hindi and Telugu are paused: a saved Telugu or Hindi setup gets an English session", async () => {
    configured();
    for (const mainLang of ["te", "hi"]) {
      const body = await (await POST(req({ settings: { ...settings, mainLang, alsoFine: ["en"] } }))).json();
      const meta = JSON.parse(claims(body.token).roomConfig.agents[0].metadata);
      expect(meta).toMatchObject({ mainLang: "en", alsoFine: [] });
    }
  });
});
