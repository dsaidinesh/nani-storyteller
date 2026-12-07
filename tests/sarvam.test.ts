import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fitTtsText, MAX_TTS_CHARS, transcribe, ttsLanguage, ttsStream, ttsWav } from "@/lib/services/sarvam";
import { serviceStatus } from "@/lib/services/status";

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
  it("reflects which keys are set: Sarvam (STT/TTS), OpenAI (Nani's brain), LiveKit (the call)", () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("LIVEKIT_URL", "");
    expect(serviceStatus()).toEqual({ stt: "live", llm: "key not set", tts: "live", livekit: "key not set" });
    vi.stubEnv("OPENAI_API_KEY", "o");
    vi.stubEnv("LIVEKIT_URL", "wss://x");
    vi.stubEnv("LIVEKIT_API_KEY", "k");
    vi.stubEnv("LIVEKIT_API_SECRET", "s");
    vi.stubEnv("SARVAM_API_KEY", "");
    expect(serviceStatus()).toEqual({ stt: "key not set", llm: "live", tts: "key not set", livekit: "live" });
    vi.unstubAllEnvs();
  });
});

describe("Telugu voice", () => {
  it("Telugu lines use the te-IN voice", () => {
    expect(ttsLanguage("te")).toBe("te-IN");
  });
});
