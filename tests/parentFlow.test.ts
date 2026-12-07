import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/services/gemini", () => ({ naniReply: vi.fn(async () => null) }));
vi.mock("@/lib/services/sarvam", () => ({
  transcribe: vi.fn(async () => null),
  ttsStream: vi.fn(async () => null),
  ttsWav: vi.fn(async () => null),
}));

import { naniReply } from "@/lib/services/gemini";
import { getRecap, LINES, NAME_QUESTION, runTurn, startSession } from "@/lib/story/engine";
import { openSession } from "@/lib/story/session";
import { getStory, listStories, quizQuestions } from "@/lib/stories";
import { fillSlots } from "@/lib/story/text";
import { verifyLine } from "@/lib/story/voiced";
import type { Narration, ParentSettings, TurnResult } from "@/lib/types";

const mockReply = vi.mocked(naniReply);
const crow = getStory("clever-crow")!;
type Tell = Extract<Narration, { mode: "tell" }>;

const settings = (over: Partial<ParentSettings> = {}): ParentSettings => ({
  mainLang: "en",
  alsoFine: ["en", "hi"],
  age: 10,
  ageBand: "10-12",
  priorities: ["learning"],
  lengthMin: 10,
  ...over,
});

type Play = { token: string; lines: string[] };

function begin(s?: ParentSettings): Play {
  const r = startSession(s);
  return { token: r.sessionToken, lines: [r.naniLine] };
}

async function turn(p: Play, input: Parameters<typeof runTurn>[1]): Promise<TurnResult> {
  const r = await runTurn(p.token, input);
  if (r === "not_found") throw new Error("not_found");
  p.token = r.sessionToken;
  p.lines.push(r.naniLine);
  return r;
}

const session = (p: Play) => openSession(p.token)!;

/** Name, pick `storyId`, then "Tell me more" through every pause: returns the reply to the final chunk. */
async function tellStory(p: Play, storyId = "clever-crow", name = "My name is Aarav"): Promise<TurnResult> {
  if (session(p).phase === "name") await turn(p, { text: name });
  let r = await turn(p, { choiceId: storyId });
  while (r.phase === "story") r = await turn(p, { choiceId: "continue" });
  return r;
}

beforeEach(() => {
  mockReply.mockReset();
  mockReply.mockResolvedValue(null);
  delete process.env.SARVAM_API_KEY;
});
afterEach(() => {
  delete process.env.SARVAM_API_KEY;
});

describe("no settings: behaviour as before", () => {
  it("a story ends in done with the stored good night; no quiz, offer or new recap fields", async () => {
    const p = begin();
    expect(p.lines[0]).toBe(NAME_QUESTION);
    const r = await tellStory(p);
    expect(r.phase).toBe("done");
    expect(r.naniLine).toContain(`And the lesson of our story is this: ${crow.moral.en} Good night, Aarav. Sweet dreams!`);
    const s = session(p);
    for (const k of ["settings", "told", "elapsedMs", "quiz", "quizIndex"]) expect(s).not.toHaveProperty(k);
    const recap = getRecap(p.token);
    if (recap === "not_found") throw new Error();
    expect(recap.storyTitle).toBe("The Clever Crow");
    expect(recap).not.toHaveProperty("quiz");
    expect(recap).not.toHaveProperty("storyTitles");
  });
});

describe("main language", () => {
  it("Hindi main: Nani starts in Hindi and her own lines follow it", async () => {
    const p = begin(settings({ mainLang: "hi", alsoFine: ["hi"] }));
    expect(p.lines[0]).toBe(LINES.nameQuestion.hi);
    expect(session(p).lang).toBe("hi");
    const r = await turn(p, { text: "Aarav" });
    expect(r.lang).toBe("hi");
    expect(r.naniLine).toMatch(/^वाह Aarav/);
  });

  it("Hindi only: English replies never switch Nani to English", async () => {
    const p = begin(settings({ mainLang: "hi", alsoFine: ["hi"] }));
    await turn(p, { text: "My name is Aarav and I like stories" });
    const r = await turn(p, { text: "Please tell me the clever crow story" });
    expect(r.lang).toBe("hi");
    expect(r.phase).toBe("story");
  });

  it("English only: Hindi replies never switch Nani to Hindi", async () => {
    const p = begin(settings({ mainLang: "en", alsoFine: [] }));
    await turn(p, { text: "मेरा नाम आरव है" });
    const r = await turn(p, { text: "मुझे कौआ वाली कहानी सुनाओ ना नानी" });
    expect(r.lang).toBe("en");
    expect(session(p).lang).toBe("en");
  });

  it("both allowed: Nani still keeps the main language (one language per session)", async () => {
    const p = begin(settings());
    await turn(p, { text: "Aarav" });
    const r = await turn(p, { text: "मुझे कौआ वाली कहानी सुनाओ ना नानी" });
    expect(r.lang).toBe("en");
  });
});

describe("calm sleep", () => {
  it("TTS URLs carry a signed 0.75 pace; a changed pace does not verify", () => {
    process.env.SARVAM_API_KEY = "test";
    const r = startSession(settings({ priorities: ["calm"] }));
    const u = new URL(r.ttsUrl!, "http://x");
    expect(u.searchParams.get("pace")).toBe("0.75");
    const args = [r.naniLine, "en", u.searchParams.get("sig"), u.searchParams.get("exp")] as const;
    expect(verifyLine(...args, "0.75")).toBe(true);
    expect(verifyLine(...args, "0.85")).toBe(false);
    expect(verifyLine(...args, "1")).toBe(false);
    expect(verifyLine(...args, null)).toBe(false); // the pace cannot be dropped either
    expect(verifyLine(...args, "fast")).toBe(false);
    // Without calm: no pace in the URL, as before.
    const plain = new URL(startSession(settings()).ttsUrl!, "http://x");
    expect(plain.searchParams.has("pace")).toBe(false);
  });

  it("at most one conversation turn per pause", async () => {
    const p = begin(settings({ priorities: ["calm"] }));
    await turn(p, { text: "Aarav" });
    await turn(p, { choiceId: "clever-crow" });
    const talk: Narration = { mode: "talk", intent: "question", talk: "Crows are clever birds. Shall I go on with the story?", source: "gemini" };
    mockReply.mockResolvedValueOnce(talk);
    const first = await turn(p, { text: "why do crows say caw?" });
    expect(first.naniLine).toBe(talk.talk);
    expect(session(p).talksAtPause).toBe(1);
    // Second question: talk is not allowed in the prompt, so the story moves on.
    await turn(p, { text: "and why are they black?" });
    expect(mockReply.mock.calls.at(-2)![0].check.talkAllowed).toBe(true);
    const prompt = mockReply.mock.calls.at(-1)![0];
    expect(prompt.check.talkAllowed).toBe(false);
    expect(prompt.system).toContain("ALWAYS go on with the story");
  });

  it("closes the story with the softer good night", async () => {
    const p = begin(settings({ priorities: ["calm"], lengthMin: 5 }));
    const r = await tellStory(p);
    expect(r.phase).toBe("done");
    expect(r.naniLine).toContain("Now close your eyes, Aarav, and breathe slowly. Good night, sleep softly.");
    expect(r.naniLine).toContain(crow.moral.en);
  });
});

describe("learning: end-of-story quiz", () => {
  it("scripted end to end: 2 recall questions, then good night; counted in the recap", async () => {
    const p = begin(settings({ priorities: ["learning"], lengthMin: 5 }));
    const end = await tellStory(p);
    const [q1, q2] = quizQuestions(crow);
    expect(q1.question.en).toBe("What did the crow drop into the pot?");
    expect(q2.question.en).toBe("What was the crow looking for?");
    expect(end.phase).toBe("quiz");
    expect(end.naniLine).toContain(`And the lesson of our story is this: ${crow.moral.en}`);
    expect(end.naniLine).not.toContain("Good night");
    expect(end.naniLine).toMatch(new RegExp(`quiz before sleep, Aarav! ${q1.question.en.replace("?", "\\?")}$`));
    expect(end.choices.map((c) => c.id)).toEqual(["continue"]);
    // The quiz's tap says what it does: skip, and Nani tells the answer.
    expect(end.choices[0].label).toBe("Tell me the answer");

    const r1 = await turn(p, { text: "he dropped stones" });
    expect(r1.phase).toBe("quiz");
    expect(r1.naniLine).toBe(`${fillSlots(LINES.recallHit.en, { childName: "Aarav" })} One more: ${q2.question.en}`);

    const r2 = await turn(p, { text: "food i think" });
    expect(r2.phase).toBe("done");
    expect(r2.naniLine).toBe("Good try, Aarav! The answer was: Water. That is all for tonight. Good night, Aarav. Sweet dreams!");

    const recap = getRecap(p.token);
    if (recap === "not_found") throw new Error();
    expect(recap.quiz).toEqual({ asked: 2, correct: 1 });
  });

  it("re-asks in the session language; a tap skips the question and tells the answer", async () => {
    const p = begin(settings({ mainLang: "hi", alsoFine: ["hi"], lengthMin: 5 }));
    const end = await tellStory(p, "clever-crow", "Aarav");
    expect(end.phase).toBe("quiz");
    expect(end.naniLine).toContain(quizQuestions(crow)[0].question.hi);
    const again = await turn(p, { text: "" });
    expect(again.naniLine).toBe(`Aarav, तुम मेरे साथ हो ना? ${quizQuestions(crow)[0].question.hi}`);
    const skipped = await turn(p, { choiceId: "continue" });
    expect(skipped.naniLine).toBe(`कोई बात नहीं। जवाब था: पत्थर। एक और सवाल: ${quizQuestions(crow)[1].question.hi}`);
    const done = await turn(p, { text: "पानी" });
    expect(done.phase).toBe("done");
    expect(done.naniLine).toMatch(/^हाँ, बिल्कुल सही, Aarav!/);
    expect(session(p).quiz).toEqual({ asked: 2, correct: 1 });
  });

  it("silence twice on a question: the child is asleep; no more questions, no offer, good night", async () => {
    const p = begin(settings({ priorities: ["learning", "calm"], lengthMin: 15 }));
    await tellStory(p);
    expect((await turn(p, { text: "" })).phase).toBe("quiz");
    const bye = await turn(p, { text: "" });
    expect(bye.phase).toBe("done");
    expect(bye.naniLine).toBe(fillSlots(LINES.goodNightCalm.en, { childName: "Aarav" }));
    expect(bye.naniLine).not.toContain(LINES.offer.en);
    expect(session(p).quiz).toEqual({ asked: 1, correct: 0 });
  });

  it("every question met silence first: one silence at the offer says good night", async () => {
    const p = begin(settings({ priorities: ["learning"], lengthMin: 15 }));
    await tellStory(p);
    await turn(p, { text: "" });
    await turn(p, { text: "stones" });
    await turn(p, { text: "" });
    const offer = await turn(p, { text: "water" });
    expect(offer.phase).toBe("offer");
    const bye = await turn(p, { text: "" });
    expect(bye.phase).toBe("done");
  });

  it("an awake quiz: a silence at the offer still re-asks once", async () => {
    const p = begin(settings({ priorities: ["learning"], lengthMin: 15 }));
    await tellStory(p);
    await turn(p, { text: "" });
    await turn(p, { text: "stones" });
    expect((await turn(p, { text: "water" })).phase).toBe("offer");
    expect((await turn(p, { text: "" })).phase).toBe("offer");
    expect((await turn(p, { text: "" })).phase).toBe("done");
  });

  it("with Gemini: a warm validated reaction to each answer, the next question from the JSON", async () => {
    const p = begin(settings({ lengthMin: 5 }));
    await tellStory(p);
    const reaction: Tell = { mode: "tell", intent: "answer", reaction: "Yes, stone by stone the water came up!", understood: true, telling: "", source: "gemini" };
    mockReply.mockResolvedValueOnce(reaction);
    const r = await turn(p, { text: "stones" });
    expect(r.naniLine).toBe(`${reaction.reaction} One more: ${quizQuestions(crow)[1].question.en}`);
    expect(r.sources.llm).toBe("gemini");
    const prompt = mockReply.mock.calls.at(-1)![0];
    expect(prompt.check.reactionOnly).toBe(true);
    expect(prompt.user).toContain("The child remembered it");
  });
});

describe("values", () => {
  it("lists stories with the strongest moral first", async () => {
    const p = begin(settings({ priorities: ["values"] }));
    const r = await turn(p, { text: "Aarav" });
    expect(r.stories!.map((t) => t.id)).toEqual(["monkey-crocodile", "sweets-thief", "elephant-river", "lost-kite", "clever-crow"]);
    expect(r.naniLine).toContain("The Monkey and the Crocodile, The Festival Sweets Thief");
    // Default order without values.
    const q = begin(settings());
    expect((await turn(q, { text: "Aarav" })).stories!.map((t) => t.id)).toEqual(listStories().map((t) => t.id));
  });

  /** Values session at the crow's last pause; the final telling comes from `reply`. */
  async function finalWith(reply: Tell, priorities: ParentSettings["priorities"] = ["values"]): Promise<TurnResult> {
    const p = begin(settings({ priorities, lengthMin: 5 }));
    await turn(p, { text: "Aarav" });
    await turn(p, { choiceId: "clever-crow" });
    while (session(p).segmentIndex < crow.segments.length - 1) await turn(p, { choiceId: "continue" });
    mockReply.mockResolvedValueOnce(reply);
    return turn(p, { text: "he drank the water" });
  }
  const tell = (telling: string): Tell => ({ mode: "tell", intent: "answer", reaction: "Here we go.", understood: true, telling, source: "gemini" });

  it("a final retelling without the moral keeps Gemini's words and adds the stored moral", async () => {
    const r = await finalWith(tell("The crow flew home happy. Good night, sleep well!"));
    expect(r.phase).toBe("done");
    expect(r.sources.llm).toBe("gemini");
    expect(r.naniLine).toBe(`Here we go. The crow flew home happy. Good night, sleep well! Remember tonight's lesson: ${crow.moral.en}`);
  });

  it("a final retelling with the moral (any case, punctuation or spacing) is kept as it is", async () => {
    const said = "The crow flew home happy. And remember, when we think calmly, and keep trying we can solve EVEN a big problem! Good night.";
    const r = await finalWith(tell(said));
    expect(r.naniLine).toBe(`Here we go. ${said}`);
  });

  it("before a quiz, a missing moral is added as the story's lesson sentence", async () => {
    const r = await finalWith(tell("The crow flew home happy."), ["values", "learning"]);
    expect(r.phase).toBe("quiz");
    expect(r.naniLine).toContain(`The crow flew home happy. And the lesson of our story is this: ${crow.moral.en} Now a tiny quiz`);
  });

  it("without values a Gemini final telling is never changed", async () => {
    const r = await finalWith(tell("The crow flew home happy. Good night!"), ["calm"]);
    expect(r.naniLine).toBe("Here we go. The crow flew home happy. Good night!");
  });

  it("the last good night says the moral again when Nani talked on after the story", async () => {
    const p = begin(settings({ priorities: ["values", "learning"], lengthMin: 5 }));
    await tellStory(p);
    await turn(p, { text: "stones" });
    const r = await turn(p, { text: "water" });
    expect(r.phase).toBe("done");
    expect(r.naniLine).toContain(`Remember tonight's lesson: ${crow.moral.en}`);
  });
});

describe("story length budget", () => {
  it("5 minutes: one story, then good night (no offer)", async () => {
    const p = begin(settings({ priorities: ["calm"], lengthMin: 5 }));
    const r = await tellStory(p);
    expect(r.phase).toBe("done");
    expect(r.naniLine).not.toContain(LINES.offer.en);
  });

  it("15 minutes: Nani offers another story; the second pick excludes the first", async () => {
    const p = begin(settings({ priorities: ["learning", "values"], lengthMin: 15 }));
    await tellStory(p);
    await turn(p, { text: "stones" });
    const offer = await turn(p, { text: "water" });
    expect(offer.phase).toBe("offer");
    expect(offer.naniLine).toMatch(/Shall I tell you one more story\?$/);
    expect(offer.choices.map((c) => c.id)).toEqual(["yes", "no"]);
    expect(offer.stories!.map((t) => t.id)).not.toContain("clever-crow");

    const pick = await turn(p, { text: "yes please" });
    expect(pick.phase).toBe("pickStory");
    expect(pick.stories!.map((t) => t.id)).toEqual(["monkey-crocodile", "sweets-thief", "elephant-river", "lost-kite"]);
    expect(pick.naniLine).not.toContain("Clever Crow");
    // The story already told cannot be picked again, by tap or by voice.
    expect((await turn(p, { choiceId: "clever-crow" })).phase).toBe("pickStory");
    expect((await turn(p, { text: "the crow one" })).phase).toBe("pickStory");
    const second = await turn(p, { text: "the kite story" });
    expect(second.phase).toBe("story");
    expect(session(p).told).toEqual(["clever-crow", "lost-kite"]);

    let r = second;
    while (r.phase === "story") r = await turn(p, { choiceId: "continue" });
    expect(r.phase).toBe("quiz");
    await turn(p, { text: "red" });
    r = await turn(p, { text: "his sister I think" });
    const recap = getRecap(p.token);
    if (recap === "not_found") throw new Error();
    expect(recap.storyTitles).toEqual(["The Clever Crow", "The Lost Kite"]);
    expect(recap.storyTitle).toBe("The Clever Crow and The Lost Kite");
    expect(recap.moral).toBe(getStory("lost-kite")!.moral.en);
    expect(recap.quiz).toEqual({ asked: 4, correct: 3 });
    expect(recap.targetWords).toEqual(expect.arrayContaining([...crow.targetWords, ...getStory("lost-kite")!.targetWords]));
  });

  it("without a quiz the offer follows the story's moral directly; a named story starts at once", async () => {
    const p = begin(settings({ priorities: ["values"], lengthMin: 15 }));
    const r = await tellStory(p, "monkey-crocodile");
    expect(r.phase).toBe("offer");
    expect(r.naniLine).toContain(`And the lesson of our story is this: ${getStory("monkey-crocodile")!.moral.en} Shall I tell you one more story?`);
    const next = await turn(p, { text: "the elephant one please" });
    expect(next.phase).toBe("story");
    expect(session(p).storyId).toBe("elephant-river");
  });

  it("no, or silence twice, at the offer: good night and done", async () => {
    const no = begin(settings({ priorities: ["values"], lengthMin: 15 }));
    await tellStory(no);
    const bye = await turn(no, { text: "no, I am sleepy" });
    expect(bye.phase).toBe("done");
    expect(bye.naniLine).toBe(`Remember tonight's lesson: ${crow.moral.en} That is all for tonight. Good night, Aarav. Sweet dreams!`);

    const quiet = begin(settings({ priorities: ["calm"], lengthMin: 15 }));
    await tellStory(quiet);
    expect((await turn(quiet, { text: "" })).phase).toBe("offer");
    const end = await turn(quiet, { text: "" });
    expect(end.phase).toBe("done");
    expect(end.naniLine).toBe(fillSlots(LINES.goodNightCalm.en, { childName: "Aarav" }));
    expect((await turn(quiet, { choiceId: "no" })).phase).toBe("done");
  });

  it.each([
    "I'm not sleepy, one more please",
    "abhi neend nahi aayi",
    "I don't feel tired at all",
    "मुझे अभी नींद नहीं आई",
    // Asking for one more wins over "bas" / "no" in the same reply.
    "bas ek aur",
    "बस एक और",
    "no, one more please",
    "ek aur kahani",
    "एक और कहानी",
  ])(
    "'%s' at the offer does not end the night",
    async (said) => {
      const p = begin(settings({ priorities: ["values"], lengthMin: 15 }));
      await tellStory(p);
      const r = await turn(p, { text: said });
      expect(r.phase).toBe("pickStory");
    },
  );

  it.each([
    "no, I am sleepy",
    "I'm tired now",
    "nahi nani, bas",
    "मुझे नींद आ रही है",
    // A negation in another clause, or after the sleepy word, is not "not sleepy".
    "no, I am not awake, sleepy now",
    "I don't want, I'm tired",
    "I'm tired nahi nani",
  ])("'%s' at the offer says good night", async (said) => {
    const p = begin(settings({ priorities: ["values"], lengthMin: 15 }));
    await tellStory(p);
    expect((await turn(p, { text: said })).phase).toBe("done");
  });

  it("a tap on 'no' ends; 'yes' goes back to the story list", async () => {
    const p = begin(settings({ priorities: ["values"], lengthMin: 15 }));
    await tellStory(p);
    expect((await turn(p, { choiceId: "yes" })).phase).toBe("pickStory");
    const q = begin(settings({ priorities: ["values"], lengthMin: 15 }));
    await tellStory(q);
    expect((await turn(q, { choiceId: "no" })).phase).toBe("done");
  });

  it("10 minutes: the budget runs out after a few stories and Nani says good night", async () => {
    const p = begin(settings({ priorities: ["values"], lengthMin: 10 }));
    let told = 0;
    let r = await tellStory(p);
    told++;
    while (r.phase === "offer") {
      const left = r.stories!;
      r = await tellStory(p, left[0].id);
      told++;
    }
    expect(r.phase).toBe("done");
    expect(told).toBeGreaterThan(1);
    expect(told).toBeLessThan(5);
  });
});
