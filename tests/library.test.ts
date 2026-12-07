import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eligible, LIBRARY_DIR, loadLibrary, storyEmoji } from "@/lib/library";

const MOODS = ["gentle", "funny", "exciting", "surprising", "sad", "dark"];

describe("loadLibrary", () => {
  const lib = loadLibrary();

  it("loads all 43 stories, each with 4-8 parts and a valid mood", () => {
    expect(lib).toHaveLength(43);
    for (const s of lib) {
      expect(s.parts.length, s.id).toBeGreaterThanOrEqual(4);
      expect(s.parts.length, s.id).toBeLessThanOrEqual(8);
      expect(MOODS, s.id).toContain(s.mood);
    }
  });

  it("names every bad file", () => {
    const dir = mkdtempSync(join(tmpdir(), "nani-lib-"));
    const good = JSON.parse(readFileSync(join(LIBRARY_DIR, "thirsty_crow.json"), "utf8"));
    writeFileSync(join(dir, "ok.json"), JSON.stringify(good));
    const noMoral = { ...good };
    delete noMoral.moral;
    writeFileSync(join(dir, "no_moral.json"), JSON.stringify(noMoral));
    writeFileSync(join(dir, "few_parts.json"), JSON.stringify({ ...good, id: "few", parts: ["one"] }));
    writeFileSync(join(dir, "index.json"), "[]");
    const err = (() => {
      try {
        loadLibrary(dir);
      } catch (e) {
        return (e as Error).message;
      }
      return "";
    })();
    expect(err).toContain("no_moral.json");
    expect(err).toContain("few_parts.json");
    expect(err).not.toContain("ok.json");
  });
});

describe("eligible", () => {
  const lib = loadLibrary();

  it("keeps only stories the child is old enough for, and bedtime ones", () => {
    const six = eligible(lib, { age: 6 });
    expect(six.length).toBeGreaterThan(0);
    expect(six.every((s) => s.age_min <= 6 && s.bedtime)).toBe(true);
    expect(six.some((s) => s.id === "loyal_mongoose")).toBe(false);
  });

  it("allStories lets the non-bedtime ones in (age still applies)", () => {
    const all = eligible(lib, { age: 12, allStories: true });
    expect(all).toHaveLength(43);
  });
});

describe("storyEmoji", () => {
  it("has an emoji for every story and a book for unknown ids", () => {
    for (const s of loadLibrary()) expect(storyEmoji(s.id), s.id).not.toBe("📖");
    expect(storyEmoji("nope")).toBe("📖");
  });
});
