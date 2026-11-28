import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createSession, getSession, saveSession, advance } from "@/lib/story/session";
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

  it("evicts sessions older than 60 minutes", () => {
    const s = createSession();
    saveSession(s);
    expect(getSession(s.id)).toBeDefined();
    vi.setSystemTime(Date.now() + 61 * 60 * 1000);
    expect(getSession(s.id)).toBeUndefined();
  });

  it("a 10-minute interval sweep purges expired sessions without any access", async () => {
    vi.resetModules();
    const mod = await import("@/lib/story/session");
    mod.createSession();
    const del = vi.spyOn(Map.prototype, "delete");
    vi.advanceTimersByTime(70 * 60 * 1000);
    expect(del).toHaveBeenCalledTimes(1);
    del.mockRestore();
  });
});
