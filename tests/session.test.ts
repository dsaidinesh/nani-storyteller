import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createSession, sealSession, openSession, advance } from "@/lib/story/session";
import type { Theme, Session } from "@/lib/types";

const choices = [
  { id: "a", label: "बंदर", icon: "🐒", keywords: [] },
  { id: "b", label: "हाथी", icon: "🐘", keywords: [] },
];
const mk = (id: string): Theme["steps"][number] => ({
  id, goal: "g", maxTurns: 2, choices, scripted: [], reask: "r",
});
const theme: Theme = {
  id: "t", title: { hi: "t", en: "t" }, icon: "x", keywords: [], targetWords: [], moral: "m",
  steps: [mk("s0"), mk("s1"), mk("ending")],
};
const storySession = (over: Partial<Session> = {}): Session => ({
  ...createSession(), phase: "story", ...over,
});

describe("session", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("createSession starts at name/0", () => {
    const s = createSession();
    expect(s.phase).toBe("name");
    expect(s.stepIndex).toBe(0);
  });

  it("heard turns count; reaching maxTurns advances", () => {
    let s = storySession();
    s = advance(s, theme, { heard: true, stepDone: false });
    expect(s.turnInStep).toBe(1);
    expect(s.stepIndex).toBe(0);
    s = advance(s, theme, { heard: true, stepDone: false });
    expect(s.stepIndex).toBe(1);
    expect(s.turnInStep).toBe(0);
  });

  it("is pure", () => {
    const s = storySession();
    advance(s, theme, { heard: true, stepDone: true });
    expect(s.stepIndex).toBe(0);
  });

  it("stepDone advances immediately", () => {
    const s = advance(storySession(), theme, { heard: true, stepDone: true });
    expect(s.stepIndex).toBe(1);
  });

  it("past ending -> done", () => {
    const s = advance(storySession({ stepIndex: 2 }), theme, { heard: true, stepDone: true });
    expect(s.phase).toBe("done");
  });

  it("misses count no turn; 2 misses fills slot and advances", () => {
    let s = storySession();
    s = advance(s, theme, { heard: false, stepDone: false });
    expect(s.misses).toBe(1);
    expect(s.turnInStep).toBe(0);
    s = advance(s, theme, { heard: false, stepDone: false });
    expect(s.stepIndex).toBe(1);
    expect(s.misses).toBe(0);
    expect(s.slots["s0"]).toBe("बंदर");
  });

  it("non-story phase unchanged", () => {
    const s = createSession();
    expect(advance(s, theme, { heard: true, stepDone: true })).toEqual(s);
  });

  it("tokens older than 60 minutes no longer open", () => {
    const token = sealSession(createSession());
    expect(openSession(token)).toBeDefined();
    vi.setSystemTime(Date.now() + 59 * 60 * 1000);
    expect(openSession(token)).toBeDefined();
    vi.setSystemTime(Date.now() + 2 * 60 * 1000);
    expect(openSession(token)).toBeUndefined();
  });

  it("keeps no timers or module state", () => {
    expect(vi.getTimerCount()).toBe(0);
    createSession();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("session tokens", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it("round-trips the whole session", () => {
    const s = storySession({ childName: "Aarav", slots: { heroName: "गज्जू" }, history: [{ who: "nani", text: "नमस्ते" }] });
    expect(openSession(sealSession(s))).toEqual(s);
  });

  it("is opaque: the client can't read the child's words", () => {
    const token = sealSession(storySession({ childName: "Aarav", childTranscripts: ["मेरा नाम Aarav है"] }));
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    const raw = Buffer.from(token, "base64url").toString("latin1");
    expect(raw).not.toContain("Aarav");
  });

  it("every byte is authenticated: any single flipped bit fails", () => {
    const raw = Buffer.from(sealSession(createSession()), "base64url");
    for (const i of [0, 1, 12, 13, 28, 29, raw.length - 1]) {
      const bad = Buffer.from(raw);
      bad[i] ^= 1;
      expect(openSession(bad.toString("base64url"))).toBeUndefined();
    }
  });

  it("rejects garbage, empty, non-string and oversized input", () => {
    for (const t of ["", "nope", "AAAA", "%%%", 42, null, undefined, {}, "A".repeat(60 * 1024)]) {
      expect(openSession(t)).toBeUndefined();
    }
  });

  it("a token sealed under another key does not open", () => {
    process.env.NANI_SESSION_SECRET = "one";
    const token = sealSession(createSession());
    expect(openSession(token)).toBeDefined();
    process.env.NANI_SESSION_SECRET = "two";
    expect(openSession(token)).toBeUndefined();
  });

  it("without NANI_SESSION_SECRET the key is derived from the API keys (stable across instances)", () => {
    delete process.env.NANI_SESSION_SECRET;
    process.env.GEMINI_API_KEY = "g";
    const token = sealSession(createSession());
    expect(openSession(token)).toBeDefined();
    process.env.GEMINI_API_KEY = "other";
    expect(openSession(token)).toBeUndefined();
  });

  it("stays under 16 KB even with incompressible long lines at the caps", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    // Random Devanagari letters and spaces: far less compressible than real speech.
    const noise = (n: number) =>
      Array.from({ length: n }, () => (rnd() < 0.15 ? " " : String.fromCharCode(0x0905 + Math.floor(rnd() * 0x34)))).join("");
    const s = storySession({
      history: Array.from({ length: 12 }, (_, i) => ({ who: i % 2 ? ("child" as const) : ("nani" as const), text: noise(150) })),
      childTranscripts: Array.from({ length: 20 }, () => noise(120)),
    });
    const token = sealSession(s);
    console.log(`token at the caps with noise: ${token.length} chars`);
    expect(token.length).toBeLessThan(16 * 1024);
  });

  it("caps history, transcripts and flags to keep tokens small", () => {
    const s = storySession({
      history: Array.from({ length: 40 }, (_, i) => ({ who: "nani" as const, text: `line ${i}` })),
      childTranscripts: Array.from({ length: 40 }, (_, i) => `said ${i}`),
      flags: Array.from({ length: 9 }, (_, i) => ({ kind: "disclosure" as const, words: `w${i}` })),
    });
    const out = openSession(sealSession(s))!;
    expect(out.history.length).toBe(12);
    expect(out.history.at(-1)!.text).toBe("line 39");
    expect(out.childTranscripts.length).toBe(20);
    expect(out.childTranscripts.at(-1)).toBe("said 39");
    expect(out.flags.length).toBe(5);
  });

  it("keeps the first disclosure flag plus the newest 4", () => {
    const flags = Array.from({ length: 7 }, (_, i) => ({ kind: "disclosure" as const, words: `w${i}` }));
    const out = openSession(sealSession(storySession({ flags })))!;
    expect(out.flags.map((f) => f.words)).toEqual(["w0", "w3", "w4", "w5", "w6"]);
    const few = flags.slice(0, 3);
    expect(openSession(sealSession(storySession({ flags: few })))!.flags).toEqual(few);
  });

  it("a malformed session inside a valid token opens as undefined", () => {
    const bad: Partial<Session>[] = [
      { phase: "hacked" as Session["phase"] },
      { stepIndex: "1" as unknown as number },
      { history: [{ who: "nani", text: 5 as unknown as string }] },
      { history: [{ who: "admin" as "nani", text: "x" }] },
      { history: [null as unknown as Session["history"][number]] },
      { childTranscripts: [7 as unknown as string] },
      { slots: null as unknown as Session["slots"] },
    ];
    for (const over of bad) expect(openSession(sealSession(storySession(over)))).toBeUndefined();
    expect(openSession(sealSession(storySession()))).toBeDefined();
  });
});
