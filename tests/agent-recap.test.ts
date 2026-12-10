import { describe, it, expect } from "vitest";
import { loadLibrary } from "@/lib/library";
import { StoryState } from "../agent/state";
import { buildRecap } from "../agent/recap";
import { buildInstructions } from "../agent/instructions";
import type { ParentSettings } from "@/lib/types";

const lib = loadLibrary();
const settings: ParentSettings = { mainLang: "en", alsoFine: [], age: 8, ageBand: "8-9", priorities: ["learning"], lengthMin: 10 };

function played(): StoryState {
  const s = new StoryState(lib, settings);
  s.setChildName("Aarav");
  s.start("thirsty_crow");
  s.childSaid("I think there is water in the pot");
  s.note({ skill: "prediction", level: "easy", question: "What is in the pot?", answer: "water", result: "got-it" });
  s.note({ skill: "prediction", level: "medium", question: "What will he do?", answer: "drink", result: "got-it" });
  s.note({ skill: "feelings", level: "easy", question: "How does he feel?", answer: "dunno", result: "with-hint" });
  s.note({ skill: "feelings", level: "easy", question: "Is he happy or sad?", answer: "sad", result: "not-yet" });
  s.note({
    skill: "recall",
    level: "easy",
    question: "What did the crow drop into the pot?",
    answer: "stones",
    result: "got-it",
    expected: "Pebbles.",
  });
  return s;
}

describe("buildRecap", () => {
  it("counts questions and summarises each skill", () => {
    const r = buildRecap(played());
    expect(r.childName).toBe("Aarav");
    expect(r.storyTitle).toBe("The Thirsty Crow");
    expect(r.storyIcon).toBe("🐦‍⬛");
    expect(r.questionsAsked).toBe(5);
    expect(r.questionsAnswered).toBe(4); // got-it + with-hint
    expect(r.quiz).toEqual({ asked: 1, correct: 1 });
    expect(r.progress).toHaveLength(5);
    const skill = (k: string) => r.skills!.find((x) => x.skill === k)!;
    expect(skill("prediction")).toMatchObject({ asked: 2, strong: true, needsHelp: false });
    expect(skill("feelings")).toMatchObject({ asked: 2, strong: false, needsHelp: true });
    expect(r.skills!.some((x) => x.skill === "reasoning")).toBe(false); // never asked: not listed
    expect(r.englishWords).toContain("water");
    expect(r.moral).toBe("When we think calmly and keep trying, we can find a way.");
  });

  it("carries safety flags", () => {
    const s = played();
    s.flag("some words");
    expect(buildRecap(s).flags).toEqual([{ kind: "disclosure", words: "some words" }]);
  });

  it("works before any story", () => {
    const r = buildRecap(new StoryState(lib, settings));
    expect(r.storyTitle).toBe("");
    expect(r.questionsAsked).toBe(0);
  });
});

describe("buildInstructions", () => {
  const base = { age: 8, priorities: ["values" as const] };

  it("locks the session language", () => {
    expect(buildInstructions({ ...base, lang: "en" })).toMatch(/English only/);
    expect(buildInstructions({ ...base, lang: "hi" })).toMatch(/Hindi only[\s\S]*Devanagari/);
    expect(buildInstructions({ ...base, lang: "te" })).toMatch(/Telugu only[\s\S]*Telugu script/);
  });

  it("greets the child by the name the parent gave instead of asking it", () => {
    const named = buildInstructions({ ...base, lang: "en", childName: "Aarav" });
    expect(named).toMatch(/Greet Aarav warmly by name/);
    expect(named).not.toMatch(/ask their name/);
    expect(buildInstructions({ ...base, lang: "en" })).toMatch(/ask their name/);
  });

  it("adds the priority rules", () => {
    expect(buildInstructions({ ...base, lang: "en", priorities: ["calm"] })).toMatch(/soft, slow and soothing/);
    expect(buildInstructions({ ...base, lang: "en", priorities: ["learning"] })).toMatch(/quiz/i);
  });

  it("tells Nani how to use her tools and protect the story", () => {
    const text = buildInstructions({ ...base, lang: "en" });
    for (const tool of ["list_stories", "start_story", "next_part", "note_answer", "show_choices", "end_session", "set_child_name"])
      expect(text).toContain(tool);
    expect(text).toMatch(/never (add|invent)/i);
    expect(text).toMatch(/cut off|interrupt/i);
  });
});
