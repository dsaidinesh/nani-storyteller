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

describe("Nani progress", () => {
  it("estimates stream length from text: slower for Devanagari", async () => {
    const { estimateSeconds } = await load();
    expect(estimateSeconds("a".repeat(140))).toBeCloseTo(10);
    expect(estimateSeconds("क".repeat(110))).toBeCloseTo(10);
    expect(estimateSeconds("")).toBe(1);
  });

  it("uses the real duration once finite, the estimate while it is Infinity", async () => {
    const { audioFraction } = await load();
    const text = "a".repeat(140); // ~10s estimated
    expect(audioFraction(0, Infinity, text)).toBe(0);
    expect(audioFraction(5, Infinity, text)).toBeCloseTo(0.5);
    expect(audioFraction(30, Infinity, text)).toBe(0.99); // estimate ran short: hold
    expect(audioFraction(5, 20, text)).toBeCloseTo(0.25);
    expect(audioFraction(5, Number.NaN, text)).toBeCloseTo(0.5);
    expect(audioFraction(25, 20, text)).toBe(1);
  });

  it("emits 0, audio-clock ticks, then 1; unsubscribe stops it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const { speakNani, onNaniProgress } = await load();
    const seen: unknown[] = [];
    const off = onNaniProgress((p) => seen.push(p));
    const p = speakNani("a".repeat(140), "/tts/1");
    await flush();
    const el = FakeAudio.instances[0] as FakeAudio & { duration: number };
    el.duration = Infinity;
    el.startPlaying();
    el.currentTime = 5;
    vi.advanceTimersByTime(130);
    el.finish();
    await p;
    expect(seen[0]).toEqual({ fraction: 0 });
    expect((seen[1] as { fraction: number }).fraction).toBeCloseTo(0.5);
    expect(seen[seen.length - 1]).toEqual({ fraction: 1 });
    expect(vi.getTimerCount()).toBe(0); // ticker cleared on settle
    off();
    const n = seen.length;
    await speakNani("no tts", null);
    expect(seen.length).toBe(n);
  });
});

describe("playClip (parent's narrator sample)", () => {
  beforeEach(() => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:sample");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("primeAudio then playClip uses the one primed element", async () => {
    const { primeAudio, playClip } = await load();
    primeAudio();
    expect(FakeAudio.instances).toHaveLength(1);
    const p = playClip(new Blob(["x"]));
    await flush();
    const el = FakeAudio.instances[0];
    expect(FakeAudio.instances).toHaveLength(1);
    expect(el.src).toBe("blob:sample");
    el.startPlaying();
    el.finish();
    await expect(p).resolves.toBe(true);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:sample");
  });

  it("a clip that never starts fails after the start timeout", async () => {
    const { playClip } = await load();
    const p = playClip(new Blob(["x"]));
    await flush();
    vi.advanceTimersByTime(8000);
    await expect(p).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a clip whose end never fires settles as played at the cap", async () => {
    const { playClip } = await load();
    let out: boolean | null = null;
    void playClip(new Blob(["x"])).then((v) => (out = v));
    await flush();
    FakeAudio.instances[0].startPlaying();
    vi.advanceTimersByTime(19_999);
    await flush();
    expect(out).toBeNull();
    vi.advanceTimersByTime(1);
    await flush();
    expect(out).toBe(true);
    expect(FakeAudio.instances[0].src).toBe("");
  });

  it("a blocked play() (no gesture) fails at once", async () => {
    const { primeAudio, playClip } = await load();
    primeAudio();
    FakeAudio.instances[0].play = () => Promise.reject(new Error("NotAllowedError"));
    await expect(playClip(new Blob(["x"]))).resolves.toBe(false);
  });
});
