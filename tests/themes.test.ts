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

describe("theme copy rules", () => {
  const terminators = (s: string) => (s.match(/[।!?]+/g) ?? []).length;

  it("scripted lines and reasks have at most 2 sentences", () => {
    for (const t of listThemes())
      for (const s of t.steps)
        for (const line of [...s.scripted, s.reask])
          expect(terminators(line), `${t.id}/${s.id}: ${line}`).toBeLessThanOrEqual(2);
  });

  it("only known slots are used; {choice} not before the friend step is resolved", () => {
    for (const t of listThemes())
      for (const s of t.steps) {
        const texts = [...s.scripted, s.reask];
        for (const line of texts) {
          for (const m of line.matchAll(/\{(\w+)\}/g))
            expect(["childName", "heroName", "choice"]).toContain(m[1]);
          if (s.id === "opening" || s.id === "friend")
            expect(line, `${t.id}/${s.id}`).not.toContain("{choice}");
        }
      }
  });

  it("choice ids are unique within a theme", () => {
    for (const t of listThemes()) {
      const ids = t.steps.flatMap((s) => s.choices.map((c) => c.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("no Latin keyword is shorter than 3 letters", () => {
    for (const t of listThemes()) {
      const kws = [...t.keywords, ...t.steps.flatMap((s) => s.choices.flatMap((c) => c.keywords))];
      for (const k of kws)
        if (/[a-z]/i.test(k)) expect(k.trim().length, `${t.id}: ${k}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("theme keywords are not shared across themes", () => {
    const all = listThemes();
    for (const a of all)
      for (const b of all) {
        if (a === b) continue;
        for (const ka of a.keywords)
          for (const kb of b.keywords)
            expect(ka.toLowerCase().includes(kb.toLowerCase()), `${a.id}:${ka} vs ${b.id}:${kb}`).toBe(false);
      }
  });
});
