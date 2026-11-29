import { describe, expect, it } from "vitest";
import {
  canAnswer,
  formatSpokenTime,
  initialNaniState,
  naniReducer,
  onSilence,
  quizLine,
  tapChoices,
  tapStories,
  summarizeStatus,
  type NaniState,
} from "@/lib/client/naniState";
import type { TurnResult } from "@/lib/types";

const turn = (over: Partial<TurnResult> = {}): TurnResult => ({
  sessionId: "s1",
  sessionToken: "t1",
  transcript: "",
  naniLine: "तुम्हारा नाम क्या है?",
  ttsUrl: null,
  phase: "name",
  lang: "en",
  choices: [],
  sources: { stt: "sarvam", llm: "gemini" },
  ...over,
});

const run = (...actions: Parameters<typeof naniReducer>[1][]): NaniState =>
  actions.reduce(naniReducer, initialNaniState);
const run2 = (from: NaniState, ...actions: Parameters<typeof naniReducer>[1][]): NaniState =>
  actions.reduce(naniReducer, from);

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

describe("hands-free", () => {
  const story = turn({ phase: "story", segmentId: "s2", choices: [{ id: "a", label: "a", icon: "🐒" }] });
  const hf = (t = story) =>
    run({ type: "inputMode", mode: "vad" }, { type: "start" }, { type: "turn", turn: t }, { type: "spoken" });

  it("vad is always hands-free, record and tap never, browser keeps what it is told", () => {
    expect(run({ type: "inputMode", mode: "vad" }).handsFree).toBe(true);
    expect(run({ type: "inputMode", mode: "vad" }, { type: "inputMode", mode: "record" }).handsFree).toBe(false);
    expect(run({ type: "inputMode", mode: "vad" }, { type: "inputMode", mode: "tap" }).handsFree).toBe(false);
    expect(run({ type: "inputMode", mode: "browser", handsFree: true }).handsFree).toBe(true);
    expect(run({ type: "inputMode", mode: "browser" }).handsFree).toBe(false);
  });

  it("a restart stays hands-free and unpaused", () => {
    const s = run(
      { type: "inputMode", mode: "vad" },
      { type: "start" },
      { type: "pause" },
      { type: "lost" },
      { type: "start" },
    );
    expect(s.handsFree).toBe(true);
    expect(s.paused).toBe(false);
  });

  it("walks speaking -> listening -> thinking -> speaking without a tap", () => {
    const listening = naniReducer(hf(), { type: "listen" });
    expect(listening.voice).toBe("listening");
    const thinking = naniReducer(listening, { type: "submit" });
    expect(thinking.voice).toBe("thinking");
    expect(naniReducer(thinking, { type: "turn", turn: story }).voice).toBe("speaking");
  });

  it("pictures stay tappable while the mic listens hands-free, but not in tap-to-talk", () => {
    expect(canAnswer(naniReducer(hf(), { type: "listen" }))).toBe(true);
    const record = run({ type: "start" }, { type: "turn", turn: story }, { type: "spoken" }, { type: "listen" });
    expect(canAnswer(record)).toBe(false);
    // Nani speaking or thinking: never.
    expect(canAnswer(naniReducer(hf(), { type: "turn", turn: story }))).toBe(false);
    expect(canAnswer(naniReducer(hf(), { type: "submit" }))).toBe(false);
  });

  it("an open mic prompt does not block pictures hands-free, and a tap clears its caption", () => {
    const prompting = naniReducer(hf(), { type: "micStarting" });
    expect(canAnswer(prompting)).toBe(true);
    expect(naniReducer(prompting, { type: "submit", childLine: "🐒 a" }).micStarting).toBe(false);
  });

  it("the name hint fires while the mic prompt is still unanswered", () => {
    expect(onSilence(naniReducer(hf(turn()), { type: "micStarting" }))).toBe("nameHint");
  });

  it("pause stops listening, resume clears it, and pause is a no-op outside hands-free", () => {
    const paused = naniReducer(naniReducer(hf(), { type: "listen" }), { type: "pause" });
    expect(paused.paused).toBe(true);
    expect(paused.voice).toBe("idle");
    expect(naniReducer(paused, { type: "resume" }).paused).toBe(false);
    // Pausing while Nani speaks keeps her speaking; the mic just stays shut after.
    const speaking = naniReducer(naniReducer(hf(), { type: "turn", turn: story }), { type: "pause" });
    expect(speaking.voice).toBe("speaking");
    expect(speaking.paused).toBe(true);
    const tap = run({ type: "start" }, { type: "turn", turn: story }, { type: "spoken" });
    expect(naniReducer(tap, { type: "pause" })).toBe(tap);
  });

  it("silence sends up to two turns per pause (check-in, then go on), then just keeps listening", () => {
    const listening = naniReducer(hf(), { type: "listen" });
    expect(onSilence(listening)).toBe("send");
    const sent = naniReducer(listening, { type: "silence" });
    expect(sent.voice).toBe("thinking");
    expect(sent.silences).toBe(1);
    // Nani checked in at the same pause: one more silence may be sent.
    const reasked = run2(sent, { type: "turn", turn: story }, { type: "spoken" }, { type: "listen" });
    expect(onSilence(reasked)).toBe("send");
    const twice = naniReducer(reasked, { type: "silence" });
    expect(twice.silences).toBe(2);
    // If the server still stayed on this pause, stop sending.
    const same = run2(twice, { type: "turn", turn: story }, { type: "spoken" }, { type: "listen" });
    expect(onSilence(same)).toBe("wait");
    // The story moved on to the next pause: its silences start over.
    const moved = run2(twice, { type: "turn", turn: { ...story, segmentId: "s3" } }, { type: "spoken" }, { type: "listen" });
    expect(moved.silences).toBe(0);
    expect(onSilence(moved)).toBe("send");
    // A real answer re-arms it too.
    const answered = naniReducer(same, { type: "submit", childLine: "monkey" });
    expect(answered.silences).toBe(0);
  });

  it("silence never sends while paused, outside hands-free, or after the story", () => {
    expect(onSilence(naniReducer(naniReducer(hf(), { type: "listen" }), { type: "pause" }))).toBe("wait");
    expect(onSilence(run({ type: "start" }, { type: "turn", turn: story }, { type: "spoken" }))).toBe("wait");
    expect(onSilence(hf(turn({ phase: "done" })))).toBe("wait");
  });

  it("silence on the name step shows the name card instead of sending", () => {
    const listening = naniReducer(hf(turn()), { type: "listen" });
    expect(onSilence(listening)).toBe("nameHint");
    const stuck = naniReducer(listening, { type: "nameStuck" });
    expect(stuck.nameHelp).toBe(true);
    expect(stuck.notice).toBe("tapHint");
    expect(stuck.voice).toBe("listening");
    // Outside the name step it does nothing.
    expect(naniReducer(hf(), { type: "nameStuck" }).nameHelp).toBe(false);
    // The hint goes once the story moves past the name.
    expect(naniReducer(stuck, { type: "turn", turn: turn({ phase: "pickStory" }) }).notice).toBeNull();
  });

  it("a hands-free listen keeps the retry notice until the child answers", () => {
    const failed = naniReducer(naniReducer(hf(), { type: "listen" }), { type: "failed" });
    expect(failed.notice).toBe("retry");
    const again = naniReducer(failed, { type: "listen" });
    expect(again.notice).toBe("retry");
    expect(naniReducer(again, { type: "submit" }).notice).toBeNull();
  });

  it("barge-in turns speaking into listening, and nothing else", () => {
    const speaking = naniReducer(hf(), { type: "turn", turn: story });
    expect(naniReducer(speaking, { type: "bargeIn" }).voice).toBe("listening");
    expect(naniReducer(hf(), { type: "bargeIn" }).voice).toBe("idle");
  });
});

describe("server STT unavailable", () => {
  it("switches hands-free VAD to the hands-free browser loop with the retry notice", () => {
    const s = run(
      { type: "inputMode", mode: "vad" },
      { type: "start" },
      { type: "turn", turn: turn({ phase: "story" }) },
      { type: "spoken" },
      { type: "listen" },
      { type: "submit" },
      { type: "sttUnavailable", mode: "browser" },
    );
    expect(s.inputMode).toBe("browser");
    expect(s.handsFree).toBe(true);
    expect(s.notice).toBe("retry");
    expect(s.nameHelp).toBe(false);
  });

  it("switches tap-to-talk recording to tap-to-talk browser speech", () => {
    const s = run(
      { type: "start" },
      { type: "turn", turn: turn({ phase: "story" }) },
      { type: "sttUnavailable", mode: "browser" },
    );
    expect(s.inputMode).toBe("browser");
    expect(s.handsFree).toBe(false);
    expect(s.notice).toBe("retry");
  });

  it("with no browser speech, goes to taps with the tap hint", () => {
    const s = run({ type: "inputMode", mode: "vad" }, { type: "start" }, { type: "sttUnavailable", mode: "tap" });
    expect(s.inputMode).toBe("tap");
    expect(s.handsFree).toBe(false);
    expect(s.notice).toBe("tapHint");
  });

  it("on the name step, offers the name card", () => {
    const s = run(
      { type: "inputMode", mode: "vad" },
      { type: "start" },
      { type: "turn", turn: turn() },
      { type: "sttUnavailable", mode: "browser" },
    );
    expect(s.nameHelp).toBe(true);
  });
});

describe("name card", () => {
  const nameTurn = () => run({ type: "start" }, { type: "turn", turn: turn() }, { type: "spoken" });

  it("is offered after a failed name answer in any mode", () => {
    expect(nameTurn().nameHelp).toBe(false);
    expect(naniReducer(nameTurn(), { type: "failed" }).nameHelp).toBe(true);
  });

  it("is offered when Nani asks the name again", () => {
    expect(run2(nameTurn(), { type: "submit" }, { type: "turn", turn: turn() }).nameHelp).toBe(true);
    // Moving on to the story pick does not count.
    expect(run2(nameTurn(), { type: "submit" }, { type: "turn", turn: turn({ phase: "pickStory" }) }).nameHelp).toBe(
      false,
    );
  });

  it("a failure later in the story does not set it", () => {
    const story = run({ type: "start" }, { type: "turn", turn: turn({ phase: "story" }) }, { type: "spoken" });
    expect(naniReducer(story, { type: "failed" }).nameHelp).toBe(false);
  });

  it("resets on restart", () => {
    expect(run2(nameTurn(), { type: "failed" }, { type: "start" }).nameHelp).toBe(false);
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
    // Browser speech recognition and a failed server STT turn are fallbacks.
    expect(summarizeStatus(live, { stt: "client", llm: "gemini" })).toBe("fallback");
    expect(summarizeStatus(live, { stt: "unavailable", llm: "fixed" })).toBe("fallback");
  });
});

describe("formatSpokenTime", () => {
  it("rounds like a person would", () => {
    expect(formatSpokenTime(45)).toBe("45 sec");
    expect(formatSpokenTime(128)).toBe("~2 min");
    expect(formatSpokenTime(-3)).toBe("0 sec");
  });
});

describe("quiz and offer (parent settings)", () => {
  const skip = { id: "continue", icon: "🤔", label: "Tell me the answer" };
  const yesNo = [
    { id: "yes", icon: "📖", label: "One more story" },
    { id: "no", icon: "🌙", label: "Good night" },
  ];
  const left = [{ id: "lost-kite", icon: "🪁", title: "The Lost Kite" }];

  it("shows the quiz's tap choice, the offer's yes/no only, and the untold stories on the list after yes", () => {
    expect(tapChoices(turn({ phase: "quiz", segmentId: "quiz-0", choices: [skip] }))).toEqual([skip]);
    const offer = turn({ phase: "offer", segmentId: "offer", choices: yesNo, stories: left });
    expect(tapChoices(offer)).toEqual(yesNo);
    expect(tapStories(offer)).toEqual([]); // no room for Nani's question with the cards too
    expect(tapStories(turn({ phase: "pickStory", stories: left }))).toEqual(left);
  });

  it("shows nothing to tap on the name step, a quiz turn's stories, or after the end", () => {
    expect(tapChoices(null)).toEqual([]);
    expect(tapStories(null)).toEqual([]);
    expect(tapChoices(turn({ phase: "name", choices: [skip] }))).toEqual([]);
    expect(tapChoices(turn({ phase: "pickStory", choices: [skip] }))).toEqual([]);
    expect(tapStories(turn({ phase: "quiz", stories: left }))).toEqual([]);
    expect(tapChoices(turn({ phase: "done", choices: yesNo }))).toEqual([]);
    expect(tapStories(turn({ phase: "done", stories: left }))).toEqual([]);
  });

  it("lets the child answer and hands-free keeps listening in quiz and offer; done ends it", () => {
    for (const phase of ["quiz", "offer"] as const) {
      const s = run(
        { type: "inputMode", mode: "vad" },
        { type: "start" },
        { type: "turn", turn: turn({ phase, segmentId: phase, choices: [skip] }) },
        { type: "spoken" },
      );
      expect(canAnswer(s)).toBe(true);
      expect(onSilence(s)).toBe("send");
    }
    const done = run({ type: "start" }, { type: "turn", turn: turn({ phase: "done" }) }, { type: "spoken" });
    expect(canAnswer(done)).toBe(false);
  });

  it("starts the silence count over for each quiz question and at the offer", () => {
    const q0 = run(
      { type: "inputMode", mode: "vad" },
      { type: "start" },
      { type: "turn", turn: turn({ phase: "quiz", segmentId: "quiz-0" }) },
      { type: "spoken" },
      { type: "silence" },
      { type: "turn", turn: turn({ phase: "quiz", segmentId: "quiz-0" }) },
      { type: "spoken" },
      { type: "silence" },
    );
    expect(q0.silences).toBe(2);
    const q1 = run2(q0, { type: "turn", turn: turn({ phase: "quiz", segmentId: "quiz-1" }) }, { type: "spoken" });
    expect(q1.silences).toBe(0);
    expect(onSilence(q1)).toBe("send");
    const offer = run2(q1, { type: "silence" }, { type: "turn", turn: turn({ phase: "offer", segmentId: "offer" }) });
    expect(offer.silences).toBe(0);
  });

  it("says the quiz result the parent way", () => {
    expect(quizLine({ asked: 4, correct: 3 })).toBe("3 of 4 right");
    expect(quizLine({ asked: 2, correct: 0 })).toBe("0 of 2 right");
  });
});
