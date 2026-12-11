import { describe, expect, it, vi } from "vitest";
import { liveConfig, liveEngine } from "../agent/config";
import { createLifecycle } from "../agent/lifecycle";
import { liveBackendInstructions, liveVoiceInstructions } from "../agent/live";
import { agentName } from "@/lib/live/protocol";
import type { Recap } from "@/lib/types";

const cards = [
  { id: "crow", title: "The Thirsty Crow", emoji: "🐦", summary: "A crow finds a clever way to drink.", minutes: 5 },
  { id: "lion", title: "The Lion and the Mouse", emoji: "🦁", summary: "A tiny mouse helps a big lion.", minutes: 6 },
];

describe("GPT-Live switch", () => {
  it("is off unless NANI_ENGINE=live", () => {
    expect(liveEngine({})).toBe(false);
    expect(liveEngine({ NANI_ENGINE: "pipeline" })).toBe(false);
    expect(liveEngine({ NANI_ENGINE: "live" })).toBe(true);
  });

  it("defaults to gpt-live-1.1 with marin and the pipeline's LLM as backend", () => {
    expect(liveConfig({})).toEqual({ model: "gpt-live-1.1", voice: "marin", backend: "gpt-6-luna", effort: "low" });
    expect(liveConfig({ NANI_LIVE_EFFORT: "none" }).effort).toBe("none");
    expect(liveConfig({ NANI_LIVE_EFFORT: "high" }).effort).toBe("low");
  });

  it("takes a custom voice id as { id } and a named voice as a string", () => {
    expect(liveConfig({ NANI_LIVE_VOICE: "voice_abc123" }).voice).toEqual({ id: "voice_abc123" });
    expect(liveConfig({ NANI_LIVE_VOICE: "cedar" }).voice).toBe("cedar");
    expect(liveConfig({ NANI_LIVE_MODEL: "gpt-live-1", NANI_LIVE_BACKEND: "gpt-6-sol" })).toMatchObject({
      model: "gpt-live-1",
      backend: "gpt-6-sol",
    });
  });

  it("agent name: nani unless NANI_AGENT_NAME says otherwise", () => {
    expect(agentName({})).toBe("nani");
    expect(agentName({ NANI_AGENT_NAME: " nani-live " })).toBe("nani-live");
  });
});

describe("GPT-Live instructions", () => {
  const base = { lang: "en" as const, age: 9, priorities: ["calm" as const], offered: cards };

  it("greets by the parent's name without asking, and lists tonight's stories", () => {
    const s = liveVoiceInstructions({ ...base, childName: "Aarav" });
    expect(s).toContain("greet Aarav warmly by name");
    expect(s).toContain("don't ask");
    expect(s).toContain("The Thirsty Crow: A crow finds a clever way to drink.");
    expect(s).toContain("Indian English accent");
  });

  it("asks the name when the parent gave none", () => {
    expect(liveVoiceInstructions(base)).toContain("ask their name");
  });

  it("the voice never sees tool names; the backend gets all of them", () => {
    const voice = liveVoiceInstructions(base);
    const backend = liveBackendInstructions("en");
    for (const tool of ["start_story", "next_part", "note_answer", "show_choices", "set_child_name", "end_session", "list_stories"]) {
      expect(voice).not.toContain(tool);
      expect(backend).toContain(tool);
    }
  });

  it("the helper knows tonight's stories in order, with ids, so a pick goes straight to start_story", () => {
    const backend = liveBackendInstructions("en", cards);
    expect(backend).toContain("1. The Thirsty Crow (id crow)");
    expect(backend).toContain("2. The Lion and the Mouse (id lion)");
    expect(backend).toContain("no list_stories first");
    expect(liveBackendInstructions("en")).not.toContain("Stories offered tonight");
  });
});

describe("disclosure line on GPT-Live", () => {
  it("speaks the fixed line through sayLine (GPT-Live has no TTS for session.say)", async () => {
    const sayLine = vi.fn(() => ({ waitForPlayout: () => Promise.resolve() }));
    const lc = createLifecycle({
      session: {
        generateReply: vi.fn(() => ({ waitForPlayout: () => Promise.resolve() })),
        interrupt: () => ({ await: Promise.resolve() }),
        shutdown: vi.fn(),
      },
      ui: async () => undefined,
      recap: () => ({}) as Recap,
      flag: vi.fn(),
      lastFlag: () => ({ kind: "disclosure", words: "x", at: 0 }),
      childSaid: vi.fn(),
      pastHardStop: () => false,
      disclosureText: "Please tell a grown-up you trust.",
      sayLine,
      leave: vi.fn().mockResolvedValue(undefined),
      awayMs: 25_000,
      clockMs: 15_000,
    });
    await lc.disclose("he hits me");
    expect(sayLine).toHaveBeenCalledWith("Please tell a grown-up you trust.");
  });
});
