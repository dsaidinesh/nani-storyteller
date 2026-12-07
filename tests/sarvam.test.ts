import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fitTtsText, MAX_TTS_CHARS, transcribe, ttsLanguage, ttsStream, ttsWav } from "@/lib/services/sarvam";
import { serviceStatus } from "@/lib/services/status";
import { packLine, signLine, ttsPath, unpackLine, verifyLine } from "@/lib/story/voiced";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  process.env.SARVAM_API_KEY = "secret-key";
  delete process.env.NANI_TTS_VOICE;
  delete process.env.NANI_TTS_PACE;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SARVAM_API_KEY;
  delete process.env.GEMINI_API_KEY;
});

describe("transcribe", () => {
  it("returns null without a key and never calls fetch", async () => {
    delete process.env.SARVAM_API_KEY;
    expect(await transcribe(new Blob(["a"]), "audio/webm")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts multipart with codemix fields and the real mime type", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ transcript: " मेरा नाम Aarav " }));
    const t = await transcribe(new Blob(["a"]), "audio/ogg;codecs=opus");
    expect(t).toBe("मेरा नाम Aarav");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/speech-to-text");
    expect(init.headers["api-subscription-key"]).toBe("secret-key");
    const fd = init.body as FormData;
    expect(fd.get("model")).toBe("saaras:v4");
    expect(fd.get("mode")).toBe("codemix");
    expect(fd.get("language_code")).toBe("hi-IN");
    const file = fd.get("file") as File;
    // Sarvam 400s on MIME parameters, so they must be stripped.
    expect(file.type).toBe("audio/ogg");
    expect(file.name).toBe("child.ogg");
  });

  it("strips codec parameters from Chrome's MediaRecorder type (Sarvam 400s on them)", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ transcript: "नमस्ते" }));
    await transcribe(new Blob(["a"]), "audio/webm;codecs=opus");
    const file = (fetchMock.mock.calls[0][1].body as FormData).get("file") as File;
    expect(file.type).toBe("audio/webm");
    expect(file.name).toBe("child.webm");
  });

  it("returns null on http error or network failure", async () => {
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 500 }));
    expect(await transcribe(new Blob(["a"]), "audio/webm")).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect(await transcribe(new Blob(["a"]), "audio/webm")).toBeNull();
  });
});

describe("ttsStream", () => {
  it("posts to the stream endpoint with mp3 and Nani's voice settings", async () => {
    fetchMock.mockResolvedValueOnce(new Response("mp3bytes", { status: 200 }));
    const s = await ttsStream("नमस्ते");
    expect(s).not.toBeNull();
    expect(await new Response(s).text()).toBe("mp3bytes");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/text-to-speech/stream");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      text: "नमस्ते",
      language_code: "hi-IN",
      model: "bulbul:v3",
      speaker: "ritu",
      pace: 0.85,
      output_audio_codec: "mp3",
    });
  });

  it("honours NANI_TTS_VOICE / NANI_TTS_PACE", async () => {
    process.env.NANI_TTS_VOICE = "priya";
    process.env.NANI_TTS_PACE = "0.9";
    fetchMock.mockResolvedValueOnce(new Response("x"));
    await ttsStream("नमस्ते");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.speaker).toBe("priya");
    expect(body.pace).toBe(0.9);
  });

  it("speaks English lines with the en-IN voice, Hindi and Hinglish with hi-IN", async () => {
    for (const [lang, code] of [["en", "en-IN"], ["hi", "hi-IN"], ["mix", "hi-IN"]] as const) {
      fetchMock.mockResolvedValueOnce(new Response("x"));
      await ttsStream("Hello", lang);
      expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body).language_code).toBe(code);
      fetchMock.mockResolvedValueOnce(Response.json({ audios: ["UklGRg=="] }));
      await ttsWav("Hello", lang);
      expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body).target_language_code).toBe(code);
    }
    expect(ttsLanguage("en")).toBe("en-IN");
  });

  it("never sends more than Bulbul's 2,500 characters", async () => {
    const long = "This is one sentence. ".repeat(200);
    const fit = fitTtsText(long);
    expect(fit.length).toBeLessThanOrEqual(MAX_TTS_CHARS);
    expect(fit.endsWith(".")).toBe(true);
    expect(fitTtsText("short")).toBe("short");
    fetchMock.mockResolvedValueOnce(new Response("x"));
    await ttsStream(long, "en");
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body).text.length).toBeLessThanOrEqual(MAX_TTS_CHARS);
  });

  it("returns null without a key or on error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad", { status: 400 }));
    expect(await ttsStream("x")).toBeNull();
    delete process.env.SARVAM_API_KEY;
    expect(await ttsStream("x")).toBeNull();
  });
});

describe("ttsWav", () => {
  it("decodes the first base64 audio from the REST endpoint", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ audios: [Buffer.from("RIFF").toString("base64")] }));
    const bytes = await ttsWav("नमस्ते");
    expect(Buffer.from(bytes!).toString()).toBe("RIFF");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.sarvam.ai/text-to-speech");
    expect(JSON.parse(init.body)).toMatchObject({ target_language_code: "hi-IN", model: "bulbul:v3" });
  });
});

describe("serviceStatus", () => {
  it("reflects which keys are set", () => {
    expect(serviceStatus()).toEqual({ stt: "live", llm: "key not set", tts: "live" });
    process.env.GEMINI_API_KEY = "g";
    delete process.env.SARVAM_API_KEY;
    expect(serviceStatus()).toEqual({ stt: "key not set", llm: "live", tts: "key not set" });
  });
});

describe("voiced lines", () => {
  const line = "नानी की लाइन";
  const exp = () => Date.now() + 60_000;

  it("the signature binds the language too", () => {
    const e = exp();
    const sig = signLine(line, "hi", e);
    expect(verifyLine(line, "hi", sig, String(e))).toBe(true);
    expect(verifyLine(line, "mix", sig, String(e))).toBe(false);
    expect(verifyLine(line, "en", sig, String(e))).toBe(false);
    expect(verifyLine(line, null, sig, String(e))).toBe(false);
    expect(verifyLine(line, "fr", sig, String(e))).toBe(false);
  });

  it("packs a line for the URL and unpacks only valid input", () => {
    const long = "बहुत समय पहले की बात है। ".repeat(40);
    const z = packLine(long);
    expect(z.length).toBeLessThan(encodeURIComponent(long).length / 4);
    expect(unpackLine(z)).toBe(long);
    for (const bad of [null, "", "!!", "AAAA", "x".repeat(20000)]) expect(unpackLine(bad)).toBeNull();
    const path = ttsPath(long, "hi");
    const u = new URL(path, "http://x");
    expect(unpackLine(u.searchParams.get("z"))).toBe(long);
    expect(verifyLine(long, "hi", u.searchParams.get("sig"), u.searchParams.get("exp"))).toBe(true);
  });

  it("only a line's own signature verifies", () => {
    const e = exp();
    const sig = signLine(line, "hi", e);
    const es = String(e);
    expect(sig).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verifyLine(line, "hi", sig, es)).toBe(true);
    expect(verifyLine("something else", "hi", sig, es)).toBe(false);
    expect(verifyLine(line, "hi", sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A"), es)).toBe(false);
    expect(verifyLine(line, "hi", "", es)).toBe(false);
    expect(verifyLine(line, "hi", null, es)).toBe(false);
    expect(verifyLine("", "hi", signLine("", "hi", e), es)).toBe(false);
  });

  it("binds and enforces the expiry", () => {
    vi.useFakeTimers();
    try {
      const e = exp();
      const sig = signLine(line, "hi", e);
      expect(verifyLine(line, "hi", sig, String(e))).toBe(true);
      expect(verifyLine(line, "hi", sig, String(e + 1))).toBe(false); // tampered exp
      expect(verifyLine(line, "hi", sig, null)).toBe(false);
      expect(verifyLine(line, "hi", sig, "")).toBe(false);
      expect(verifyLine(line, "hi", sig, "abc")).toBe(false);
      expect(verifyLine(line, "hi", sig, `${e}.5`)).toBe(false);
      vi.setSystemTime(e + 1);
      expect(verifyLine(line, "hi", sig, String(e))).toBe(false); // expired
    } finally {
      vi.useRealTimers();
    }
  });

  it("is stateless: a signature stays valid on any instance with the same key", () => {
    const e = exp();
    const sig = signLine(line, "hi", e);
    expect(verifyLine(line, "hi", sig, String(e))).toBe(true);
    const saved = process.env.NANI_SESSION_SECRET;
    process.env.NANI_SESSION_SECRET = "another-deployment";
    try {
      expect(verifyLine(line, "hi", sig, String(e))).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.NANI_SESSION_SECRET;
      else process.env.NANI_SESSION_SECRET = saved;
    }
  });
});

describe("Telugu voice", () => {
  it("Telugu lines use the te-IN voice", () => {
    expect(ttsLanguage("te")).toBe("te-IN");
  });
});
