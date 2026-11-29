import { afterEach, describe, expect, it, vi } from "vitest";
import { browserSpeak } from "@/lib/client/speech";

type Utter = { text: string; onstart?: () => void; onend?: () => void; onerror?: () => void };

/** A fake speechSynthesis whose voice ends, fails, or never answers. */
function install(outcome: "end" | "error" | "silent", voices: { lang: string }[] = [{ lang: "hi-IN" }]) {
  const speak = vi.fn((u: Utter) => {
    if (outcome === "end") setTimeout(() => (u.onstart?.(), u.onend?.()), 5);
    if (outcome === "error") setTimeout(() => u.onerror?.(), 5);
  });
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    lang = "";
    rate = 1;
    voice: unknown;
    constructor(public text: string) {}
  });
  vi.stubGlobal("window", {
    speechSynthesis: { speak, cancel: vi.fn(), getVoices: () => voices },
    setTimeout,
    clearTimeout,
  });
  return speak;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("browserSpeak result", () => {
  it("true when the voice finishes", async () => {
    install("end");
    await expect(browserSpeak("नमस्ते", "hi-IN")).resolves.toBe(true);
  });
  it("false when the utterance errors", async () => {
    install("error");
    await expect(browserSpeak("नमस्ते", "hi-IN")).resolves.toBe(false);
  });
  it("false when there is no speech synthesis", async () => {
    vi.stubGlobal("window", {});
    await expect(browserSpeak("hello", "en-IN")).resolves.toBe(false);
  });
  it("requireVoice: no voice for the language → false, nothing spoken", async () => {
    const speak = install("end", [{ lang: "en-US" }]);
    await expect(browserSpeak("नमस्ते", "hi-IN", { requireVoice: true })).resolves.toBe(false);
    expect(speak).not.toHaveBeenCalled();
  });
  it("without requireVoice the default voice still speaks (child screen behaviour)", async () => {
    const speak = install("end", []);
    await expect(browserSpeak("नमस्ते", "hi-IN")).resolves.toBe(true);
    expect(speak).toHaveBeenCalledTimes(1);
  });
  it("a timeout with no start counts as not spoken", async () => {
    vi.useFakeTimers();
    install("silent");
    const p = browserSpeak("hi", "en-IN");
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(p).resolves.toBe(false);
  });
  it("nothing to say → true", async () => {
    install("end");
    await expect(browserSpeak("  ", "en-IN")).resolves.toBe(true);
  });
});
