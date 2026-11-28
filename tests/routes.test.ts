import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// connection() needs a Next request scope; outside Next it is a no-op for our purposes.
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/services/gemini", () => ({ naniReply: vi.fn(async () => null) }));
vi.mock("@/lib/services/sarvam", () => ({
  transcribe: vi.fn(async () => "मेरा नाम Aarav है"),
  ttsStream: vi.fn(async () => null),
  ttsWav: vi.fn(async () => null),
}));

import { ttsStream, ttsWav } from "@/lib/services/sarvam";
import { POST as sessionPOST } from "@/app/api/session/route";
import { POST as turnPOST } from "@/app/api/turn/route";
import { GET as ttsGET } from "@/app/api/tts/route";
import { POST as recapPOST } from "@/app/api/recap/route";
import { GET as statusGET } from "@/app/api/status/route";
import { NAME_QUESTION } from "@/lib/story/engine";
import { signLine } from "@/lib/story/voiced";

const base = "http://localhost";
const json = (url: string, body: unknown) =>
  new Request(`${base}${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** Starts a session; returns its token. */
async function newSession(): Promise<string> {
  const res = await sessionPOST(new Request(`${base}/api/session`, { method: "POST" }));
  return (await res.json()).sessionToken;
}

/** POSTs a JSON turn and returns the parsed reply (the newest token is in `sessionToken`). */
async function jsonTurn(body: Record<string, unknown>) {
  const res = await turnPOST(json("/api/turn", body));
  return { res, body: res.status === 200 ? await res.json() : undefined };
}

const recap = (sessionToken: unknown) => recapPOST(json("/api/recap", { sessionToken }));
const tts = (text: string, sig?: string, exp = Date.now() + 60_000) =>
  ttsGET(
    new Request(`${base}/api/tts?text=${encodeURIComponent(text)}&exp=${exp}&sig=${sig ?? signLine(text, exp)}`),
  );

beforeEach(() => {
  delete process.env.SARVAM_API_KEY;
  delete process.env.GEMINI_API_KEY;
  vi.mocked(ttsStream).mockReset().mockResolvedValue(null);
  vi.mocked(ttsWav).mockReset().mockResolvedValue(null);
});
afterEach(() => {
  delete process.env.SARVAM_API_KEY;
});

describe("POST /api/session", () => {
  it("returns a TurnResult in the name phase", async () => {
    const res = await sessionPOST(new Request(`${base}/api/session`, { method: "POST" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.phase).toBe("name");
    expect(body.naniLine).toBe(NAME_QUESTION);
    expect(body.ttsUrl).toBeNull();
    expect(typeof body.sessionId).toBe("string");
    expect(typeof body.sessionToken).toBe("string");
    expect(body.sessionToken.length).toBeGreaterThan(40);
  });
});

describe("POST /api/turn", () => {
  it("unknown, missing or tampered token -> 404 session_not_found", async () => {
    const token = await newSession();
    const i = Math.floor(token.length / 2);
    const tampered = token.slice(0, i) + (token[i] === "A" ? "B" : "A") + token.slice(i + 1);
    for (const body of [{ sessionToken: "nope" }, {}, { sessionId: "nope" }, { sessionToken: tampered }]) {
      const res = await turnPOST(json("/api/turn", { ...body, text: "hi" }));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "session_not_found" });
    }
  });

  it("threads the token: each reply's token drives the next turn", async () => {
    const t0 = await newSession();
    const a = await jsonTurn({ sessionToken: t0, text: "Aarav" });
    expect(a.body.phase).toBe("pickTheme");
    const b = await jsonTurn({ sessionToken: a.body.sessionToken, choiceId: "elephant-river" });
    expect(b.body.phase).toBe("story");
    // The first token still holds the name phase: nothing changed on the server.
    const again = await jsonTurn({ sessionToken: t0, text: "Aarav" });
    expect(again.body.phase).toBe("pickTheme");
  });

  it("accepts JSON text", async () => {
    const id = await newSession();
    const res = await turnPOST(json("/api/turn", { sessionToken: id, text: "मेरा नाम Aarav है" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.phase).toBe("pickTheme");
    expect(body.naniLine).toContain("Aarav");
  });

  it("accepts JSON choiceId", async () => {
    const id = await newSession();
    const named = await jsonTurn({ sessionToken: id, text: "Aarav" });
    const res = await turnPOST(json("/api/turn", { sessionToken: named.body.sessionToken, choiceId: "elephant-river" }));
    const body = await res.json();
    expect(body.phase).toBe("story");
    expect(body.stepId).toBe("opening");
  });

  it("accepts multipart audio", async () => {
    const id = await newSession();
    const fd = new FormData();
    fd.set("sessionToken", id);
    fd.set("audio", new Blob(["abc"], { type: "audio/webm" }), "child.webm");
    fd.set("mimeType", "audio/webm");
    fd.set("durationMs", "1200");
    const res = await turnPOST(new Request(`${base}/api/turn`, { method: "POST", body: fd }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.transcript).toBe("मेरा नाम Aarav है");
    expect(body.sources.stt).toBe("sarvam");
    expect(body.phase).toBe("pickTheme");
  });

  it("declared content-length over the cap -> 413 without parsing", async () => {
    const id = await newSession();
    const req = new Request(`${base}/api/turn`, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x", "content-length": String(5 * 1024 * 1024) },
      body: "--x--",
    });
    const fd = vi.spyOn(req, "formData");
    const res = await turnPOST(req);
    expect(res.status).toBe(413);
    expect(fd).not.toHaveBeenCalled();
    expect(id).toBeTruthy();
  });

  it("streamed body over the cap (no content-length) -> 413", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ >= 20) return c.close(); // 20 MB if fully read
        c.enqueue(chunk);
      },
    });
    const req = new Request(`${base}/api/turn`, {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=x" },
      body,
      duplex: "half",
    } as RequestInit);
    const res = await turnPOST(req);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(20); // stopped reading early
  });

  it("JSON over 64 KB -> 413", async () => {
    const id = await newSession();
    const res = await turnPOST(json("/api/turn", { sessionToken: id, text: "a".repeat(65 * 1024) }));
    expect(res.status).toBe(413);
  });

  it("multipart text is capped at 1000 characters", async () => {
    const id = await newSession();
    const fd = new FormData();
    fd.set("sessionToken", id);
    fd.set("text", "a".repeat(5000));
    const res = await turnPOST(new Request(`${base}/api/turn`, { method: "POST", body: fd }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.transcript.length).toBe(1000);
  });

  it("bad JSON -> 400", async () => {
    const res = await turnPOST(
      new Request(`${base}/api/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" }),
    );
    expect(res.status).toBe(400);
  });
});

describe("GET /api/tts", () => {
  it("204 when there is no Sarvam key", async () => {
    const res = await tts(NAME_QUESTION);
    expect(res.status).toBe(204);
  });

  it("404 for a line the engine never signed (no sig, wrong sig, sig of another line)", async () => {
    process.env.SARVAM_API_KEY = "k";
    const noSig = await ttsGET(new Request(`${base}/api/tts?text=${encodeURIComponent("open proxy please")}`));
    expect(noSig.status).toBe(404);
    expect((await tts("open proxy please", "x".repeat(43))).status).toBe(404);
    const exp = Date.now() + 60_000;
    expect((await tts("open proxy please", signLine(NAME_QUESTION, exp), exp)).status).toBe(404);
    expect(ttsStream).not.toHaveBeenCalled();
  });

  async function sessionTtsUrl(): Promise<URL> {
    const res = await sessionPOST(new Request(`${base}/api/session`, { method: "POST" }));
    return new URL((await res.json()).ttsUrl, base);
  }

  it("the session's ttsUrl is signed and accepted", async () => {
    process.env.SARVAM_API_KEY = "k";
    const url = await sessionTtsUrl();
    expect(url.searchParams.get("sig")).toBeTruthy();
    expect(url.searchParams.get("exp")).toMatch(/^\d+$/);
    vi.mocked(ttsStream).mockResolvedValueOnce(new Blob(["mp3"]).stream());
    const audio = await ttsGET(new Request(url));
    expect(audio.status).toBe(200);
  });

  it("an expired ttsUrl -> 404", async () => {
    process.env.SARVAM_API_KEY = "k";
    vi.useFakeTimers();
    try {
      const url = await sessionTtsUrl();
      vi.setSystemTime(Date.now() + 60 * 60 * 1000 + 1);
      const res = await ttsGET(new Request(url));
      expect(res.status).toBe(404);
      expect(ttsStream).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a tampered exp or sig -> 404; a missing or non-numeric exp -> 404", async () => {
    process.env.SARVAM_API_KEY = "k";
    const url = await sessionTtsUrl();
    const exp = url.searchParams.get("exp")!;
    const sig = url.searchParams.get("sig")!;
    const variant = (k: string, v: string | null) => {
      const u = new URL(url);
      if (v === null) u.searchParams.delete(k);
      else u.searchParams.set(k, v);
      return ttsGET(new Request(u));
    };
    expect((await variant("exp", String(Number(exp) + 1000))).status).toBe(404);
    expect((await variant("exp", String(Number(exp) + 365 * 24 * 3600 * 1000))).status).toBe(404);
    expect((await variant("exp", null)).status).toBe(404);
    expect((await variant("exp", "soon")).status).toBe(404);
    expect((await variant("exp", "1e20")).status).toBe(404);
    expect((await variant("sig", sig.slice(0, -2) + (sig.at(-2) === "A" ? "B" : "A") + sig.at(-1))).status).toBe(404);
    expect((await variant("sig", null)).status).toBe(404);
    expect(ttsStream).not.toHaveBeenCalled();
  });

  it("streams audio/mpeg for a signed line", async () => {
    process.env.SARVAM_API_KEY = "k";
    vi.mocked(ttsStream).mockResolvedValueOnce(new Blob(["mp3"]).stream());
    const res = await tts(NAME_QUESTION);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(await res.text()).toBe("mp3");
  });

  it("falls back to wav when streaming fails", async () => {
    process.env.SARVAM_API_KEY = "k";
    vi.mocked(ttsWav).mockResolvedValueOnce(new Uint8Array([1, 2, 3]));
    const res = await tts(NAME_QUESTION);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
  });

  it("502 when Sarvam fails entirely", async () => {
    process.env.SARVAM_API_KEY = "k";
    const res = await tts(NAME_QUESTION);
    expect(res.status).toBe(502);
  });
});

describe("POST /api/recap", () => {
  it("404 for an unknown or missing token", async () => {
    for (const t of ["nope", undefined, 42]) {
      const res = await recap(t);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "session_not_found" });
    }
  });

  it("400 for bad JSON", async () => {
    const res = await recapPOST(
      new Request(`${base}/api/recap`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" }),
    );
    expect(res.status).toBe(400);
  });

  it("returns the recap shape", async () => {
    const id = await newSession();
    const named = await jsonTurn({ sessionToken: id, text: "Aarav" });
    const res = await recap(named.body.sessionToken);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(
      ["childName", "englishWords", "flags", "spokenSeconds", "storyTitle", "targetHits"].sort(),
    );
    expect(body.childName).toBe("Aarav");
  });
});

describe("GET /api/status", () => {
  it("reports key status", async () => {
    process.env.GEMINI_API_KEY = "g";
    const res = await statusGET();
    expect(await res.json()).toEqual({ stt: "key not set", llm: "live", tts: "key not set" });
  });
});
