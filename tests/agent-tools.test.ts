import { describe, it, expect, vi } from "vitest";
import { llm } from "@livekit/agents";
import { loadLibrary } from "@/lib/library";
import { StoryState } from "../agent/state";
import { makeTools } from "../agent/tools";
import { jobLoad, sessionConfig } from "../agent/config";
import type { UiMsg } from "@/lib/live/protocol";
import type { ParentSettings } from "@/lib/types";

const lib = loadLibrary();
const settings = (over: Partial<ParentSettings> = {}): ParentSettings => ({
  mainLang: "en",
  alsoFine: [],
  age: 8,
  ageBand: "8-9",
  priorities: ["values"],
  lengthMin: 10,
  ...over,
});

function setup(over: Partial<ParentSettings> = {}, waitForPlayout = () => Promise.resolve()) {
  const state = new StoryState(lib, settings(over));
  const ui: UiMsg[] = [];
  const end = vi.fn().mockResolvedValue(undefined);
  const tools = makeTools(state, (m) => ui.push(m), end);
  // A tool's execute as the agent calls it (only end_session uses the run context: to wait for playout).
  const call = (name: keyof typeof tools, args: Record<string, unknown> = {}) =>
    (tools[name] as unknown as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute(args, {
      ctx: { waitForPlayout },
      toolCallId: "t",
      abortSignal: new AbortController().signal,
    });
  return { state, ui, end, call };
}

describe("sessionConfig", () => {
  it("Telugu: te-IN codemix STT, Telugu voice, VAD endpointing (no turn detector)", () => {
    const c = sessionConfig(settings({ mainLang: "te" }));
    expect(c.stt).toMatchObject({ languageCode: "te-IN", mode: "codemix" });
    expect(c.tts).toMatchObject({ targetLanguageCode: "te-IN", model: "bulbul:v3" });
    expect(c.turnDetector).toBe(false);
    expect(c.endpointing.minDelay).toBeGreaterThanOrEqual(700);
  });

  it("Hindi: codemix and the turn detector; English: transcribe", () => {
    const hi = sessionConfig(settings({ mainLang: "hi" }));
    expect(hi.stt).toMatchObject({ languageCode: "hi-IN", mode: "codemix" });
    expect(hi.turnDetector).toBe(true);
    expect(sessionConfig(settings()).stt).toMatchObject({ languageCode: "en-IN", mode: "transcribe" });
  });

  it("Calm slows Nani down", () => {
    expect(sessionConfig(settings({ priorities: ["calm"] })).tts.pace).toBe(0.75);
    expect(sessionConfig(settings()).tts.pace).toBe(0.85);
  });
});

describe("makeTools", () => {
  it("list_stories shows the cards once and returns them", async () => {
    const { ui, call } = setup();
    const out = (await call("list_stories", { request: "a funny one" })) as { stories: unknown[] };
    expect(out.stories.length).toBeGreaterThan(0);
    expect(ui.filter((m) => m.type === "stories")).toHaveLength(1);
  });

  it("in a Telugu or Hindi session, story results remind Nani which language and script to speak", async () => {
    const te = setup({ mainLang: "te" });
    for (const r of [await te.call("list_stories", { request: null }), await te.call("start_story", { id: "thirsty_crow" }), await te.call("next_part")])
      expect((r as { speakIn?: string }).speakIn).toMatch(/Telugu script/);
    const hi = setup({ mainLang: "hi" });
    expect(((await hi.call("list_stories", { request: null })) as { speakIn?: string }).speakIn).toMatch(/Devanagari/);
    const en = setup();
    expect(((await en.call("list_stories", { request: null })) as { speakIn?: string }).speakIn).toBeUndefined();
  });

  it("start_story on an ineligible story is a tool error Nani can recover from", async () => {
    const { call } = setup({ age: 5 });
    await expect(call("start_story", { id: "loyal_mongoose" })).rejects.toBeInstanceOf(llm.ToolError);
  });

  it("start_story clears the cards; next_part walks to the end", async () => {
    const { ui, call } = setup();
    await call("start_story", { id: "thirsty_crow" });
    expect(ui.at(-1)).toEqual({ type: "stories", cards: [] });
    let r = (await call("next_part")) as { done?: boolean };
    while (!r.done) r = (await call("next_part")) as { done?: boolean };
    await expect(call("next_part")).rejects.toBeInstanceOf(llm.ToolError);
  });

  it("note_answer records and tells the page", async () => {
    const { state, ui, call } = setup();
    await call("start_story", { id: "thirsty_crow" });
    await call("note_answer", { skill: "recall", level: "easy", question: "q", answer: "a", result: "got-it" });
    expect(state.records).toHaveLength(1);
    expect(ui.some((m) => m.type === "record")).toBe(true);
  });

  it("show_choices sends chips; set_child_name keeps the name", async () => {
    const { state, ui, call } = setup();
    await call("show_choices", { options: [{ emoji: "💧", label: "Water" }, { emoji: "🫙", label: "Nothing" }] });
    expect(ui.at(-1)).toMatchObject({ type: "choices", options: [{ label: "Water" }, { label: "Nothing" }] });
    await call("set_child_name", { name: "Aarav" });
    expect(state.childName).toBe("Aarav");
  });

  it("end_session ends once, even if called twice", async () => {
    const { end, call } = setup();
    await call("end_session", { reason: "goodnight" });
    await call("end_session", { reason: "goodnight" });
    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith("goodnight");
  });

  it("end_session waits for the spoken good night to finish before ending, and asks for no follow-up reply", async () => {
    let played!: () => void;
    const playout = new Promise<void>((r) => (played = r));
    const { end, call } = setup({}, () => playout);
    const done = call("end_session", { reason: "goodnight" });
    await Promise.resolve();
    await Promise.resolve();
    expect(end).not.toHaveBeenCalled();
    played();
    // undefined output: the SDK runs no further LLM step (no second good night).
    expect(await done).toBeUndefined();
    expect(end).toHaveBeenCalledWith("goodnight");
  });
});

describe("tool schemas", () => {
  it("have no optional fields (OpenAI strict schemas need every field required, nullable instead)", () => {
    const { tools } = (() => {
      const state = new StoryState(lib, settings());
      return { tools: makeTools(state, () => {}, async () => {}) };
    })();
    for (const [name, t] of Object.entries(tools)) {
      const params = (t as unknown as { parameters?: { shape?: Record<string, { isOptional(): boolean; isNullable(): boolean }> } })
        .parameters;
      for (const [field, schema] of Object.entries(params?.shape ?? {})) {
        expect(schema.isOptional(), `${name}.${field}`).toBe(false);
      }
    }
  });
});

describe("jobLoad (session cap per agent worker)", () => {
  it("is the share of NANI_MAX_JOBS in use (default 10), so the worker reports full at the cap", () => {
    expect(jobLoad(0, {})).toBe(0);
    expect(jobLoad(5, {})).toBe(0.5);
    expect(jobLoad(10, {})).toBe(1);
    expect(jobLoad(3, { NANI_MAX_JOBS: "3" })).toBe(1);
    expect(jobLoad(1, { NANI_MAX_JOBS: "nonsense" })).toBe(0.1);
  });
});
