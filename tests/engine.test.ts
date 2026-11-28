import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from "vitest";

vi.mock("@/lib/services/gemini", () => ({ naniReply: vi.fn(async () => null) }));
vi.mock("@/lib/services/sarvam", () => ({
  transcribe: vi.fn(async () => null),
  ttsStream: vi.fn(async () => null),
  ttsWav: vi.fn(async () => null),
}));

import { naniReply } from "@/lib/services/gemini";
import { transcribe } from "@/lib/services/sarvam";
import {
  startSession,
  runTurn,
  getRecap,
  NAME_QUESTION,
  NAME_REASK,
  THEME_REASK,
} from "@/lib/story/engine";
import { openSession } from "@/lib/story/session";
import { getTheme } from "@/lib/themes";
import { fillSlots } from "@/lib/story/text";
import { englishWordsUsed } from "@/lib/story/english";
import { DISCLOSURE_LINE, SAFE_NANI_LINE } from "@/lib/story/safety";
import { signLine, verifyLine } from "@/lib/story/voiced";
import type { TurnResult } from "@/lib/types";

const mockReply = vi.mocked(naniReply);
const mockStt = vi.mocked(transcribe);
const theme = getTheme("elephant-river")!;
const step = (id: string) => theme.steps.find((s) => s.id === id)!;

const gem = (naniLine: string, over: Partial<{ stepDone: boolean; offTopic: boolean; choice: string }> = {}) => ({
  naniLine,
  stepDone: false,
  offTopic: false,
  source: "gemini" as const,
  ...over,
});

/** A client's view of one story: it holds the newest sealed token, like useNani does. */
type Story = { token: string };

function begin(): Story {
  return { token: startSession().sessionToken };
}

async function turn(story: Story, input: Parameters<typeof runTurn>[1]): Promise<TurnResult> {
  const r = await runTurn(story.token, input);
  if (r === "not_found") throw new Error("not_found");
  story.token = r.sessionToken;
  return r;
}

/** The session inside the story's current token. */
function getSession(story: Story) {
  return openSession(story.token);
}

/** Fresh session already in the story phase at the opening step. */
async function storyStart(): Promise<Story> {
  const sessionId = begin();
  await turn(sessionId, { text: "मेरा नाम Aarav है" });
  await turn(sessionId, { choiceId: "elephant-river" });
  return sessionId;
}

beforeEach(() => {
  mockReply.mockReset();
  mockReply.mockResolvedValue(null);
  mockStt.mockReset();
  mockStt.mockResolvedValue(null);
  delete process.env.SARVAM_API_KEY;
});
afterEach(() => {
  delete process.env.SARVAM_API_KEY;
});

describe("startSession", () => {
  it("starts in name with the name question and no choices", () => {
    const r = startSession();
    expect(r.phase).toBe("name");
    expect(r.naniLine).toBe(NAME_QUESTION);
    expect(r.choices).toEqual([]);
    expect(r.ttsUrl).toBeNull();
    expect(openSession(r.sessionToken)?.phase).toBe("name");
  });

  it("reports llm 'fixed', not a fallback, for engine-owned lines", async () => {
    const start = startSession();
    expect(start.sources.llm).toBe("fixed");
    const story = { token: start.sessionToken };
    const reask = await turn(story, { text: "" });
    expect(reask.sources.llm).toBe("fixed");
    const themes = await turn(story, { text: "Aarav" });
    expect(themes.sources.llm).toBe("fixed");
    const opening = await turn(story, { choiceId: "elephant-river" });
    expect(opening.sources.llm).toBe("fixed");
  });

  it("ttsUrl is set when the Sarvam key exists", () => {
    process.env.SARVAM_API_KEY = "k";
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const r = startSession();
      const exp = 1_000_000 + 60 * 60 * 1000;
      expect(r.ttsUrl).toBe(
        `/api/tts?text=${encodeURIComponent(NAME_QUESTION)}&exp=${exp}&sig=${signLine(NAME_QUESTION, exp)}`,
      );
      const q = new URL(r.ttsUrl!, "http://x").searchParams;
      expect(verifyLine(NAME_QUESTION, q.get("sig"), q.get("exp"))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("name phase", () => {
  it("captures the name and moves to pickTheme with themes", async () => {
    const sessionId = begin();
    const r = await turn(sessionId, { text: "मेरा नाम Aarav है" });
    expect(getSession(sessionId)!.childName).toBe("Aarav");
    expect(r.phase).toBe("pickTheme");
    expect(r.naniLine).toContain("Aarav");
    expect(r.themes?.length).toBe(5);
    expect(r.themes?.[0]).toEqual({ id: "elephant-river", icon: "🐘", title: theme.title.hi });
    expect(mockReply).not.toHaveBeenCalled();
  });

  it("empty text re-asks and stays in name", async () => {
    const sessionId = begin();
    const r = await turn(sessionId, { text: "" });
    expect(r.phase).toBe("name");
    expect(r.naniLine).toBe(NAME_REASK);
  });
});

describe("theme pick", () => {
  it("choiceId starts the story at opening with the scripted opening line", async () => {
    const sessionId = begin();
    await turn(sessionId, { text: "मेरा नाम Aarav है" });
    const r = await turn(sessionId, { choiceId: "elephant-river" });
    expect(r.phase).toBe("story");
    expect(r.stepId).toBe("opening");
    expect(r.naniLine).toBe(fillSlots(step("opening").scripted[0], { childName: "Aarav" }));
    expect(r.choices).toEqual(step("opening").choices);
  });

  it("spoken 'haathi wali' picks the elephant theme", async () => {
    const sessionId = begin();
    await turn(sessionId, { text: "Aarav" });
    const r = await turn(sessionId, { text: "haathi wali" });
    expect(r.phase).toBe("story");
    expect(r.stepId).toBe("opening");
    expect(getSession(sessionId)!.themeId).toBe("elephant-river");
  });

  it("unknown theme re-asks", async () => {
    const sessionId = begin();
    await turn(sessionId, { text: "Aarav" });
    const r = await turn(sessionId, { text: "pata nahi" });
    expect(r.phase).toBe("pickTheme");
    expect(r.naniLine).toBe(THEME_REASK);
    expect(r.themes?.length).toBe(5);
  });
});

describe("story turns", () => {
  it("uses the Gemini line when naniReply returns one", async () => {
    const id = await storyStart();
    mockReply.mockResolvedValueOnce(gem("वाह, गज्जू! अब आगे क्या हुआ?"));
    const r = await turn(id, { text: "gajju" });
    expect(r.naniLine).toBe("वाह, गज्जू! अब आगे क्या हुआ?");
    expect(r.sources.llm).toBe("gemini");
    expect(mockReply).toHaveBeenCalledTimes(1);
  });

  it("falls back to the scripted line with slots filled when Gemini fails", async () => {
    const id = await storyStart();
    const r = await turn(id, { text: "gajju" });
    expect(r.sources.llm).toBe("scripted");
    // opening answered -> now at friend, whose scripted line uses {heroName}
    expect(r.stepId).toBe("friend");
    expect(r.naniLine).toBe(fillSlots(step("friend").scripted[0], { heroName: "गज्जू" }));
    expect(r.naniLine).toContain("गज्जू");
  });

  it("silence re-asks with the step's reask and does not call Gemini", async () => {
    const id = await storyStart();
    const r = await turn(id, { text: "   " });
    expect(r.naniLine).toBe(fillSlots(step("opening").reask, {}));
    expect(r.sources.llm).toBe("fixed");
    expect(r.stepId).toBe("opening");
    expect(mockReply).not.toHaveBeenCalled();
    expect(getSession(id)!.misses).toBe(1);
  });

  it("audio with STT unavailable re-asks without counting a miss or advancing", async () => {
    const id = await storyStart();
    const before = getSession(id)!;
    const r = await turn(id, { audio: new Blob(["x"], { type: "audio/webm" }) });
    expect(r.sources.stt).toBe("unavailable");
    expect(r.sources.llm).toBe("fixed");
    expect(r.naniLine).toBe(fillSlots(step("opening").reask, {}));
    expect(r.stepId).toBe("opening");
    const after = getSession(id)!;
    expect(after.misses).toBe(before.misses);
    expect(after.stepIndex).toBe(before.stepIndex);
    expect(mockReply).not.toHaveBeenCalled();
    await turn(id, { audio: new Blob(["x"], { type: "audio/webm" }) });
    expect(getSession(id)!.misses).toBe(0);
    expect(getSession(id)!.stepIndex).toBe(0);
  });

  it("audio with STT unavailable in the name phase keeps asking the name", async () => {
    const sessionId = begin();
    const r = await turn(sessionId, { audio: new Blob(["x"], { type: "audio/webm" }) });
    expect(r.phase).toBe("name");
    expect(r.naniLine).toBe(NAME_REASK);
    expect(r.sources).toEqual({ stt: "unavailable", llm: "fixed" });
    expect(getSession(sessionId)!.misses).toBe(0);
  });

  it("two silences auto-pick the first choice and move on", async () => {
    const id = await storyStart();
    await turn(id, { text: "" });
    const r = await turn(id, { text: "" });
    expect(r.stepId).toBe("friend");
    const s = getSession(id)!;
    expect(s.slots.heroName).toBe("गज्जू");
    expect(r.naniLine).toContain("गज्जू");
  });

  it("first opening answer sets heroName from a free name", async () => {
    const id = await storyStart();
    await turn(id, { text: "Bholu" });
    expect(getSession(id)!.slots.heroName).toBe("Bholu");
  });

  it("choiceId sets slots[stepId] and friend choice sets {choice}", async () => {
    const id = await storyStart();
    await turn(id, { choiceId: "motu" });
    let s = getSession(id)!;
    expect(s.slots.opening).toBe("मोटू");
    expect(s.slots.heroName).toBe("मोटू");
    const r = await turn(id, { text: "uska dost monkey tha" });
    s = getSession(id)!;
    expect(s.slots.friend).toBe("बंदर");
    expect(s.slots.choice).toBe("बंदर");
    expect(r.naniLine).toContain("बंदर");
  });

  it("validates Gemini's choice against the step's choices", async () => {
    const id = await storyStart();
    await turn(id, { text: "gajju" });
    mockReply.mockResolvedValueOnce(gem("अच्छा! फिर क्या हुआ?", { stepDone: true, choice: "मगरमच्छ" }));
    await turn(id, { text: "koi bhi" });
    // invalid Gemini choice -> first choice label
    expect(getSession(id)!.slots.choice).toBe("बंदर");
  });

  describe("stepDone safety net", () => {
    async function atFriend(): Promise<Story> {
      const id = await storyStart();
      await turn(id, { text: "gajju" }); // scripted path -> friend step
      expect(getSession(id)!.stepIndex).toBe(1);
      return id;
    }
    it("ignores Gemini's stepDone on a one-word reply with no choice", async () => {
      const id = await atFriend();
      mockReply.mockResolvedValueOnce(gem("अच्छा! उसका friend कौन है?", { stepDone: true }));
      const r = await turn(id, { text: "हाँ" });
      expect(r.stepId).toBe("friend");
    });
    it("one-word reply that matches a choice still advances", async () => {
      const id = await atFriend();
      mockReply.mockResolvedValueOnce(gem("अच्छा! फिर क्या हुआ?", { stepDone: true }));
      const r = await turn(id, { text: "bandar" });
      expect(r.stepId).toBe("problem");
    });
    it("tapped choice advances", async () => {
      const id = await atFriend();
      mockReply.mockResolvedValueOnce(gem("अच्छा! फिर क्या हुआ?", { stepDone: true }));
      const r = await turn(id, { choiceId: "tota" });
      expect(r.stepId).toBe("problem");
    });
    it("a reply of 2+ words trusts Gemini's stepDone", async () => {
      const id = await atFriend();
      mockReply.mockResolvedValueOnce(gem("अच्छा! फिर क्या हुआ?", { stepDone: true }));
      const r = await turn(id, { text: "एक प्यारा हिरण" });
      expect(r.stepId).toBe("problem");
    });
    it("opening: a one-word hero name counts as an answer", async () => {
      const id = await storyStart();
      mockReply.mockResolvedValueOnce(gem("वाह, Bholu! उसका friend कौन है?", { stepDone: true }));
      const r = await turn(id, { text: "Bholu" });
      expect(r.stepId).toBe("friend");
    });
  });

  it("accepts a valid Gemini choice", async () => {
    const id = await storyStart();
    await turn(id, { text: "gajju" });
    mockReply.mockResolvedValueOnce(gem("अच्छा! फिर क्या हुआ?", { stepDone: true, choice: "तोता" }));
    await turn(id, { text: "woh hara wala" });
    expect(getSession(id)!.slots.choice).toBe("तोता");
  });

  it("uses STT on audio input and reports the source", async () => {
    const id = await storyStart();
    mockStt.mockResolvedValueOnce("gajju");
    const r = await turn(id, { audio: new Blob(["x"]), mimeType: "audio/webm", durationMs: 2500 });
    expect(mockStt).toHaveBeenCalledWith(expect.any(Blob), "audio/webm");
    expect(r.transcript).toBe("gajju");
    expect(r.sources.stt).toBe("sarvam");
    expect(getSession(id)!.spokenMs).toBe(2500);
  });
});

describe("safety", () => {
  it("disclosure ends the session gently and flags the exact words", async () => {
    const id = await storyStart();
    const r = await turn(id, { text: "papa maarte hain" });
    expect(r.naniLine).toBe(DISCLOSURE_LINE);
    expect(r.phase).toBe("disclosure-ended");
    expect(mockReply).not.toHaveBeenCalled();
    const recap = getRecap(id.token);
    expect(recap).not.toBe("not_found");
    if (recap !== "not_found") {
      expect(recap.flags).toContainEqual({ kind: "disclosure", words: "papa maarte hain" });
    }
  });

  it("disclosure is caught in the name phase too", async () => {
    const sessionId = begin();
    const r = await turn(sessionId, { text: "papa maarte hain" });
    expect(r.phase).toBe("disclosure-ended");
    expect(r.naniLine).toBe(DISCLOSURE_LINE);
  });

  it("replaces a disclosure-like Nani line with the safe line plus the scripted line", async () => {
    const id = await storyStart();
    mockReply.mockResolvedValueOnce(gem("पापा मारते हैं क्या?"));
    const r = await turn(id, { text: "gajju" });
    expect(r.naniLine.startsWith(SAFE_NANI_LINE)).toBe(true);
    expect(r.naniLine).not.toContain("मारते");
    expect(r.naniLine.length).toBeGreaterThan(SAFE_NANI_LINE.length);
  });

  it("offTopic twice in a row uses the safe line", async () => {
    const id = await storyStart();
    mockReply.mockResolvedValueOnce(gem("अच्छा! पर हाथी का क्या हुआ?", { offTopic: true }));
    const r1 = await turn(id, { text: "cricket khelna hai" });
    expect(r1.naniLine).toBe("अच्छा! पर हाथी का क्या हुआ?");
    mockReply.mockResolvedValueOnce(gem("अच्छा! पर हाथी का क्या हुआ ना?", { offTopic: true }));
    const r2 = await turn(id, { text: "cricket cricket" });
    expect(r2.naniLine.startsWith(SAFE_NANI_LINE)).toBe(true);
  });
});

describe("fix round 1", () => {
  it("offTopic streak lives on the session and resets after a scripted turn", async () => {
    const id = await storyStart();
    mockReply.mockResolvedValueOnce(gem("अच्छा! पर हाथी का क्या हुआ?", { offTopic: true }));
    await turn(id, { text: "cricket khelna hai" });
    expect(getSession(id)!.offTopicStreak).toBe(1);
    // Gemini fails -> scripted turn resets the streak
    await turn(id, { text: "kuch bhi" });
    expect(getSession(id)!.offTopicStreak).toBe(0);
    mockReply.mockResolvedValueOnce(gem("अच्छा! पर बंदर का क्या हुआ?", { offTopic: true }));
    const r = await turn(id, { text: "cricket phir se" });
    // only one in a row again, so Gemini's line is kept
    expect(r.naniLine).toBe("अच्छा! पर बंदर का क्या हुआ?");
    expect(getSession(id)!.offTopicStreak).toBe(1);
  });

  it("a stale choiceId re-asks without counting a miss", async () => {
    const id = await storyStart();
    const r = await turn(id, { choiceId: "bandar" }); // a friend-step choice while at opening
    expect(r.stepId).toBe("opening");
    expect(r.naniLine).toBe(fillSlots(step("opening").reask, {}));
    expect(getSession(id)!.misses).toBe(0);
    expect(r.sources.llm).toBe("fixed");
    expect(mockReply).not.toHaveBeenCalled();
  });

  it("final step ends the story even when Gemini says stepDone:false", async () => {
    // maxTurns 1 would end it anyway; raise it so only the final-step rule can.
    const ending = step("ending");
    const saved = ending.maxTurns;
    ending.maxTurns = 3;
    onTestFinished(() => {
      ending.maxTurns = saved;
    });
    const id = await storyStart();
    for (const text of ["gajju", "bandar", "pul", "patthar", "help", "party"]) await turn(id, { text });
    expect(getSession(id)!.phase).toBe("story");
    expect(getSession(id)!.stepIndex).toBe(theme.steps.length - 1);
    mockReply.mockResolvedValueOnce(gem("और इस तरह कहानी पूरी हुई, शाबाश!", { stepDone: false }));
    const r = await turn(id, { text: "brave haathi" });
    expect(r.phase).toBe("done");
    expect(r.naniLine).toBe("और इस तरह कहानी पूरी हुई, शाबाश!");
    expect(mockReply.mock.calls.at(-1)![1]).toBe(true);
  });
});

describe("ending and recap", () => {
  async function playScripted(id: Story) {
    const answers = ["gajju", "bandar", "pul banao", "patthar rakho", "help bulao friend", "party", "brave haathi"];
    let r: TurnResult | undefined;
    for (const text of answers) r = await turn(id, { text });
    return r!;
  }

  it("no keys at all: a whole story with text only reaches done on scripted lines", async () => {
    const sessionId = begin();
    await turn(sessionId, { text: "मेरा नाम Aarav है" });
    await turn(sessionId, { text: "haathi" });
    const r = await playScripted(sessionId);
    expect(r.phase).toBe("done");
    expect(r.choices).toEqual([]);
    expect(r.sources.llm).toBe("scripted");
    expect(r.naniLine).toMatch(/[ऀ-ॿ]/);
  });

  it("recap englishWords match englishWordsUsed and storyTitle is the ending answer", async () => {
    const id = await storyStart();
    await playScripted(id);
    const s = getSession(id)!;
    const recap = getRecap(id.token);
    if (recap === "not_found") throw new Error("not found");
    const expected = englishWordsUsed(s.childTranscripts, theme.targetWords);
    expect(recap.englishWords).toEqual(expected.words);
    expect(recap.targetHits).toEqual(expected.targetHits);
    expect(recap.englishWords).toContain("help");
    expect(recap.childName).toBe("Aarav");
    expect(recap.storyTitle).toBe("छोटा brave हाथी");
    expect(recap.flags).toEqual([]);
  });

  it("turns after done return done without calling Gemini", async () => {
    const id = await storyStart();
    await playScripted(id);
    mockReply.mockClear();
    const r = await turn(id, { text: "aur sunao" });
    expect(r.phase).toBe("done");
    expect(mockReply).not.toHaveBeenCalled();
  });
});

describe("not found", () => {
  it("unknown or empty token -> not_found", async () => {
    expect(await runTurn("nope", { text: "hi" })).toBe("not_found");
    expect(await runTurn("", { text: "hi" })).toBe("not_found");
    expect(getRecap("nope")).toBe("not_found");
  });

  it("a tampered token -> not_found", async () => {
    const story = await storyStart();
    const t = story.token;
    const i = Math.floor(t.length / 2);
    const bad = t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
    expect(await runTurn(bad, { text: "gajju" })).toBe("not_found");
    expect(getRecap(bad)).toBe("not_found");
  });

  it("a token older than 1 hour -> not_found", async () => {
    vi.useFakeTimers();
    try {
      const story = await storyStart();
      vi.setSystemTime(Date.now() + 61 * 60 * 1000);
      expect(await runTurn(story.token, { text: "gajju" })).toBe("not_found");
      expect(getRecap(story.token)).toBe("not_found");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("stateless sessions", () => {
  it("a fresh module instance (another server) continues the same story", async () => {
    const story = await storyStart();
    await turn(story, { text: "gajju" });
    vi.resetModules();
    const fresh = await import("@/lib/story/engine");
    const r = await fresh.runTurn(story.token, { text: "bandar" });
    if (r === "not_found") throw new Error("not_found");
    expect(r.stepId).toBe("problem");
    expect(openSession(r.sessionToken)!.slots.choice).toBe("बंदर");
  });

  it("every reply carries a new token; old tokens are not mutated", async () => {
    const story = await storyStart();
    const before = story.token;
    const r = await turn(story, { text: "gajju" });
    expect(r.sessionToken).not.toBe(before);
    expect(openSession(before)!.stepIndex).toBe(0);
    expect(openSession(r.sessionToken)!.stepIndex).toBe(1);
  });

  it("a full 12-turn story with long Gemini lines keeps the token under 16 KB", async () => {
    // A long, realistic Nani line (~25 words, Devanagari with English words).
    const line = "वाह बेटा, कितना brave idea है! अब हमारा हाथी river के पास जाकर अपने friend बंदर के साथ क्या करेगा, बताओ ना?";
    mockReply.mockResolvedValue(gem(line, { stepDone: false }));
    const story = await storyStart();
    const child = "मुझे लगता है कि हाथी अपने दोस्त के साथ river पार करेगा और सबकी help करेगा क्योंकि वो बहुत brave है";
    let turns = 0;
    let r: TurnResult | undefined;
    while (getSession(story)!.phase === "story" && turns < 20) {
      r = await turn(story, { text: `${child} ${turns}` });
      turns++;
    }
    expect(r!.phase).toBe("done");
    expect(turns).toBe(12);
    const s = getSession(story)!;
    expect(s.history.length).toBeLessThanOrEqual(12);
    expect(s.childTranscripts.length).toBe(13); // name + 12 story turns (the theme was tapped)
    console.log(`token after a full story: ${story.token.length} chars`);
    expect(story.token.length).toBeLessThan(16 * 1024);
    const recap = getRecap(story.token);
    expect(recap).not.toBe("not_found");
  });
});
