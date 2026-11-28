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
import { GET as recapGET } from "@/app/api/recap/route";
import { GET as statusGET } from "@/app/api/status/route";
import { NAME_QUESTION } from "@/lib/story/engine";

const base = "http://localhost";
const json = (url: string, body: unknown) =>
  new Request(`${base}${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

async function newSession(): Promise<string> {
  const res = await sessionPOST(new Request(`${base}/api/session`, { method: "POST" }));
  return (await res.json()).sessionId;
}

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
  });
});

describe("POST /api/turn", () => {
  it("unknown session -> 404 session_not_found", async () => {
    const res = await turnPOST(json("/api/turn", { sessionId: "nope", text: "hi" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "session_not_found" });
  });

  it("accepts JSON text", async () => {
    const id = await newSession();
    const res = await turnPOST(json("/api/turn", { sessionId: id, text: "मेरा नाम Aarav है" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.phase).toBe("pickTheme");
    expect(body.naniLine).toContain("Aarav");
  });

  it("accepts JSON choiceId", async () => {
    const id = await newSession();
    await turnPOST(json("/api/turn", { sessionId: id, text: "Aarav" }));
    const res = await turnPOST(json("/api/turn", { sessionId: id, choiceId: "elephant-river" }));
    const body = await res.json();
    expect(body.phase).toBe("story");
    expect(body.stepId).toBe("opening");
  });

  it("accepts multipart audio", async () => {
    const id = await newSession();
    const fd = new FormData();
    fd.set("sessionId", id);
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
      headers: { "content-type": "multipart/form-data; boundary=x", "content-length": String(11 * 1024 * 1024) },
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

  it("JSON over 16 KB -> 413", async () => {
    const id = await newSession();
    const res = await turnPOST(json("/api/turn", { sessionId: id, text: "a".repeat(17 * 1024) }));
    expect(res.status).toBe(413);
  });

  it("multipart text is capped at 1000 characters", async () => {
    const id = await newSession();
    const fd = new FormData();
    fd.set("sessionId", id);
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
    const res = await ttsGET(new Request(`${base}/api/tts?text=${encodeURIComponent(NAME_QUESTION)}`));
    expect(res.status).toBe(204);
  });

  it("404 for a line the engine never produced", async () => {
    process.env.SARVAM_API_KEY = "k";
    const res = await ttsGET(new Request(`${base}/api/tts?text=${encodeURIComponent("open proxy please")}`));
    expect(res.status).toBe(404);
    expect(ttsStream).not.toHaveBeenCalled();
  });

  it("streams audio/mpeg for a remembered line", async () => {
    process.env.SARVAM_API_KEY = "k";
    await newSession(); // remembers NAME_QUESTION
    vi.mocked(ttsStream).mockResolvedValueOnce(new Blob(["mp3"]).stream());
    const res = await ttsGET(new Request(`${base}/api/tts?text=${encodeURIComponent(NAME_QUESTION)}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(await res.text()).toBe("mp3");
  });

  it("falls back to wav when streaming fails", async () => {
    process.env.SARVAM_API_KEY = "k";
    await newSession();
    vi.mocked(ttsWav).mockResolvedValueOnce(new Uint8Array([1, 2, 3]));
    const res = await ttsGET(new Request(`${base}/api/tts?text=${encodeURIComponent(NAME_QUESTION)}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
  });

  it("502 when Sarvam fails entirely", async () => {
    process.env.SARVAM_API_KEY = "k";
    await newSession();
    const res = await ttsGET(new Request(`${base}/api/tts?text=${encodeURIComponent(NAME_QUESTION)}`));
    expect(res.status).toBe(502);
  });
});

describe("GET /api/recap", () => {
  it("404 for unknown session", async () => {
    const res = await recapGET(new Request(`${base}/api/recap?sessionId=nope`));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "session_not_found" });
  });

  it("returns the recap shape", async () => {
    const id = await newSession();
    await turnPOST(json("/api/turn", { sessionId: id, text: "Aarav" }));
    const res = await recapGET(new Request(`${base}/api/recap?sessionId=${id}`));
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
