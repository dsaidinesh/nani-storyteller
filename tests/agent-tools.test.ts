import { describe, it, expect, vi } from "vitest";
import { llm } from "@livekit/agents";
import { loadLibrary } from "@/lib/library";
import { StoryState } from "../agent/state";
import { makeStorySteps, makeTools } from "../agent/tools";
import { tellLine } from "../agent/direct";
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
  it("English: LiveKit Inference (Deepgram Nova-3 in Indian English, Inworld TTS 2 'Priya' (Indian English) at 24 kHz)", () => {
    const c = sessionConfig(settings());
    expect(c.speech.kind).toBe("livekit");
    if (c.speech.kind !== "livekit") return;
    expect(c.speech.stt).toEqual({ model: "deepgram/nova-3", language: "en-IN" });
    expect(c.speech.tts).toMatchObject({ model: "inworld/inworld-tts-2", voice: "Priya", sampleRate: 24000 });
    expect(c.turnDetector).toBe(true);
  });

  it("English: expressive delivery (a lively storyteller's voice), slower and without fillers or crying", () => {
    const normal = sessionConfig(settings());
    const calm = sessionConfig(settings({ priorities: ["calm"] }));
    if (normal.speech.kind !== "livekit" || calm.speech.kind !== "livekit") throw new Error("expected livekit");
    expect(normal.speech.expressive.speechSteering).toEqual({
      disfluencies: false,
      nonverbalSounds: { crying: false, reflexSounds: false },
      pace: "normal",
    });
    expect(normal.speech.expressive.ttsInstructionsAppend).toMatch(/grandmother/);
    expect(calm.speech.expressive.speechSteering?.pace).toBe("slow");
  });

  it("English: NANI_TTS swaps the voice in one line (model:voice)", () => {
    const c = sessionConfig(settings(), { NANI_TTS: "cartesia/sonic-3:abc-123" });
    if (c.speech.kind !== "livekit") throw new Error("expected livekit");
    expect(c.speech.tts).toMatchObject({ model: "cartesia/sonic-3", voice: "abc-123" });
  });

  it("Calm slows the Inworld voice; a Gemini voice gets a spoken style instead", () => {
    const calm = sessionConfig(settings({ priorities: ["calm"] }));
    const normal = sessionConfig(settings());
    if (calm.speech.kind !== "livekit" || normal.speech.kind !== "livekit") throw new Error("expected livekit");
    expect(calm.speech.tts.options).toEqual({ speaking_rate: 0.85 });
    expect(normal.speech.tts.options).toEqual({ speaking_rate: 0.95 });
    const g = sessionConfig(settings(), { NANI_TTS: "google/gemini-3.8-flash-tts:Sulafat" });
    if (g.speech.kind !== "livekit") throw new Error("expected livekit");
    expect(String(g.speech.tts.options.style)).toMatch(/grandmother/);
  });

  it("Telugu and Hindi (hidden for now) keep Sarvam", () => {
    const te = sessionConfig(settings({ mainLang: "te" }));
    expect(te.speech).toMatchObject({ kind: "sarvam", stt: { languageCode: "te-IN", mode: "codemix" } });
    expect(te.turnDetector).toBe(false);
    const hi = sessionConfig(settings({ mainLang: "hi" }));
    expect(hi.speech).toMatchObject({ kind: "sarvam", stt: { languageCode: "hi-IN" } });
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

  it("start_story clears the cards; next_part walks to the end (the child answering at each question point)", async () => {
    const { ui, call, state } = setup();
    await call("start_story", { id: "thirsty_crow" });
    expect(ui.at(-1)).toEqual({ type: "stories", cards: [] });
    let r = (await call("next_part")) as { done?: boolean; askHere?: boolean };
    while (!r.done) {
      if (r.askHere) {
        // Going on without the child's answer is refused with a hint to ask first.
        await expect(call("next_part")).rejects.toThrow(/ask the child/);
        state.childSaid("pebbles!");
      }
      r = (await call("next_part")) as { done?: boolean; askHere?: boolean };
    }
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

describe("GPT-Live: one part at a time", () => {
  it("next_part right after a part is refused until Nani has had time to tell it", async () => {
    vi.useFakeTimers();
    try {
      const state = new StoryState(lib, settings({ priorities: ["calm"] }));
      const tools = makeTools(state, () => {}, vi.fn().mockResolvedValue(undefined), { minPartGapMs: 4_000 });
      const call = (name: keyof typeof tools, args: Record<string, unknown> = {}) =>
        (tools[name] as unknown as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute(args, {
          ctx: { waitForPlayout: () => Promise.resolve() },
          toolCallId: "t",
        });
      await call("start_story", { id: "thirsty_crow" });
      await expect(call("next_part")).rejects.toThrow(/tell the child the part you have/);
      expect(state.partsTold).toBe(1);
      vi.advanceTimersByTime(4_000);
      expect(await call("next_part")).toMatchObject({ part: 2 });
      await expect(call("next_part")).rejects.toThrow(/tell the child the part you have/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GPT-Live: parts up to the next question in one go", () => {
  const liveTools = (priorities: ParentSettings["priorities"]) => {
    const state = new StoryState(lib, settings({ priorities }));
    const tools = makeTools(state, () => {}, vi.fn().mockResolvedValue(undefined), { throughQuestion: true });
    const call = (name: keyof typeof tools, args: Record<string, unknown> = {}) =>
      (tools[name] as unknown as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute(args, {
        ctx: { waitForPlayout: () => Promise.resolve() },
        toolCallId: "t",
      });
    return { state, call };
  };

  it("calm sleep (no questions): the whole story and its moral in one start_story", async () => {
    const { state, call } = liveTools(["calm"]);
    const r = (await call("start_story", { id: "thirsty_crow" })) as { text: string; storyEnd?: { moral: string } };
    const story = lib.find((s) => s.id === "thirsty_crow")!;
    expect(r.text).toBe(story.parts.join("\n\n"));
    expect(r.storyEnd?.moral).toBe(story.moral);
    expect(state.storyGoesOn).toBe(false);
  });

  it("with questions: up to the question point, then the rest after the child answers", async () => {
    const { state, call } = liveTools(["values"]); // a question every third part
    const story = lib.find((s) => s.id === "thirsty_crow")!;
    const first = (await call("start_story", { id: "thirsty_crow" })) as { text: string; askHere: boolean; storyEnd?: unknown };
    expect(first.text).toBe(story.parts.slice(0, 3).join("\n\n"));
    expect(first.askHere).toBe(true);
    expect(first.storyEnd).toBeUndefined();
    state.childSaid("he was thirsty");
    const rest = (await call("next_part")) as { text: string; storyEnd?: unknown };
    expect(rest.text).toBe(story.parts.slice(3).join("\n\n"));
    expect(rest.storyEnd).toBeDefined();
  });
});

describe("GPT-Live story steps run from our own code (taps, stalls)", () => {
  const steps = (priorities: ParentSettings["priorities"]) => {
    const state = new StoryState(lib, settings({ priorities, age: 12 }), Date.now, Math.random, true);
    const ui: UiMsg[] = [];
    return { state, ui, steps: makeStorySteps(state, (m) => ui.push(m), { throughQuestion: true }) };
  };
  const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;

  it("a word cap stops before going over it; the story then goes on and the next step brings the rest", () => {
    const { state, steps: st } = steps(["calm"]); // no questions: the whole story would come at once
    const story = lib.find((s) => s.id === "unforgiving_monkey")!; // the longest story
    const first = st.start(story.id, 120);
    if ("done" in first) throw new Error("expected a part");
    expect(wordCount(first.text)).toBeLessThanOrEqual(120);
    expect(first.storyEnd).toBeUndefined();
    expect(state.storyGoesOn).toBe(true);
    const rest = st.next(1_000);
    if ("done" in rest) throw new Error("expected a part");
    expect(`${first.text}\n\n${rest.text}`).toBe(story.parts.join("\n\n"));
    expect(rest.storyEnd?.moral).toBe(story.moral);
  });

  it("always gives at least one part, even one longer than the cap", () => {
    const { steps: st } = steps(["calm"]);
    const first = st.start("thirsty_crow", 1);
    if ("done" in first) throw new Error("expected a part");
    expect(first.text).toBe(lib.find((s) => s.id === "thirsty_crow")!.parts[0]);
  });

  it("starting the story already being told is refused with a hint, and changes nothing", () => {
    const { state, steps: st } = steps(["values"]);
    st.start("thirsty_crow");
    const told = state.partsTold;
    expect(() => st.start("thirsty_crow")).toThrow(/already started/);
    expect(state.partsTold).toBe(told);
  });

  it("the tools and our code share one story: a tool after a direct step carries on from it", async () => {
    const state = new StoryState(lib, settings({ priorities: ["values"] }));
    const st = makeStorySteps(state, () => {}, { throughQuestion: true });
    const tools = makeTools(state, () => {}, vi.fn().mockResolvedValue(undefined), {}, st);
    st.start("thirsty_crow");
    const exec = (name: keyof typeof tools, args: Record<string, unknown> = {}) =>
      (tools[name] as unknown as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute(args, {
        ctx: { waitForPlayout: () => Promise.resolve() },
        toolCallId: "t",
      });
    await expect(exec("start_story", { id: "thirsty_crow" })).rejects.toThrow(/already started/);
    await expect(exec("next_part")).rejects.toThrow(/ask the child/); // still waiting for the answer
  });
});

describe("tellLine: what Nani is asked to say for a story step", () => {
  const part = { storyId: "x", title: "X", part: 1, of: 5, text: "Once upon a time.", isLast: false, askHere: true, tally: {} as never, timeLeftMin: 5 };

  it("a tapped card: a word about the choice, the text, then one question", () => {
    const line = tellLine(part, { kind: "pick", title: "The Thirsty Crow" });
    expect(line).toMatch(/tapped the story "The Thirsty Crow"/);
    expect(line).toContain("Once upon a time.");
    expect(line).toMatch(/one short question/);
    expect(line).not.toMatch(/one moment/i);
  });

  it("the end of the story: the moral, then another story or good night", () => {
    const end = { done: true as const, moral: "Think hard.", quiz: { question: "q", answer: "a" }, canOfferAnother: false };
    expect(tellLine({ ...part, askHere: false, storyEnd: end }, { kind: "goOn" })).toMatch(/moral simply: "Think hard."[\s\S]*good night/);
    expect(tellLine({ ...end, canOfferAnother: true }, { kind: "answer", label: "Water" })).toMatch(/tapped the answer "Water"[\s\S]*story is over[\s\S]*one more story/);
  });

  it("restates the session language when there is one", () => {
    expect(tellLine(part, { kind: "goOn" }, "Say this in Telugu.")).toContain("Say this in Telugu.");
  });

  it("the longest story told whole fits GPT-Live's 500-token line (about 4 characters a token)", () => {
    const story = [...lib].sort((a, b) => b.parts.join(" ").length - a.parts.join(" ").length)[0]!;
    const st = makeStorySteps(new StoryState(lib, settings({ priorities: ["calm"], age: 12 }), Date.now, Math.random, true), () => {}, { throughQuestion: true });
    const line = tellLine(st.start(story.id, 260), { kind: "pick", title: story.title }, "Say this in Telugu, in Telugu script only.");
    expect(line.length / 4).toBeLessThan(500);
  });
});
