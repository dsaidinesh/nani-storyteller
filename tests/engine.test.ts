import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/services/gemini", () => ({ naniReply: vi.fn(async () => null) }));
vi.mock("@/lib/services/sarvam", () => ({
  transcribe: vi.fn(async () => null),
  ttsStream: vi.fn(async () => null),
  ttsWav: vi.fn(async () => null),
}));

import { naniReply } from "@/lib/services/gemini";
import { transcribe } from "@/lib/services/sarvam";
import { startSession, runTurn, getRecap, NAME_QUESTION, LINES, CONTINUE_CHOICE } from "@/lib/story/engine";
import { openSession, sealSession } from "@/lib/story/session";
import { chunkAt, chunkText, getStory, listStories } from "@/lib/stories";
import { fillSlots } from "@/lib/story/text";
import { DISCLOSURE_LINE, SAFE_NANI_LINE } from "@/lib/story/safety";
import { unpackLine, verifyLine } from "@/lib/story/voiced";
import type { Narration, Session, TurnResult } from "@/lib/types";

const mockReply = vi.mocked(naniReply);
const mockStt = vi.mocked(transcribe);
const crow = getStory("clever-crow")!;

type Tell = Extract<Narration, { mode: "tell" }>;
type Talk = Extract<Narration, { mode: "talk" }>;

const gem = (over: Partial<Tell> = {}): Tell => ({
  mode: "tell",
  intent: "answer",
  reaction: "Wonderful thinking!",
  understood: true,
  telling: "Gemini retold this part. What next?",
  source: "gemini",
  ...over,
});

const talk = (line: string | null, intent: Talk["intent"] = "question"): Talk => ({ mode: "talk", intent, talk: line, source: "gemini" });

/** A client's view of one story: it holds the newest sealed token, like useNani does. */
type Play = { token: string };

function begin(): Play {
  return { token: startSession().sessionToken };
}

/** A session locked to `lang` (as a parent's main language would set it). */
function beginIn(lang: Session["lang"]): Play {
  const s = openSession(startSession().sessionToken)!;
  return { token: sealSession({ ...s, lang }) };
}

async function turn(p: Play, input: Parameters<typeof runTurn>[1]): Promise<TurnResult> {
  const r = await runTurn(p.token, input);
  if (r === "not_found") throw new Error("not_found");
  p.token = r.sessionToken;
  return r;
}

const session = (p: Play) => openSession(p.token)!;

/** Stored text of the chunk starting at segment `i`, as Nani tells it. */
const stored = (i: number, key: "en" | "hi" = "en", name = "Aarav") => chunkText(crow, chunkAt(crow, i)!, key, name);

/** In the clever-crow story, past the name and the pick (first chunk told, its pause open). */
async function crowStart(name = "My name is Aarav", lang: Session["lang"] = "en"): Promise<{ p: Play; first: TurnResult }> {
  const p = lang === "en" ? begin() : beginIn(lang);
  await turn(p, { text: name });
  const first = await turn(p, { choiceId: "clever-crow" });
  return { p, first };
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
  it("starts in English in the name phase with no choices", () => {
    const r = startSession();
    expect(r.phase).toBe("name");
    expect(r.lang).toBe("en");
    expect(r.naniLine).toBe(NAME_QUESTION);
    expect(NAME_QUESTION).toBe("Hello, my little one! I am your Nani. What is your name?");
    expect(r.choices).toEqual([]);
    expect(r.stories).toBeUndefined();
    expect(r.sources).toEqual({ stt: "none", llm: "fixed" });
    expect(r.ttsUrl).toBeNull();
  });

  it("ttsUrl is signed for the line and its language when the Sarvam key exists", () => {
    process.env.SARVAM_API_KEY = "k";
    const r = startSession();
    const u = new URL(r.ttsUrl!, "http://x");
    expect(u.searchParams.get("lang")).toBe("en");
    expect(unpackLine(u.searchParams.get("z"))).toBe(NAME_QUESTION);
    expect(verifyLine(NAME_QUESTION, "en", u.searchParams.get("sig"), u.searchParams.get("exp"))).toBe(true);
    expect(verifyLine(NAME_QUESTION, "hi", u.searchParams.get("sig"), u.searchParams.get("exp"))).toBe(false);
  });
});

describe("name and story pick", () => {
  it.each(["My name is Aarav", "I am Aarav", "I'm Aarav", "Aarav"])("%s -> pickStory in English", async (said) => {
    const p = begin();
    const r = await turn(p, { text: said });
    expect(r.phase).toBe("pickStory");
    expect(r.lang).toBe("en");
    expect(session(p).childName).toBe("Aarav");
    expect(r.naniLine).toMatch(/^What a lovely name, Aarav! Which story shall Nani tell you tonight\?/);
    for (const s of listStories()) expect(r.naniLine).toContain(s.title.en);
    expect(r.stories).toEqual(listStories().map((s) => ({ id: s.id, icon: s.icon, title: s.title.en })));
    expect(r.sources.llm).toBe("fixed");
  });

  it("a Hindi session answers in Hindi; the story cards stay English", async () => {
    const p = beginIn("hi");
    const r = await turn(p, { text: "मेरा नाम आरव है" });
    expect(r.lang).toBe("hi");
    expect(r.naniLine).toContain("वाह आरव");
    expect(r.naniLine).toContain("चतुर कौआ");
    expect(r.stories!.map((s) => s.title)).toContain("The Clever Crow");
  });

  it("empty text re-asks the name and stays in English", async () => {
    const p = begin();
    const r = await turn(p, { text: "" });
    expect(r.phase).toBe("name");
    expect(r.naniLine).toBe(LINES.nameReask.en);
  });

  it("a story card tap starts the story: welcome + first chunk + its pause question", async () => {
    const { p, first } = await crowStart();
    expect(first.phase).toBe("story");
    expect(first.segmentId).toBe("s2");
    expect(first.naniLine).toBe(`${fillSlots(LINES.picked.en, { title: "The Clever Crow", childName: "Aarav" })} ${stored(0)}`);
    expect(first.naniLine.endsWith("What do you think is inside the pot?")).toBe(true);
    expect(first.choices).toEqual([
      { id: "water", icon: "💧", label: "Water" },
      { id: "nothing", icon: "🫙", label: "Nothing" },
      CONTINUE_CHOICE,
    ]);
    expect(first.sources.llm).toBe("scripted");
    expect(session(p)).toMatchObject({ segmentIndex: 2, pausesAsked: 1, answered: 0 });
  });

  it.each([
    ["the crow one please", "clever-crow"],
    ["haathi wali kahani", "elephant-river"],
    ["बंदर", "monkey-crocodile"],
  ])("voice pick: %s", async (said, id) => {
    const p = begin();
    await turn(p, { text: "Aarav" });
    const r = await turn(p, { text: said });
    expect(r.phase).toBe("story");
    expect(session(p).storyId).toBe(id);
  });

  it("an unknown story re-asks in the session's language, whatever the child speaks", async () => {
    const p = begin();
    await turn(p, { text: "My name is Aarav" });
    expect((await turn(p, { text: "a dragon story" })).naniLine).toBe(LINES.storyReask.en);
    const r = await turn(p, { text: "मुझे ड्रैगन वाली" });
    expect(r.phase).toBe("pickStory");
    expect(r.naniLine).toBe(LINES.storyReask.en);
    const h = beginIn("hi");
    await turn(h, { text: "My name is Aarav" });
    expect((await turn(h, { text: "a dragon story" })).naniLine).toBe(LINES.storyReask.hi);
  });
});

describe("scripted narration (no keys)", () => {
  it("plays a whole story end to end in English and closes with the moral and good night", async () => {
    const { p, first } = await crowStart();
    const lines = [first.naniLine];
    // "Can crows swim?" at the open pause gets one scripted talk turn; "go on" then moves the story.
    const answers = ["I think there is water in the pot", "He felt very sad", "Can crows swim?", "go on", "He dropped stones"];
    let r = first;
    for (const a of answers) {
      r = await turn(p, { text: a });
      lines.push(r.naniLine);
    }
    expect(r.phase).toBe("done");
    expect(r.choices).toEqual([]);
    expect(lines[1]).toBe(`${fillSlots(LINES.predict.en, { childName: "Aarav" })} ${stored(2)}`);
    expect(lines[2]).toBe(`${fillSlots(LINES.feeling.en, { childName: "Aarav" })} ${stored(3)}`);
    expect(lines[3]).toBe(LINES.talkScripted.en);
    expect(lines[4]).toBe(`${LINES.continueTap.en} ${stored(5)}`);
    expect(lines[5]).toBe(`${fillSlots(LINES.recallHit.en, { childName: "Aarav" })} ${stored(6)}`);
    expect(lines[5]).toContain(crow.moral.en);
    expect(lines[5].endsWith("Good night, Aarav. Sweet dreams!")).toBe(true);
    // Every stored segment was told exactly once, in order.
    const all = lines.join(" ");
    let at = 0;
    for (const s of crow.segments) {
      const i = all.indexOf(s.text.en, at);
      expect(i).toBeGreaterThan(-1);
      at = i;
    }
    for (const l of lines) expect(l).not.toMatch(/[ऀ-ॿ]/);
    expect(mockReply).toHaveBeenCalledTimes(6); // the pick and each answer asked Gemini (no key -> null)
    expect(session(p).childQuestions).toBe(1);
  });

  it.each(listStories().map((s) => s.id))("%s reaches done on scripted lines with 'Tell me more' taps", async (id) => {
    const p = begin();
    await turn(p, { text: "Aarav" });
    let r = await turn(p, { choiceId: id });
    let guard = 0;
    while (r.phase === "story" && guard++ < 12) {
      expect(r.choices.at(-1)).toEqual(CONTINUE_CHOICE);
      r = await turn(p, { choiceId: CONTINUE_CHOICE.id });
    }
    expect(r.phase).toBe("done");
    const story = getStory(id)!;
    expect(r.naniLine).toContain(story.moral.en);
    const s = session(p);
    expect(s.pausesAsked).toBe(story.segments.filter((g) => g.pause).length);
    expect(s.answered).toBe(0); // "Tell me more" is not an answer
  });

  it("recall: a matched expect word is praised, a miss gets a kind 'Good try'", async () => {
    const { p } = await crowStart();
    for (const a of ["water", "sad", "go on"]) await turn(p, { text: `I say ${a}` });
    const branch = { token: p.token };
    const hit = await turn(p, { text: "pathar dale" });
    // Two words are too few to switch language: the praise stays English.
    expect(hit.naniLine.startsWith(fillSlots(LINES.recallHit.en, { childName: "Aarav" }))).toBe(true);
    const miss = await turn(branch, { text: "I think he dropped some leaves" });
    expect(miss.naniLine.startsWith("Good try, Aarav!")).toBe(true);
    expect(miss.naniLine).not.toMatch(/wrong|no,/i);
  });

  it("a picture tap answers the pause, counts, and keeps the language", async () => {
    const { p } = await crowStart();
    const r = await turn(p, { choiceId: "water" });
    expect(r.segmentId).toBe("s3");
    expect(r.lang).toBe("en");
    expect(session(p).answered).toBe(1);
    expect(session(p).history.some((h) => h.who === "child" && h.text === "Water")).toBe(true);
  });

  it("a stale tap (a button from another pause) re-asks the question, nothing counted", async () => {
    const { p } = await crowStart();
    const r = await turn(p, { choiceId: "stones" });
    expect(r.naniLine).toBe(crow.segments[1].pause!.question.en);
    expect(r.sources.llm).toBe("fixed");
    expect(session(p)).toMatchObject({ segmentIndex: 2, answered: 0, pauseSilences: 0 });
  });
});

describe("silence at a pause", () => {
  it("first silence checks in kindly, the second goes on with the story (not answered)", async () => {
    const { p } = await crowStart();
    const once = await turn(p, { text: "" });
    expect(once.naniLine).toBe(`Are you still with me, Aarav? ${crow.segments[1].pause!.question.en}`);
    expect(once.segmentId).toBe("s2");
    expect(once.sources.llm).toBe("fixed");
    expect(session(p).pauseSilences).toBe(1);
    const twice = await turn(p, { text: "" });
    expect(twice.naniLine).toBe(`${LINES.moveOn.en} ${stored(2)}`);
    expect(twice.segmentId).toBe("s3");
    expect(session(p)).toMatchObject({ pauseSilences: 0, answered: 0, pausesAsked: 2 });
    expect(mockReply).toHaveBeenCalledTimes(1); // only the pick; silence never asks Gemini
  });

  it("an answer after one silence resets the count for the next pause", async () => {
    const { p } = await crowStart();
    await turn(p, { text: "" });
    await turn(p, { text: "water!" });
    expect(session(p).pauseSilences).toBe(0);
    const r = await turn(p, { text: "" });
    expect(r.naniLine.startsWith("Are you still with me")).toBe(true);
  });

  it("audio with STT unavailable asks the question again without counting a silence", async () => {
    mockStt.mockResolvedValue(null);
    const { p } = await crowStart();
    const r = await turn(p, { audio: new Blob(["x"], { type: "audio/webm" }), durationMs: 900 });
    expect(r.sources.stt).toBe("unavailable");
    expect(r.naniLine).toBe(crow.segments[1].pause!.question.en);
    expect(session(p)).toMatchObject({ pauseSilences: 0, segmentIndex: 2, spokenMs: 0 });
  });

  it("audio with STT unavailable in the name phase keeps asking the name", async () => {
    const p = begin();
    const r = await turn(p, { audio: new Blob(["x"]), durationMs: 900 });
    expect(r.phase).toBe("name");
    expect(r.naniLine).toBe(LINES.nameReask.en);
  });

  it("uses STT on audio input, counts spoken time and reports the source", async () => {
    mockStt.mockResolvedValue("My name is Aarav");
    const p = begin();
    const r = await turn(p, { audio: new Blob(["x"], { type: "audio/webm" }), mimeType: "audio/webm", durationMs: 1500 });
    expect(r.sources.stt).toBe("sarvam");
    expect(r.transcript).toBe("My name is Aarav");
    expect(session(p).spokenMs).toBe(1500);
  });
});

describe("language mirroring mid-story", () => {
  it("the session language never changes: Hindi, Hinglish, taps and silence all keep it", async () => {
    const { p, first } = await crowStart();
    expect(first.lang).toBe("en");
    const hi = await turn(p, { text: "मुझे लगता है उसमें पानी है" });
    expect(hi.lang).toBe("en");
    expect(hi.naniLine).toBe(`${fillSlots(LINES.predict.en, { childName: "Aarav" })} ${stored(2)}`);
    const quiet = await turn(p, { text: "" });
    expect(quiet.lang).toBe("en");
    const mix = await turn(p, { text: "वो बहुत sad था, very very sad" });
    expect(mix.lang).toBe("en");
    const tap = await turn(p, { choiceId: CONTINUE_CHOICE.id });
    expect(tap.lang).toBe("en");
  });

  it("a Hindi session stays Hindi when the child answers in English", async () => {
    const { p, first } = await crowStart("My name is Aarav", "hi");
    expect(first.lang).toBe("hi");
    const r = await turn(p, { text: "I think there is water in the pot" });
    expect(r.lang).toBe("hi");
    expect(r.naniLine).toBe(`${fillSlots(LINES.predict.hi, { childName: "Aarav" })} ${stored(2, "hi")}`);
    const quiet = await turn(p, { text: "" });
    expect(quiet.naniLine.startsWith("Aarav, तुम मेरे साथ हो ना?")).toBe(true);
  });
});

describe("Gemini narration (mocked naniReply)", () => {
  it("uses reaction + telling and asks with the session's language and the right event", async () => {
    const { p } = await crowStart();
    mockReply.mockResolvedValueOnce(gem());
    const r = await turn(p, { text: "Maybe water?" });
    expect(r.naniLine).toBe("Wonderful thinking! Gemini retold this part. What next?");
    expect(r.sources.llm).toBe("gemini");
    expect(r.segmentId).toBe("s3");
    const prompt = mockReply.mock.calls.at(-1)![0];
    expect(prompt.check.lang).toBe("en");
    expect(prompt.check.question).toBe(crow.segments[2].pause!.question.en);
    expect(prompt.user).toContain("<child_speech>Maybe water?</child_speech>");
    expect(session(p).answered).toBe(1);
  });

  it("a chat that is told on (tell reply with intent chat) moves the story, but is not counted as answered", async () => {
    const { p } = await crowStart();
    mockReply.mockResolvedValue(gem({ intent: "chat", reaction: "Ice cream sounds yummy! Now, back to our crow." }));
    const r1 = await turn(p, { text: "I like ice cream" });
    const r2 = await turn(p, { text: "and cartoons" });
    expect(r1.segmentId).toBe("s3");
    expect(r2.segmentId).toBe("s5");
    expect(session(p).answered).toBe(0);
  });

  it("the recap reports engagement, the child's words, English words and the moral", async () => {
    const { p } = await crowStart();
    await turn(p, { text: "There is water in the pot" });
    mockReply.mockResolvedValueOnce(gem({ intent: "chat" }));
    await turn(p, { text: "I like trains" });
    await turn(p, { text: "" });
    await turn(p, { text: "" });
    await turn(p, { text: "He dropped a stone, he was clever" });
    const recap = getRecap(p.token);
    if (recap === "not_found") throw new Error("not_found");
    expect(recap).toMatchObject({
      childName: "Aarav",
      storyTitle: "The Clever Crow",
      storyIcon: crow.icon,
      moral: crow.moral.en,
      questionsAnswered: 2,
      questionsAsked: 4,
      childQuestions: 1, // the chat about trains
      targetWords: crow.targetWords,
      flags: [],
    });
    expect(recap.childWords).toEqual(["There is water in the pot", "I like trains", "He dropped a stone, he was clever"]);
    expect(recap.targetHits.sort()).toEqual(["clever", "pot", "stone", "water"]);
    expect(recap.englishWords).toEqual(expect.arrayContaining(["water", "pot", "stone", "clever"]));
  });
});

describe("conversation at a pause", () => {
  const firstChoices = [
    { id: "water", icon: "💧", label: "Water" },
    { id: "nothing", icon: "🫙", label: "Nothing" },
    CONTINUE_CHOICE,
  ];
  const lastPrompt = () => mockReply.mock.calls.at(-1)![0];

  it("a question gets a talk turn only: the story does not move and the pause stays open", async () => {
    const { p } = await crowStart();
    const line = "Crows are very clever birds. They can even use sticks as tools! What would you use?";
    mockReply.mockResolvedValueOnce(talk(line));
    const r = await turn(p, { text: "why are crows black?" });
    expect(lastPrompt().check.talkAllowed).toBe(true);
    expect(r.naniLine).toBe(line);
    expect(r.sources.llm).toBe("gemini");
    expect(r.phase).toBe("story");
    expect(r.segmentId).toBe("s2");
    expect(r.choices).toEqual(firstChoices);
    expect(session(p)).toMatchObject({ segmentIndex: 2, pausesAsked: 1, answered: 0, talksAtPause: 1, childQuestions: 1 });
    expect(session(p).history.at(-1)).toEqual({ who: "nani", text: line });
  });

  it("second question talks again; the third goes on with the story; talks reset for the next pause", async () => {
    const { p } = await crowStart();
    mockReply.mockResolvedValueOnce(talk("Crows love shiny things. Shall I go on with the story?"));
    await turn(p, { text: "do crows like shiny things?" });
    mockReply.mockResolvedValueOnce(talk("Some crows live for twenty years! What do you think?"));
    const second = await turn(p, { text: "how long do crows live?" });
    expect(second.segmentId).toBe("s2");
    expect(session(p).talksAtPause).toBe(2);
    mockReply.mockResolvedValueOnce(gem({ intent: "question", reaction: "Crows do sleep in trees." }));
    const third = await turn(p, { text: "where do crows sleep?" });
    expect(lastPrompt().check.talkAllowed).toBe(false);
    expect(lastPrompt().system).toContain("ALWAYS go on with the story");
    expect(third.naniLine).toBe("Crows do sleep in trees. Gemini retold this part. What next?");
    expect(third.segmentId).toBe("s3");
    expect(session(p)).toMatchObject({ talksAtPause: 0, childQuestions: 3, answered: 1 });
    // A fresh pause allows talking again.
    mockReply.mockResolvedValueOnce(talk("Yes, birds feel sad too. Shall I go on with the story?"));
    await turn(p, { text: "can birds feel sad?" });
    expect(lastPrompt().check.talkAllowed).toBe(true);
    expect(session(p)).toMatchObject({ segmentIndex: 3, talksAtPause: 1 });
  });

  it('"go on" after a talk continues the story and counts the pause as answered', async () => {
    const { p } = await crowStart();
    mockReply.mockResolvedValueOnce(talk("Crows are clever. Shall I go on with the story?"));
    await turn(p, { text: "are crows clever?" });
    mockReply.mockResolvedValueOnce(gem({ intent: "continue", reaction: "Here we go." }));
    const r = await turn(p, { text: "go on" });
    expect(r.naniLine).toBe("Here we go. Gemini retold this part. What next?");
    expect(r.segmentId).toBe("s3");
    expect(session(p)).toMatchObject({ answered: 1, childQuestions: 1, talksAtPause: 0 });
  });

  it("chat gets a talk turn too, and a talk line without a question hands the turn back", async () => {
    const { p } = await crowStart();
    mockReply.mockResolvedValueOnce(talk("A puppy at home! Puppies love water too.", "chat"));
    const r = await turn(p, { text: "I have a puppy" });
    expect(r.naniLine).toBe(`A puppy at home! Puppies love water too. ${LINES.goOnAsk.en}`);
    expect(r.segmentId).toBe("s2");
    expect(session(p)).toMatchObject({ talksAtPause: 1, childQuestions: 1 });
  });

  it("an invalid talk line (null) becomes the scripted talk line", async () => {
    const { p } = await crowStart();
    mockReply.mockResolvedValueOnce(talk(null));
    const r = await turn(p, { text: "why is the sky blue?" });
    expect(r.naniLine).toBe(LINES.talkScripted.en);
    expect(r.sources.llm).toBe("scripted");
    expect(r.segmentId).toBe("s2");
    expect(session(p).talksAtPause).toBe(1);
  });

  it("a picture tap never talks", async () => {
    const { p } = await crowStart();
    const r = await turn(p, { choiceId: "water" });
    expect(lastPrompt().check.talkAllowed).toBe(false);
    expect(r.segmentId).toBe("s3");
  });

  describe("scripted (Gemini down)", () => {
    it.each(["why is the pot so big", "can crows swim?", "who made the pot", "कौआ काला क्यों होता है", "ye kaise hua"])(
      "%s -> one scripted talk turn",
      async (said) => {
        const { p } = await crowStart();
        const r = await turn(p, { text: said });
        expect(r.naniLine).toBe(LINES.talkScripted[r.lang === "en" ? "en" : "hi"]);
        expect(r.segmentId).toBe("s2");
        expect(r.choices).toEqual(firstChoices);
        expect(session(p)).toMatchObject({ talksAtPause: 1, childQuestions: 1, segmentIndex: 2 });
      },
    );

    it("a second question goes on with the story (the fixed line is said once per pause)", async () => {
      const { p } = await crowStart();
      await turn(p, { text: "why is the pot so big?" });
      const r = await turn(p, { text: "why is it so deep?" });
      expect(r.naniLine).toBe(`${fillSlots(LINES.predict.en, { childName: "Aarav" })} ${stored(2)}`);
      expect(r.segmentId).toBe("s3");
      expect(session(p)).toMatchObject({ talksAtPause: 0, childQuestions: 2, answered: 1 });
    });

    it("a plain answer (and 'because' in Hindi) is not a question", async () => {
      const { p } = await crowStart();
      const r = await turn(p, { text: "मुझे लगता है पानी है क्योंकि कौआ प्यासा है" });
      expect(r.segmentId).toBe("s3");
      expect(session(p).childQuestions).toBe(0);
    });

    it('"go on" gets a plain bridge instead of praise; other words at the open pause get the safe line', async () => {
      const { p } = await crowStart();
      const r = await turn(p, { text: "go on" });
      expect(r.naniLine).toBe(`${LINES.continueTap.en} ${stored(2)}`);
      expect(session(p).answered).toBe(1);
      await turn(p, { text: "very sad" });
      const open = await turn(p, { text: "crows can fly high" });
      expect(open.naniLine).toBe(`${SAFE_NANI_LINE.en} ${stored(5)}`);
    });
  });

  it("the recap counts the child's questions", async () => {
    const { p } = await crowStart();
    mockReply.mockResolvedValueOnce(talk("Crows are clever. Shall I go on with the story?"));
    await turn(p, { text: "are crows clever?" });
    mockReply.mockResolvedValueOnce(talk("Yes, a little. What do you think?", "chat"));
    await turn(p, { text: "my crow toy is black" });
    await turn(p, { text: "water" });
    const recap = getRecap(p.token);
    if (recap === "not_found") throw new Error("not_found");
    expect(recap.childQuestions).toBe(2);
    expect(recap.questionsAnswered).toBe(1);
  });

  it("an older token without the talk fields still opens and plays", async () => {
    const { p } = await crowStart();
    const old: Session = { ...session(p) };
    delete old.talksAtPause;
    delete old.childQuestions;
    const token = sealSession(old);
    const r = await runTurn(token, { text: "why is the pot there?" });
    if (r === "not_found") throw new Error("not_found");
    expect(r.naniLine).toBe(LINES.talkScripted.en);
    expect(openSession(r.sessionToken)).toMatchObject({ talksAtPause: 1, childQuestions: 1 });
  });
});

describe("safety", () => {
  it("an English disclosure ends the story gently in English and flags the exact words", async () => {
    const { p } = await crowStart();
    const r = await turn(p, { text: "my uncle hits me at home" });
    expect(r.phase).toBe("disclosure-ended");
    expect(r.naniLine).toBe(DISCLOSURE_LINE.en);
    expect(r.choices).toEqual([]);
    expect(mockReply).toHaveBeenCalledTimes(1); // the pick only
    const recap = getRecap(p.token);
    expect(recap !== "not_found" && recap.flags).toEqual([{ kind: "disclosure", words: "my uncle hits me at home" }]);
    // Finished stays finished.
    const again = await turn(p, { text: "hello?" });
    expect(again.phase).toBe("disclosure-ended");
    expect(again.naniLine).toBe(DISCLOSURE_LINE.en);
  });

  it("a Hindi disclosure in a Hindi session gets the Hindi line", async () => {
    const p = beginIn("hi");
    const r = await turn(p, { text: "पापा मुझे मारते हैं" });
    expect(r.phase).toBe("disclosure-ended");
    expect(r.lang).toBe("hi");
    expect(r.naniLine).toBe(DISCLOSURE_LINE.hi);
  });

  it("turns after done repeat the closing line without calling Gemini", async () => {
    const p = begin();
    await turn(p, { text: "Aarav" });
    let r = await turn(p, { choiceId: "lost-kite" });
    while (r.phase === "story") r = await turn(p, { choiceId: CONTINUE_CHOICE.id });
    const calls = mockReply.mock.calls.length;
    const after = await turn(p, { text: "one more!" });
    expect(after.phase).toBe("done");
    expect(after.naniLine).toBe(r.naniLine);
    expect(mockReply.mock.calls.length).toBe(calls);
  });
});

describe("tokens", () => {
  it("unknown or empty token -> not_found", async () => {
    expect(await runTurn("nope", { text: "hi" })).toBe("not_found");
    expect(await runTurn("", { text: "hi" })).toBe("not_found");
    expect(getRecap("nope")).toBe("not_found");
  });

  it("a tampered token -> not_found", async () => {
    const { p } = await crowStart();
    const t = p.token;
    const i = Math.floor(t.length / 2);
    const bad = t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1);
    expect(await runTurn(bad, { text: "water" })).toBe("not_found");
    expect(getRecap(bad)).toBe("not_found");
  });

  it("a token older than 1 hour -> not_found", async () => {
    vi.useFakeTimers();
    try {
      const { p } = await crowStart();
      vi.setSystemTime(Date.now() + 61 * 60 * 1000);
      expect(await runTurn(p.token, { text: "water" })).toBe("not_found");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a fresh module instance (another server) continues the same story", async () => {
    const { p } = await crowStart();
    vi.resetModules();
    const fresh = await import("@/lib/story/engine");
    const r = await fresh.runTurn(p.token, { text: "water" });
    if (r === "not_found") throw new Error("not_found");
    expect(r.segmentId).toBe("s3");
  });

  it("every reply carries a new token; old tokens are not mutated", async () => {
    const { p } = await crowStart();
    const before = p.token;
    const r = await turn(p, { text: "water" });
    expect(r.sessionToken).not.toBe(before);
    expect(openSession(before)!.segmentIndex).toBe(2);
    expect(openSession(r.sessionToken)!.segmentIndex).toBe(3);
  });

  it("a whole story with long Hindi Gemini tellings keeps the token under 16 KB", async () => {
    const long = "कौआ बहुत प्यासा था और पानी ढूँढ रहा था। ".repeat(22) + "आगे क्या हुआ?";
    mockReply.mockResolvedValue(gem({ reaction: "वाह बेटा, बहुत अच्छा!", telling: long }));
    const p = begin();
    await turn(p, { text: "मेरा नाम आरव है" });
    let r = await turn(p, { choiceId: "monkey-crocodile" });
    const child = "मुझे लगता है कि बंदर बहुत smart है और वो मगरमच्छ को सबक सिखाएगा क्योंकि वो दोस्त नहीं है";
    while (r.phase === "story") r = await turn(p, { text: child });
    expect(r.phase).toBe("done");
    console.log(`token after a full story: ${p.token.length} chars`);
    expect(p.token.length).toBeLessThan(16 * 1024);
  });
});
