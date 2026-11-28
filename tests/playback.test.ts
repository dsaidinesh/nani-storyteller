import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Minimal stand-in for HTMLAudioElement: enough for playback.ts in node.
class FakeAudio {
  static instances: FakeAudio[] = [];
  src = "";
  currentTime = 0;
  paused = true;
  resets = 0;
  onerror: (() => void) | null = null;
  onended: (() => void) | null = null;
  onplaying: (() => void) | null = null;
  constructor() {
    FakeAudio.instances.push(this);
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
  load() {
    this.resets++;
  }
  // Test helpers
  startPlaying() {
    this.currentTime = 0.1;
    this.onplaying?.();
  }
  finish() {
    this.onended?.();
  }
}

async function load() {
  vi.resetModules();
  return import("@/lib/client/playback");
}

const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  FakeAudio.instances = [];
  vi.stubGlobal("Audio", FakeAudio);
  // No speechSynthesis on this window: browserSpeak resolves at once.
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("speakNani / stopNani", () => {
  it("resolves true when the stream ends", async () => {
    const { speakNani } = await load();
    const p = speakNani("line", "/tts/1");
    await flush();
    const el = FakeAudio.instances[0];
    expect(el.src).toBe("/tts/1");
    el.startPlaying();
    el.finish();
    await expect(p).resolves.toBe(true);
    expect(el.src).toBe("");
  });

  it("stopNani settles an in-flight line at once and clears its timers", async () => {
    const { speakNani, stopNani } = await load();
    let settled: boolean | null = null;
    void speakNani("old", "/tts/old").then((v) => (settled = v));
    await flush();
    FakeAudio.instances[0].startPlaying(); // arms the 60s cap
    stopNani();
    await flush();
    expect(settled).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a stopped line's stale timers can't cut off the next line", async () => {
    const { speakNani, stopNani } = await load();
    void speakNani("old", "/tts/old");
    await flush();
    const el = FakeAudio.instances[0];
    // Old line never starts: its 8s start-timeout is armed when it's stopped.
    stopNani();

    let newer: boolean | null = null;
    void speakNani("new", "/tts/new").then((v) => (newer = v));
    await flush();
    el.startPlaying();
    const resetsBefore = el.resets;

    // Well past the old line's 8s start timeout; the new line has its own 60s cap.
    vi.advanceTimersByTime(30_000);
    await flush();
    expect(el.src).toBe("/tts/new");
    expect(el.resets).toBe(resetsBefore);
    expect(newer).toBeNull();

    el.finish();
    await flush();
    expect(newer).toBe(true);
  });

  it("a stopped line does not fall through to the browser voice", async () => {
    const { speakNani, stopNani } = await load();
    // Same module registry as the playback.ts just loaded.
    const speech = await import("@/lib/client/speech");
    const spy = vi.spyOn(speech, "browserSpeak");
    await speakNani("no tts", null);
    expect(spy).toHaveBeenCalledTimes(1); // the spy really sees playback's calls
    spy.mockClear();
    const p = speakNani("old", "/tts/old");
    await flush();
    stopNani();
    await expect(p).resolves.toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
});
