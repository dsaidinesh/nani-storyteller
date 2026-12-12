import { describe, it, expect } from "vitest";
import { loadLibrary } from "@/lib/library";
import { StoryState } from "../agent/state";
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

describe("StoryState.offer", () => {
  it("offers only eligible, untold stories, at most `count`", () => {
    const s = new StoryState(lib, settings({ age: 5 }));
    const cards = s.offer(undefined, 5);
    expect(cards).toHaveLength(5);
    for (const c of cards) {
      const story = lib.find((x) => x.id === c.id)!;
      expect(story.age_min).toBeLessThanOrEqual(5);
      expect(story.bedtime).toBe(true);
      expect(c.emoji).not.toBe("");
    }
    s.start(cards[0].id);
    while (!("done" in s.next())) s.childSaid("go on");
    expect(s.offer(undefined, 40).map((c) => c.id)).not.toContain(cards[0].id);
  });

  it("puts stories matching the child's request first", () => {
    const s = new StoryState(lib, settings());
    const [first] = s.offer("a lion story");
    const story = lib.find((x) => x.id === first.id)!;
    const hay = [story.title, ...story.themes, ...story.characters, story.mood].join(" ").toLowerCase();
    expect(hay).toContain("lion");
  });
});

describe("StoryState.start / next", () => {
  it("rejects a story that isn't eligible", () => {
    const s = new StoryState(lib, settings({ age: 5 }));
    expect(() => s.start("loyal_mongoose")).toThrow("not_offered"); // bedtime: false, 8+
    expect(() => s.start("nope")).toThrow("not_offered");
  });

  it("next before a story throws no_story", () => {
    expect(() => new StoryState(lib, settings()).next()).toThrow("no_story");
  });

  it("walks thirsty_crow part by part, ends with the moral, then refuses more", () => {
    const s = new StoryState(lib, settings());
    const first = s.start("thirsty_crow");
    expect(first).toMatchObject({ storyId: "thirsty_crow", title: "The Thirsty Crow", part: 1, of: 6, isLast: false });
    expect(first.text).toContain("thirsty");
    const parts = [first];
    let r = s.next();
    while (!("done" in r)) {
      parts.push(r);
      s.childSaid("go on");
      r = s.next();
    }
    expect(parts).toHaveLength(6);
    expect(s.partsTold).toBe(6);
    expect(parts[5].isLast).toBe(true);
    expect(r).toMatchObject({ done: true, moral: "When we think calmly and keep trying, we can find a way." });
    expect(r.quiz.answer).toBe("Pebbles.");
    expect(() => s.next()).toThrow("story_finished");
    expect(s.told).toEqual(["thirsty_crow"]);
  });

  it("refuses a second story while one is running", () => {
    const s = new StoryState(lib, settings());
    s.start("thirsty_crow");
    expect(() => s.start("lion_rabbit")).toThrow("story_in_progress");
  });

  it("Hindi sessions get Hindi titles and morals", () => {
    const s = new StoryState(lib, settings({ mainLang: "hi" }));
    expect(s.start("thirsty_crow").title).toBe("प्यासा कौवा");
    let r = s.next();
    while (!("done" in r)) {
      s.childSaid("go on");
      r = s.next();
    }
    expect(r.moral).toBe("कोशिश करने वालों की हार नहीं होती।");
  });

  it("passes the story's note along", () => {
    const s = new StoryState(lib, settings({ age: 12 }));
    expect(s.start("tortoise_geese").note).toMatch(/fell/);
  });
});

describe("StoryState question pauses", () => {
  /** Which parts of the 6-part thirsty_crow mark a good place to stop and ask the child something. */
  const pauses = (over: Partial<ParentSettings>) => {
    const s = new StoryState(lib, settings(over));
    const out = [s.start("thirsty_crow")];
    for (let r = s.next(); !("done" in r); s.childSaid("go on"), r = s.next()) out.push(r);
    return out.filter((p) => p.askHere).map((p) => p.part);
  };

  it("the story flows: a question only every third part, never on the first or last", () => {
    expect(pauses({})).toEqual([3]);
  });

  it("after a question point, the next part waits until the child has said something", () => {
    const s = new StoryState(lib, settings());
    s.start("thirsty_crow");
    s.next();
    expect(s.next()).toMatchObject({ part: 3, askHere: true });
    expect(() => s.next()).toThrow("ask_first");
    s.childSaid("he was thirsty");
    expect(s.next()).toMatchObject({ part: 4 });
  });

  it("storyGoesOn: only while a story is under way and not waiting for the child's answer", () => {
    const s = new StoryState(lib, settings());
    expect(s.storyGoesOn).toBe(false);
    s.start("thirsty_crow");
    expect(s.storyGoesOn).toBe(true);
    s.next();
    s.next(); // part 3: a question point
    expect(s.storyGoesOn).toBe(false);
    s.childSaid("he was thirsty");
    expect(s.storyGoesOn).toBe(true);
  });

  it("a line heard while Nani talks (maybe her own echo) is kept but is not the answer", () => {
    const s = new StoryState(lib, settings());
    s.start("thirsty_crow");
    s.next();
    s.next(); // part 3: a question point
    s.childSaid("the crow was thirsty", false);
    expect(s.storyGoesOn).toBe(false);
    expect(s.childLines).toContain("the crow was thirsty");
    s.childSaid("he was thirsty");
    expect(s.storyGoesOn).toBe(true);
  });

  it("a recorded answer also counts as the child's reply (GPT-Live can note it before the transcript arrives)", () => {
    const s = new StoryState(lib, settings());
    s.start("thirsty_crow");
    s.next();
    s.next();
    s.note({ skill: "recall", level: "easy", question: "Why?", answer: "thirsty", result: "got-it" });
    expect(s.next()).toMatchObject({ part: 4 });
  });

  it("Learning asks every other part; Calm sleep never stops the story to ask", () => {
    expect(pauses({ priorities: ["learning"] })).toEqual([2, 4]);
    expect(pauses({ priorities: ["calm", "learning"] })).toEqual([]);
  });
});

describe("StoryState records and time", () => {
  it("note() records against the current part and updates the tally", () => {
    const s = new StoryState(lib, settings());
    s.start("thirsty_crow");
    s.next();
    const tally = s.note({ skill: "prediction", level: "easy", question: "q", answer: "a", result: "got-it" });
    expect(tally.prediction).toEqual({ asked: 1, gotIt: 1, withHint: 0, notYet: 0 });
    expect(s.records[0]).toMatchObject({ storyId: "thirsty_crow", partId: "p2", skill: "prediction" });
  });

  it("knows when the hard stop (length + 5 min) has passed", () => {
    let now = 0;
    const s = new StoryState(lib, settings({ lengthMin: 5 }), () => now);
    expect(s.pastHardStop()).toBe(false);
    expect(s.canOfferAnother()).toBe(true);
    now = 4 * 60_000;
    expect(s.canOfferAnother()).toBe(false); // less than 2 min of the 5 left
    now = 10 * 60_000 + 1;
    expect(s.pastHardStop()).toBe(true);
  });

  it("keeps safety flags", () => {
    const s = new StoryState(lib, settings());
    s.flag("words");
    expect(s.flags).toEqual([{ kind: "disclosure", words: "words", at: expect.any(Number) }]);
  });
});

describe("StoryState child name", () => {
  it("starts with the name the parent typed; the child can still say another", () => {
    expect(new StoryState(lib, settings({ childName: "Aarav" })).childName).toBe("Aarav");
    expect(new StoryState(lib, settings()).childName).toBeUndefined();
  });
});
