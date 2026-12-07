import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/services/sarvam", () => ({
  ttsStream: vi.fn(),
  ttsWav: vi.fn(),
}));

import { ttsStream, ttsWav } from "@/lib/services/sarvam";
import { SAMPLE_LINES } from "@/lib/parent/strings";

const stream = (bytes: number[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new Uint8Array(bytes));
      c.close();
    },
  });

/** A fresh route module each test, so its in-memory clip cache starts empty. */
async function route() {
  vi.resetModules();
  return (await import("@/app/api/tts-sample/route")).GET;
}
const req = (q: string) => new Request(`http://localhost/api/tts-sample${q}`);

beforeEach(() => {
  vi.mocked(ttsStream).mockReset().mockImplementation(async () => stream([1, 2, 3]));
  vi.mocked(ttsWav).mockReset().mockResolvedValue(null);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/tts-sample", () => {
  it("rejects anything but en / hi / te", async () => {
    const GET = await route();
    expect((await GET(req("?lang=ta"))).status).toBe(400);
    expect((await GET(req(""))).status).toBe(400);
  });

  it("204 without a Sarvam key (client uses the browser voice)", async () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    const GET = await route();
    expect((await GET(req("?lang=en"))).status).toBe(204);
    expect(ttsStream).not.toHaveBeenCalled();
  });

  it("voices only the fixed sample line, with a public cache header", async () => {
    vi.stubEnv("SARVAM_API_KEY", "k");
    const GET = await route();
    const res = await GET(req("?lang=hi&text=anything"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(ttsStream).toHaveBeenCalledWith(SAMPLE_LINES.hi, "hi");
  });

  it("cache hit: Sarvam is called once per language for repeated requests", async () => {
    vi.stubEnv("SARVAM_API_KEY", "k");
    const GET = await route();
    const [a, b] = await Promise.all([GET(req("?lang=en")), GET(req("?lang=en"))]);
    const c = await GET(req("?lang=en"));
    for (const r of [a, b, c]) expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(ttsStream).toHaveBeenCalledTimes(1);
    await GET(req("?lang=hi"));
    expect(ttsStream).toHaveBeenCalledTimes(2);
  });

  it("falls back to WAV when streaming gives nothing (or throws)", async () => {
    vi.stubEnv("SARVAM_API_KEY", "k");
    vi.mocked(ttsStream).mockRejectedValueOnce(new Error("boom"));
    vi.mocked(ttsWav).mockResolvedValue(new Uint8Array([9, 9]));
    const GET = await route();
    const res = await GET(req("?lang=en"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([9, 9]);
  });

  it("502 when Sarvam fails both ways; the failure is kept ~60 s per language, then retried", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.stubEnv("SARVAM_API_KEY", "k");
      vi.mocked(ttsStream).mockRejectedValue(new Error("429"));
      vi.mocked(ttsWav).mockRejectedValue(new Error("429"));
      const GET = await route();
      expect((await GET(req("?lang=en"))).status).toBe(502);
      expect(ttsStream).toHaveBeenCalledTimes(1);

      // Within the minute: no new call to Sarvam, still 502.
      vi.mocked(ttsStream).mockImplementation(async () => stream([4]));
      vi.advanceTimersByTime(59_000);
      expect((await GET(req("?lang=en"))).status).toBe(502);
      expect(ttsStream).toHaveBeenCalledTimes(1);
      // The other language has its own entry.
      expect((await GET(req("?lang=hi"))).status).toBe(200);
      expect(ttsStream).toHaveBeenCalledTimes(2);

      // After it: tried again, and the success is kept.
      vi.advanceTimersByTime(1_000);
      const again = await GET(req("?lang=en"));
      expect(again.status).toBe(200);
      expect(ttsStream).toHaveBeenCalledTimes(3);
      vi.advanceTimersByTime(10 * 60_000);
      expect((await GET(req("?lang=en"))).status).toBe(200);
      expect(ttsStream).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GET /api/tts-sample Telugu", () => {
  it("voices the Telugu sample line in Telugu", async () => {
    vi.stubEnv("SARVAM_API_KEY", "k");
    const GET = await route();
    const res = await GET(req("?lang=te"));
    expect(res.status).toBe(200);
    expect(ttsStream).toHaveBeenCalledWith(SAMPLE_LINES.te, "te");
  });
});
