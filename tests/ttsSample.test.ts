import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/services/sarvam", () => ({
  ttsStream: vi.fn(async () => new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array([1, 2])), c.close()) })),
  ttsWav: vi.fn(async () => null),
}));

import { ttsStream } from "@/lib/services/sarvam";
import { GET } from "@/app/api/tts-sample/route";
import { SAMPLE_LINES } from "@/lib/parent/strings";

const get = (q: string) => GET(new Request(`http://localhost/api/tts-sample${q}`));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/tts-sample", () => {
  it("rejects anything but en / hi", async () => {
    expect((await get("?lang=te")).status).toBe(400);
    expect((await get("")).status).toBe(400);
  });
  it("204 without a Sarvam key (client uses the browser voice)", async () => {
    vi.stubEnv("SARVAM_API_KEY", "");
    expect((await get("?lang=en")).status).toBe(204);
  });
  it("voices only the fixed sample line", async () => {
    vi.stubEnv("SARVAM_API_KEY", "k");
    const res = await get("?lang=hi&text=anything");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(ttsStream).toHaveBeenCalledWith(SAMPLE_LINES.hi, "hi");
  });
});
