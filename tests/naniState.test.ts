import { describe, expect, it } from "vitest";
import {
  canAnswer,
  formatSpokenTime,
  initialNaniState,
  naniReducer,
  summarizeStatus,
  type NaniState,
} from "@/lib/client/naniState";
import type { TurnResult } from "@/lib/types";

const turn = (over: Partial<TurnResult> = {}): TurnResult => ({
  sessionId: "s1",
  transcript: "",
  naniLine: "तुम्हारा नाम क्या है?",
  ttsUrl: null,
  phase: "name",
  choices: [],
  sources: { stt: "sarvam", llm: "gemini" },
  ...over,
});

const run = (...actions: Parameters<typeof naniReducer>[1][]): NaniState =>
  actions.reduce(naniReducer, initialNaniState);

describe("naniReducer", () => {
  it("walks start -> speaking -> idle and only then allows an answer", () => {
    const starting = run({ type: "start" });
    expect(starting.screen).toBe("talk");
    expect(starting.voice).toBe("thinking");
    expect(canAnswer(starting)).toBe(false);

    const speaking = naniReducer(starting, { type: "turn", turn: turn() });
    expect(speaking.voice).toBe("speaking");
    expect(canAnswer(speaking)).toBe(false);

    const idle = naniReducer(speaking, { type: "spoken" });
    expect(canAnswer(idle)).toBe(true);
  });

  it("blocks answers while listening and thinking", () => {
    const idle = run({ type: "start" }, { type: "turn", turn: turn() }, { type: "spoken" });
    expect(canAnswer(naniReducer(idle, { type: "listen" }))).toBe(false);
    expect(canAnswer(naniReducer(idle, { type: "submit" }))).toBe(false);
  });

  it("keeps the tapped choice as the child line until a transcript arrives", () => {
    const idle = run({ type: "start" }, { type: "turn", turn: turn() }, { type: "spoken" });
    const sent = naniReducer(idle, { type: "submit", childLine: "🐘 हाथी" });
    expect(sent.childLine).toBe("🐘 हाथी");
    expect(naniReducer(sent, { type: "turn", turn: turn({ transcript: "" }) }).childLine).toBe("🐘 हाथी");
    expect(naniReducer(sent, { type: "turn", turn: turn({ transcript: "haathi" }) }).childLine).toBe("haathi");
  });

  it("never allows answers once the story has ended", () => {
    const ended = run({ type: "start" }, { type: "turn", turn: turn({ phase: "disclosure-ended" }) }, { type: "spoken" });
    expect(canAnswer(ended)).toBe(false);
  });

  it("shows the tap hint in tap mode and clears it when the mic comes back", () => {
    const tap = run({ type: "inputMode", mode: "tap" });
    expect(tap.notice).toBe("tapHint");
    expect(naniReducer(tap, { type: "failed" }).notice).toBe("tapHint");
    expect(naniReducer(tap, { type: "inputMode", mode: "record" }).notice).toBeNull();
  });

  it("restart keeps the detected input mode", () => {
    const s = run({ type: "inputMode", mode: "browser" }, { type: "start" }, { type: "lost" }, { type: "start" });
    expect(s.inputMode).toBe("browser");
    expect(s.screen).toBe("talk");
  });
});

describe("mic start and tap fallback", () => {
  const idle = () => run({ type: "start" }, { type: "turn", turn: turn() }, { type: "spoken" });

  it("blocks talk and picture answers while the mic prompt is open", () => {
    const starting = naniReducer(idle(), { type: "micStarting" });
    expect(starting.micStarting).toBe(true);
    expect(canAnswer(starting)).toBe(false);
  });

  it("a cancel tap clears a leftover retry or tap hint", () => {
    const retry = naniReducer(idle(), { type: "failed", via: "voice" });
    expect(retry.notice).toBe("retry");
    const cancelled = naniReducer(naniReducer(retry, { type: "micStarting" }), { type: "micCancelled" });
    expect(cancelled.notice).toBeNull();
    const hinted = naniReducer(naniReducer(idle(), { type: "inputMode", mode: "tap" }), { type: "micStarting" });
    expect(naniReducer(hinted, { type: "micCancelled" }).notice).toBeNull();
  });

  it("listen ends the starting state", () => {
    const listening = naniReducer(naniReducer(idle(), { type: "micStarting" }), { type: "listen" });
    expect(listening.micStarting).toBe(false);
    expect(listening.voice).toBe("listening");
  });

  it("a cancel tap during the prompt returns to answerable idle with no notice", () => {
    const cancelled = naniReducer(naniReducer(idle(), { type: "micStarting" }), { type: "micCancelled" });
    expect(canAnswer(cancelled)).toBe(true);
    expect(cancelled.notice).toBeNull();
  });

  it("mic blocked (not-allowed) switches to tap mode with the tap hint, not the voice retry", () => {
    const s = naniReducer(
      naniReducer(naniReducer(idle(), { type: "micStarting" }), { type: "failed" }),
      { type: "inputMode", mode: "tap" },
    );
    expect(s.inputMode).toBe("tap");
    expect(s.notice).toBe("tapHint");
    expect(s.micStarting).toBe(false);
    expect(canAnswer(s)).toBe(true);
  });

  it("a failed tap asks to tap again, a failed voice turn asks to speak again", () => {
    expect(naniReducer(idle(), { type: "failed", via: "tap" }).notice).toBe("tapRetry");
    expect(naniReducer(idle(), { type: "failed", via: "voice" }).notice).toBe("retry");
  });
});

describe("summarizeStatus", () => {
  const live = { stt: "live", llm: "live", tts: "live" } as const;
  it("reports key not set first, then fallback, else live", () => {
    expect(summarizeStatus(null)).toBeNull();
    expect(summarizeStatus({ ...live, tts: "key not set" })).toBe("key not set");
    expect(summarizeStatus(live, { stt: "sarvam", llm: "scripted" })).toBe("fallback");
    expect(summarizeStatus(live, { stt: "sarvam", llm: "gemini" })).toBe("live");
    expect(summarizeStatus(live, { stt: "none", llm: "fixed" })).toBe("live");
  });
});

describe("formatSpokenTime", () => {
  it("rounds like a person would", () => {
    expect(formatSpokenTime(45)).toBe("45 sec");
    expect(formatSpokenTime(128)).toBe("~2 min");
    expect(formatSpokenTime(-3)).toBe("0 sec");
  });
});
