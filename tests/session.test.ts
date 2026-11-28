import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createCipheriv, randomBytes } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { createSession, sealSession, openSession } from "@/lib/story/session";
import { MAX_OLD_LINE_CHARS, TOKEN_VERSION } from "@/lib/story/sessionToken";
import { subkey } from "@/lib/story/secret";
import type { Session } from "@/lib/types";

const storySession = (over: Partial<Session> = {}): Session => ({
  ...createSession(), phase: "story", storyId: "clever-crow", segmentIndex: 2, ...over,
});

describe("session", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("createSession starts at the name, in English, with nothing counted", () => {
    const s = createSession();
    expect(s.phase).toBe("name");
    expect(s.lang).toBe("en");
    expect(s.segmentIndex).toBe(0);
    expect(s).toMatchObject({ pauseSilences: 0, answered: 0, pausesAsked: 0, answers: [] });
    expect(s.storyId).toBeUndefined();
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
    const s = storySession({ childName: "Aarav", lang: "mix", answered: 1, pausesAsked: 2, answers: ["stones"], history: [{ who: "nani", text: "नमस्ते" }] });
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

  it("keeps the newest line whole but cuts older long lines (prompt context only)", () => {
    const long = "x".repeat(900);
    const s = storySession({ history: [{ who: "nani", text: long }, { who: "child", text: "hi" }, { who: "nani", text: long }] });
    const out = openSession(sealSession(s))!;
    expect(out.history[0].text.length).toBe(MAX_OLD_LINE_CHARS);
    expect(out.history[2].text).toBe(long);
  });

  it("caps the recap answers to the newest 5", () => {
    const out = openSession(sealSession(storySession({ answers: Array.from({ length: 9 }, (_, i) => `a${i}`) })))!;
    expect(out.answers).toEqual(["a4", "a5", "a6", "a7", "a8"]);
  });

  it("a token from the old (version 1) format does not open", () => {
    expect(TOKEN_VERSION).toBe(2);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", subkey("session"), iv);
    cipher.setAAD(Buffer.from("nani-session-v1"));
    const body = Buffer.concat([cipher.update(deflateRawSync(Buffer.from(JSON.stringify(createSession())))), cipher.final()]);
    const v1 = Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), body]).toString("base64url");
    expect(openSession(v1)).toBeUndefined();
  });

  it("a malformed session inside a valid token opens as undefined", () => {
    const bad: Partial<Session>[] = [
      { phase: "hacked" as Session["phase"] },
      { segmentIndex: "1" as unknown as number },
      { lang: "fr" as Session["lang"] },
      { pauseSilences: undefined as unknown as number },
      { answers: [3 as unknown as string] },
      { storyId: 5 as unknown as string },
      { history: [{ who: "nani", text: 5 as unknown as string }] },
      { history: [{ who: "admin" as "nani", text: "x" }] },
      { history: [null as unknown as Session["history"][number]] },
      { childTranscripts: [7 as unknown as string] },
      { answered: null as unknown as number },
    ];
    for (const over of bad) expect(openSession(sealSession(storySession(over)))).toBeUndefined();
    expect(openSession(sealSession(storySession()))).toBeDefined();
  });
});
