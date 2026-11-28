import { describe, it, expect } from "vitest";
import { listThemes, getTheme, matchTheme } from "@/lib/themes";

const DEVANAGARI = /[\u0900-\u097F]/;

describe("themes", () => {
  it("every theme is valid", () => {
    for (const t of listThemes()) {
      expect(t.steps.length).toBeGreaterThanOrEqual(5);
      expect(t.steps.length).toBeLessThanOrEqual(7);
      expect(t.steps[t.steps.length - 1].id).toBe("ending");
      expect(t.targetWords.length).toBe(5);
      for (const s of t.steps) {
        expect(s.maxTurns).toBeGreaterThanOrEqual(1);
        expect(s.scripted.length).toBeGreaterThanOrEqual(1);
        expect(s.reask.length).toBeGreaterThan(0);
        expect(s.choices.length).toBeGreaterThanOrEqual(2);
        expect(s.choices.length).toBeLessThanOrEqual(3);
        for (const line of s.scripted) {
          expect(line.trim().split(/\s+/).length).toBeLessThanOrEqual(25);
          expect(line).toMatch(DEVANAGARI);
          if (s.id !== "ending") expect(line.trim().endsWith("?")).toBe(true);
        }
      }
    }
  });

  it("listThemes returns 5", () => {
    expect(listThemes()).toHaveLength(5);
  });

  it("getTheme finds by id", () => {
    expect(getTheme("lost-kite")?.id).toBe("lost-kite");
    expect(getTheme("nope")).toBeUndefined();
  });

  it("matchTheme", () => {
    expect(matchTheme("haathi wali kahani")?.id).toBe("elephant-river");
    expect(matchTheme("हाथी वाली")?.id).toBe("elephant-river");
    expect(matchTheme("kauwa")?.id).toBe("clever-crow");
    expect(matchTheme("pizza")).toBeUndefined();
  });
});
