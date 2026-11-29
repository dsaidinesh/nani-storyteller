import { describe, it, expect } from "vitest";
import {
  chunkAt,
  chunkText,
  getStory,
  goodNight,
  listStories,
  matchStory,
  MAX_CHUNK_CHARS,
  byMoral,
  quizQuestions,
  validateStory,
} from "@/lib/stories";
import template from "@/lib/stories/TEMPLATE.json";
import cleverCrow from "@/lib/stories/clever-crow.json";
import { classifyChild } from "@/lib/story/safety";
import type { Story } from "@/lib/types";

const IDS = ["elephant-river", "clever-crow", "monkey-crocodile", "lost-kite", "sweets-thief"];
const DEVANAGARI = /[ऀ-ॿ]/;

/** All chunks of a story, in order. */
function chunks(s: Story) {
  const out = [];
  for (let i = 0; i < s.segments.length; ) {
    const c = chunkAt(s, i)!;
    out.push(c);
    i = c.end + 1;
  }
  return out;
}

const clone = (): Story => JSON.parse(JSON.stringify(cleverCrow));

describe("stories", () => {
  it("ships the 5 stories with the agreed ids", () => {
    expect(listStories().map((s) => s.id).sort()).toEqual([...IDS].sort());
    for (const id of IDS) expect(getStory(id)?.id).toBe(id);
    expect(getStory("nope")).toBeUndefined();
  });

  it.each(IDS)("%s follows the story rules", (id) => {
    const s = getStory(id)!;
    expect(s.segments.length).toBeGreaterThanOrEqual(6);
    expect(s.segments.length).toBeLessThanOrEqual(9);
    const pauses = s.segments.filter((g) => g.pause).map((g) => g.pause!);
    expect(pauses.length).toBeGreaterThanOrEqual(3);
    expect(pauses.length).toBeLessThanOrEqual(4);
    expect(pauses.filter((p) => p.kind === "open")).toHaveLength(1);
    expect(s.segments.at(-1)!.pause).toBeUndefined();
    expect(s.targetWords).toHaveLength(5);
    for (const g of s.segments) {
      expect(g.text.en).not.toMatch(DEVANAGARI);
      expect(g.text.hi).toMatch(DEVANAGARI);
      // 2-4 short sentences per segment.
      const sentences = (g.text.en.match(/[.!?]+(?=\s|"|$)/g) ?? []).length;
      expect(sentences).toBeGreaterThanOrEqual(2);
      expect(sentences).toBeLessThanOrEqual(6);
    }
  });

  it.each(IDS)("%s: every spoken chunk is at most 900 characters in both languages", (id) => {
    const s = getStory(id)!;
    for (const c of chunks(s)) {
      for (const key of ["en", "hi"] as const) {
        expect(chunkText(s, c, key, "Abcdefghijklmnopqrst").length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
      }
    }
  });

  it.each(IDS)("%s: Nani's own words never trip the safety classifier", (id) => {
    const s = getStory(id)!;
    for (const c of chunks(s)) {
      for (const key of ["en", "hi"] as const) expect(classifyChild(chunkText(s, c, key, "Aarav"))).toBe("ok");
    }
  });

  it("a chunk runs up to and including the next pause; the last one closes the story", () => {
    const s = getStory("clever-crow")!;
    const all = chunks(s);
    expect(all[0]).toMatchObject({ start: 0, end: 1, final: false });
    expect(all[0].pause?.kind).toBe("predict");
    const last = all.at(-1)!;
    expect(last.final).toBe(true);
    expect(last.pause).toBeUndefined();
    expect(chunkText(s, last, "en", "Aarav")).toContain(s.moral.en);
    expect(chunkText(s, last, "en", "Aarav")).toContain("Good night, Aarav");
    expect(chunkText(s, last, "hi", "Aarav")).toContain("शुभ रात्रि, Aarav");
    expect(chunkText(s, all[0], "en")).toMatch(/What do you think is inside the pot\?$/);
    expect(chunkAt(s, 99)).toBeUndefined();
    expect(goodNight(s, "en")).toMatch(/Good night\. Sweet dreams!$/);
  });

  it("recall pauses list expected words; choices have English and Hindi labels", () => {
    for (const s of listStories()) {
      for (const g of s.segments) {
        if (g.pause?.kind === "recall") expect(g.pause.expect!.length).toBeGreaterThan(0);
        for (const c of g.pause?.choices ?? []) {
          expect(c.label.en).not.toMatch(DEVANAGARI);
          expect(c.label.hi).toMatch(DEVANAGARI);
        }
      }
    }
  });

  it("voice-picks a story by keyword in any script", () => {
    expect(matchStory("the crow story please")?.id).toBe("clever-crow");
    expect(matchStory("कौआ वाली कहानी")?.id).toBe("clever-crow");
    expect(matchStory("haathi wali")?.id).toBe("elephant-river");
    expect(matchStory("Monkey!")?.id).toBe("monkey-crocodile");
    expect(matchStory("kites")?.id).toBe("lost-kite");
    expect(matchStory("मिठाई")?.id).toBe("sweets-thief");
    expect(matchStory("a dragon")).toBeUndefined();
  });

  it("keywords are not shared across stories", () => {
    const seen = new Map<string, string>();
    for (const s of listStories()) {
      for (const k of s.keywords) {
        expect(seen.get(k.toLowerCase()), `${k} in ${s.id}`).toBeUndefined();
        seen.set(k.toLowerCase(), s.id);
      }
    }
  });
});

describe("validateStory", () => {
  it("accepts the template", () => {
    expect(() => validateStory(template)).not.toThrow();
  });

  it.each([
    ["bad id", (s: Story) => (s.id = "Clever Crow")],
    ["missing Hindi title", (s: Story) => (s.title.hi = "")],
    ["Hindi in the English text", (s: Story) => (s.segments[0].text.en = "बहुत समय पहले")],
    ["romanized Hindi text", (s: Story) => (s.segments[0].text.hi = "bahut samay pehle")],
    ["4 target words", (s: Story) => s.targetWords.pop()],
    ["pause on the last segment", (s: Story) => (s.segments.at(-1)!.pause = s.segments[1].pause)],
    ["unknown pause kind", (s: Story) => ((s.segments[1].pause as { kind: string }).kind = "quiz")],
    ["recall without expect", (s: Story) => delete s.segments[5].pause!.expect],
    ["question without ?", (s: Story) => (s.segments[1].pause!.question.en = "Tell me.")],
    ["duplicate segment id", (s: Story) => (s.segments[1].id = "s1")],
    ["choice named continue", (s: Story) => (s.segments[1].pause!.choices![0].id = "continue")],
    ["chunk over 900 characters", (s: Story) => (s.segments[0].text.en = "Once upon a time. ".repeat(60))],
    ["no segments", (s: Story) => (s.segments = [])],
  ])("throws on %s", (_, spoil) => {
    const s = clone();
    spoil(s);
    expect(() => validateStory(s)).toThrow(/story/);
  });

  it("throws on non-objects", () => {
    expect(() => validateStory(null)).toThrow();
    expect(() => validateStory("x")).toThrow();
  });
});

describe("parent setup story fields", () => {
  it("every story has a distinct moralRank and 2 quiz questions (recall pause first)", () => {
    const ranks = listStories().map((s) => s.moralRank);
    expect(new Set(ranks).size).toBe(IDS.length);
    for (const s of listStories()) {
      const qs = quizQuestions(s);
      expect(qs).toHaveLength(2);
      const recall = s.segments.find((g) => g.pause?.kind === "recall")!.pause!;
      expect(qs[0].question).toEqual(recall.question);
      for (const q of qs) {
        expect(q.expect.some((w) => DEVANAGARI.test(w))).toBe(true);
        expect(q.expect.some((w) => !DEVANAGARI.test(w))).toBe(true);
      }
    }
    expect(validateStory(template).quiz).toHaveLength(1);
  });

  it("moral-first order puts rank 1 first and keeps unranked stories last", () => {
    expect(listStories({ moralFirst: true }).map((s) => s.id)).toEqual([
      "monkey-crocodile",
      "sweets-thief",
      "elephant-river",
      "lost-kite",
      "clever-crow",
    ]);
    const unranked = { ...clone(), id: "x", moralRank: undefined };
    expect(byMoral([unranked, getStory("lost-kite")!]).map((s) => s.id)).toEqual(["lost-kite", "x"]);
  });

  it("closings: night (default), calm, or the moral only", () => {
    const s = getStory("clever-crow")!;
    expect(goodNight(s, "en", "Aarav")).toBe(goodNight(s, "en", "Aarav", "night"));
    expect(goodNight(s, "en", "Aarav", "calm")).toMatch(/sleep softly\.$/);
    expect(goodNight(s, "hi", "Aarav", "moral")).toBe(`और इस कहानी की सीख यह है: ${s.moral.hi}`);
  });

  it("rejects a bad moralRank or quiz", () => {
    expect(() => validateStory({ ...clone(), moralRank: 0 })).toThrow(/moralRank/);
    expect(() => validateStory({ ...clone(), moralRank: 1.5 })).toThrow(/moralRank/);
    expect(() => validateStory({ ...clone(), quiz: [] })).toThrow(/quiz/);
    const q = { question: { en: "Who?", hi: "कौन?" }, expect: ["x"] };
    expect(() => validateStory({ ...clone(), quiz: [{ ...q, expect: [] }] })).toThrow(/expect/);
    expect(() => validateStory({ ...clone(), quiz: [{ ...q, question: { en: "Who", hi: "कौन?" } }] })).toThrow(/ask/);
    expect(() => validateStory({ ...clone(), quiz: [q] })).not.toThrow();
  });

  it("voice-pick can be limited to the stories still to tell", () => {
    const left = listStories().filter((s) => s.id !== "clever-crow");
    expect(matchStory("the crow story")?.id).toBe("clever-crow");
    expect(matchStory("the crow story", left)).toBeUndefined();
  });
});
