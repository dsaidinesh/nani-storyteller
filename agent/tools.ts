/** Nani's tools: thin wrappers over StoryState that also tell the page what to show. */
import { llm } from "@livekit/agents";
import { z } from "zod";
import type { EndReason, UiMsg } from "@/lib/live/protocol";
import type { PartOut, StoryEnd, StoryState } from "./state";

const SKILL = z.enum(["recall", "prediction", "feelings", "reasoning", "new-words"]);

export const SPEAK_IN: Partial<Record<StoryState["lang"], string>> = {
  te: "Say this in Telugu, in Telugu script (తెలుగు) only: no Hindi, Tamil or other script.",
  hi: "Say this in Hindi, in Devanagari script (हिंदी) only.",
};

/** Why a state call failed, said so Nani can recover. */
const HINT: Record<string, string> = {
  not_offered: "That story can't be told: use an id from list_stories (call it again if needed).",
  story_in_progress: "A story is already being told: carry on with next_part.",
  no_story: "No story has started yet: call start_story first.",
  ask_first: "This is a question point: ask the child your one question now and wait. Call next_part after they answer.",
  story_finished: "The story is over: say its moral, then offer another story or say good night.",
  already_started:
    "That story has already started and Nani has its text: hand back only 'Carry on with the story.' and nothing else.",
  too_soon: "Not yet: first hand back the part you have, so Nani can tell the child the part you have. One part per hand-off.",
};

function guard<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    throw new llm.ToolError(HINT[code] ?? "That didn't work; carry on with the story.");
  }
}

export type ToolOptions = {
  /**
   * GPT-Live: the shortest time between two parts. Its helper (with little thinking) once called next_part five
   * times in a row and handed Nani only the ending; a part can't have been told in less than this.
   */
  minPartGapMs?: number;
  /**
   * GPT-Live: a story result runs on to the next question point (or the end, with the moral). Its voice model
   * sometimes "hands off" for the next part without really doing it and the story stalls (2026-12-11); fewer
   * hand-offs, each started by the child's answer, avoid that.
   */
  throughQuestion?: boolean;
};

/** What a story step hands out: a part (maybe several joined), or just the end of the story. */
export type StoryStep = (PartOut & { storyEnd?: StoryEnd }) | StoryEnd;

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

/**
 * This part, then the following ones up to a question point or the end (with the moral when it ends). With
 * `maxWords`, it also stops before going over that many words (a line spoken to GPT-Live is capped at 500 tokens):
 * the story then simply goes on (storyGoesOn) and the next step brings the rest.
 */
function throughQuestion(state: StoryState, first: PartOut, maxWords = Infinity): PartOut & { storyEnd?: StoryEnd } {
  const parts = [first];
  let last = first;
  let count = words(first.text);
  while (!last.askHere && !last.isLast) {
    const nextWords = state.peekWords();
    if (count + nextWords > maxWords) break;
    last = state.next() as PartOut; // not past the last part, so a part
    count += nextWords;
    parts.push(last);
  }
  const storyEnd = last.isLast ? (state.next() as StoryEnd) : undefined;
  return { ...last, part: first.part, text: parts.map((p) => p.text).join("\n\n"), ...(storyEnd ? { storyEnd } : {}) };
}

/**
 * Starting a story and getting its next part, shared by Nani's tools and (GPT-Live) the agent's own code, which
 * runs them itself for taps and stalls. Failures throw llm.ToolError with a hint Nani's helper can act on.
 */
export function makeStorySteps(state: StoryState, ui: (m: UiMsg) => void, opts: ToolOptions = {}) {
  let lastPartAt = 0;
  const through = (step: PartOut | StoryEnd, maxWords?: number): StoryStep =>
    opts.throughQuestion && !("done" in step) ? throughQuestion(state, step, maxWords) : step;
  return {
    start(id: string, maxWords?: number): StoryStep {
      // A late hand-off (or a tap and a spoken pick together) must not restart the story being told.
      if (state.current?.id === id && state.storyUnderWay) throw new llm.ToolError(HINT.already_started!);
      const out = through(
        guard(() => state.start(id)),
        maxWords,
      );
      lastPartAt = Date.now();
      ui({ type: "stories", cards: [] });
      return out;
    },
    next(maxWords?: number): StoryStep {
      if (opts.minPartGapMs && Date.now() - lastPartAt < opts.minPartGapMs) throw new llm.ToolError(HINT.too_soon!);
      const out = through(
        guard(() => state.next()),
        maxWords,
      );
      lastPartAt = Date.now();
      ui({ type: "choices", options: [] });
      return out;
    },
  };
}

export type StorySteps = ReturnType<typeof makeStorySteps>;

export function makeTools(
  state: StoryState,
  ui: (m: UiMsg) => void,
  end: (reason: EndReason) => Promise<void>,
  opts: ToolOptions = {},
  steps: StorySteps = makeStorySteps(state, ui, opts),
) {
  let ended = false;
  // Story results arrive in English; translating them is where a Telugu or Hindi session drifts into another
  // language (an eval saw whole Tamil sentences). Each one restates the session's language and script.
  const speakIn = SPEAK_IN[state.lang];
  const timeNote = () => ({
    ...(speakIn ? { speakIn } : {}),
    ...(state.pastHardStop() ? { timeUp: true, say: "Time is up: say a short good night and call end_session." } : {}),
  });

  return {
    set_child_name: llm.tool({
      description: "Remember the child's name once they tell you.",
      parameters: z.object({ name: z.string().describe("The child's first name, as they said it") }),
      execute: async ({ name }) => {
        state.setChildName(name);
        return { ok: true };
      },
    }),

    list_stories: llm.tool({
      description:
        "Get stories you may tell this child (and show them as cards). Pass the child's request if they asked for a kind of story.",
      parameters: z.object({
        request: z.string().nullable().describe("What the child asked for, e.g. 'a funny one' or 'a lion story'"),
      }),
      execute: async ({ request }) => {
        const cards = state.offer(request ?? undefined);
        ui({ type: "stories", cards });
        return { stories: cards.map(({ id, title, summary }) => ({ id, title, summary })), ...timeNote() };
      },
    }),

    start_story: llm.tool({
      description: "Start telling a story the child picked. Returns its first part.",
      parameters: z.object({ id: z.string().describe("The story id from list_stories") }),
      execute: async ({ id }) => ({ ...steps.start(id), ...timeNote() }),
    }),

    next_part: llm.tool({
      description: "Get the next part of the story. Call it right after telling a part whose askHere is false, or once the child has answered your question.",
      execute: async () => ({ ...steps.next(), ...timeNote() }),
    }),

    show_choices: llm.tool({
      description: "Show 2-3 tappable answers for the question you are asking now.",
      parameters: z.object({
        options: z
          .array(z.object({ emoji: z.string(), label: z.string().describe("One or two words") }))
          .min(2)
          .max(3),
      }),
      execute: async ({ options }) => {
        ui({ type: "choices", options: options.map((o) => ({ emoji: o.emoji.slice(0, 8), label: o.label.slice(0, 40) })) });
        return { ok: true };
      },
    }),

    note_answer: llm.tool({
      description: "Record how the child answered the question you asked (for the parent's progress view).",
      parameters: z.object({
        skill: SKILL,
        level: z.enum(["easy", "medium", "hard"]),
        question: z.string(),
        answer: z.string(),
        result: z.enum(["got-it", "with-hint", "not-yet"]),
        expected: z.string().nullable().describe("Only for the story's quiz question: its answer; otherwise null"),
      }),
      execute: async (r) => {
        const tally = state.note({ ...r, expected: r.expected ?? undefined });
        ui({ type: "record", record: state.records.at(-1)! });
        ui({ type: "choices", options: [] });
        return { tally, ...timeNote() };
      },
    }),

    end_session: llm.tool({
      description: "End the session after you have said good night.",
      parameters: z.object({ reason: z.enum(["goodnight", "timeout", "silence"]) }),
      execute: async ({ reason }, { ctx }) => {
        if (!ended) {
          ended = true;
          // Let the good night said before this call finish playing: the page leaves on "ended".
          await ctx.waitForPlayout().catch(() => undefined);
          await end(reason);
        }
        // No output: the SDK then runs no further LLM step (which could say a second good night).
        return undefined;
      },
    }),
  };
}

export type NaniTools = ReturnType<typeof makeTools>;
