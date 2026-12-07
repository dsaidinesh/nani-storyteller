import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acknowledgeFlags,
  applyUiMsg,
  beginLiveRecap,
  formatSpokenTime,
  loadLiveRecap,
  loadPendingFlags,
  quizLine,
  recapHeading,
  saveLiveRecap,
  skillLabel,
  skillStatus,
  worthShowing,
  LIVE_RECAP_KEY,
} from "@/lib/client/liveRecap";
import type { ProgressRecord, Recap } from "@/lib/types";

const rec = (result: ProgressRecord["result"]): ProgressRecord => ({
  storyId: "thirsty_crow",
  partId: "p2",
  skill: "prediction",
  level: "easy",
  question: "What will the crow do?",
  answer: "drop stones",
  result,
  at: 1000,
});

function fakeStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}
const localStorage = fakeStorage();
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("window", { localStorage });
});
afterEach(() => vi.unstubAllGlobals());

describe("applyUiMsg", () => {
  it("builds a running recap from record messages", () => {
    let r: Recap | null = null;
    r = applyUiMsg(r, { type: "record", record: rec("got-it") });
    r = applyUiMsg(r, { type: "record", record: rec("not-yet") });
    expect(r?.progress).toHaveLength(2);
    expect(r).toMatchObject({ questionsAsked: 2, questionsAnswered: 1 });
  });

  it("a final recap replaces the running one, keeping flags already seen", () => {
    let r = applyUiMsg(null, { type: "flag", flag: { kind: "disclosure", words: "he hits me", at: 5 } });
    r = applyUiMsg(r, { type: "record", record: rec("got-it") });
    const final = { ...applyUiMsg(null, { type: "record", record: rec("with-hint") })!, storyTitle: "The Thirsty Crow" };
    r = applyUiMsg(r, { type: "recap", recap: final });
    expect(r?.storyTitle).toBe("The Thirsty Crow");
    expect(r?.progress?.[0].result).toBe("with-hint");
    expect(r?.flags).toEqual([{ kind: "disclosure", words: "he hits me", at: 5 }]);
  });

  it("ignores messages that aren't about the recap", () => {
    expect(applyUiMsg(null, { type: "choices", options: [] })).toBeNull();
  });
});

describe("saveLiveRecap / loadLiveRecap", () => {
  it("a flag survives a save/load round trip (reload keeps it)", () => {
    const r = applyUiMsg(null, { type: "flag", flag: { kind: "disclosure", words: "secret", at: 1 } })!;
    saveLiveRecap(r);
    expect(loadLiveRecap()?.flags[0].words).toBe("secret");
  });

  it("junk in storage loads as null", () => {
    localStorage.setItem(LIVE_RECAP_KEY, "{not json");
    expect(loadLiveRecap()).toBeNull();
    localStorage.setItem(LIVE_RECAP_KEY, JSON.stringify({ flags: "nope" }));
    expect(loadLiveRecap()).toBeNull();
  });
});

const flagMsg = (words: string) => ({ type: "flag" as const, flag: { kind: "disclosure" as const, words, at: 1 } });

describe("a disclosure flag is never lost before a parent sees it", () => {
  it("a running recap with only a flag or only records is worth showing on a drop (no story title needed)", () => {
    expect(worthShowing(null)).toBe(false);
    expect(worthShowing(applyUiMsg(null, flagMsg("he hits me")))).toBe(true);
    expect(worthShowing(applyUiMsg(null, { type: "record", record: rec("got-it") }))).toBe(true);
  });

  it("starting a new session keeps unread flags and carries them into the new recap", () => {
    saveLiveRecap(applyUiMsg(applyUiMsg(null, flagMsg("he hits me")), { type: "record", record: rec("got-it") })!);
    const seeded = beginLiveRecap();
    expect(seeded?.flags.map((f) => f.words)).toEqual(["he hits me"]);
    expect(seeded?.progress ?? []).toEqual([]);
    expect(loadLiveRecap()?.flags.map((f) => f.words)).toEqual(["he hits me"]);
    expect(loadPendingFlags().map((f) => f.words)).toEqual(["he hits me"]);
    // ...and the new session's final recap still carries it.
    const final = applyUiMsg(seeded, { type: "recap", recap: { ...applyUiMsg(null, { type: "record", record: rec("got-it") })!, storyTitle: "The Crow" } });
    expect(final?.flags.map((f) => f.words)).toEqual(["he hits me"]);
  });

  it("starting twice in a row (child taps Try again repeatedly) still keeps the flag", () => {
    saveLiveRecap(applyUiMsg(null, flagMsg("secret"))!);
    beginLiveRecap();
    beginLiveRecap();
    expect(beginLiveRecap()?.flags.map((f) => f.words)).toEqual(["secret"]);
  });

  it("without flags, starting a new session clears the last recap", () => {
    saveLiveRecap({ ...applyUiMsg(null, { type: "record", record: rec("got-it") })!, storyTitle: "The Crow" });
    expect(beginLiveRecap()).toBeNull();
    expect(loadLiveRecap()).toBeNull();
  });

  it("only the parent's acknowledgement clears flags", () => {
    saveLiveRecap({ ...applyUiMsg(null, flagMsg("secret"))!, storyTitle: "The Crow" });
    acknowledgeFlags();
    expect(loadPendingFlags()).toEqual([]);
    expect(loadLiveRecap()?.flags ?? []).toEqual([]);
    expect(beginLiveRecap()).toBeNull();
  });
});

describe("recapHeading", () => {
  it("falls back to a sensible heading for a running recap with no story title", () => {
    const r = applyUiMsg(null, flagMsg("x"))!;
    expect(recapHeading(r)).toBe("Tonight's story");
    expect(recapHeading({ ...r, storyTitle: "The Crow" })).toBe("The Crow");
    expect(recapHeading({ ...r, storyTitle: "A", storyTitles: ["A", "B"] })).toBe("2 stories tonight");
  });
});

describe("skill lines for parents", () => {
  it("names each skill in plain words and says how it went", () => {
    expect(skillLabel("prediction")).toBe("Guessing what happens next");
    expect(skillLabel("new-words")).toBe("New words");
    expect(skillStatus({ skill: "recall", asked: 3, strong: true, needsHelp: false })).toBe("3 questions · Strong");
    expect(skillStatus({ skill: "feelings", asked: 1, strong: false, needsHelp: true })).toBe("1 question · Needs a little help");
    expect(skillStatus({ skill: "reasoning", asked: 2, strong: false, needsHelp: false })).toBe("2 questions · Growing");
  });
});

describe("recap lines", () => {
  it("formatSpokenTime rounds like a parent would say it", () => {
    expect(formatSpokenTime(45)).toBe("45 sec");
    expect(formatSpokenTime(128)).toBe("~2 min");
    expect(formatSpokenTime(-3)).toBe("0 sec");
  });
  it("quizLine", () => {
    expect(quizLine({ asked: 4, correct: 3 })).toBe("3 of 4 right");
    expect(quizLine({ asked: 2, correct: 0 })).toBe("0 of 2 right");
  });
});
