import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanSettings,
  clearParentState,
  completeSettings,
  loadParentState,
  saveParentState,
  savedSettingsForSession,
  STORAGE_KEY,
  type ParentState,
} from "@/lib/parent/storage";
import { startSession } from "@/lib/client/api";
import { ageAnswer, ageDraft, parseSetupAnswer } from "@/lib/parent/parse";
import { parseSettings } from "@/lib/story/settings";
import { STRINGS, t } from "@/lib/parent/strings";
import type { ParentSettings } from "@/lib/types";

const FULL: ParentSettings = {
  mainLang: "hi",
  alsoFine: ["en"],
  age: 9,
  ageBand: "8-9",
  priorities: ["calm", "learning"],
  lengthMin: 10,
};

function fakeStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

beforeEach(() => {
  vi.stubGlobal("window", { localStorage: fakeStorage() });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parent storage", () => {
  it("round-trips and clears", () => {
    const s: ParentState = { v: 1, uiLang: "hi", settings: FULL, setupComplete: true, lastScreen: 5 };
    saveParentState(s);
    expect(loadParentState()).toEqual(s);
    clearParentState();
    expect(loadParentState()).toBeNull();
  });

  it("drops bad fields and refuses 'complete' with missing settings", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ uiLang: "te", settings: { mainLang: "ta", age: "nine", lengthMin: 7 }, setupComplete: true, lastScreen: 9 }),
    );
    expect(loadParentState()).toEqual({ v: 1, uiLang: "en", settings: {}, setupComplete: false, lastScreen: 0 });
    window.localStorage.setItem(STORAGE_KEY, "not json");
    expect(loadParentState()).toBeNull();
  });

  it("cleanSettings keeps an age only within the server's 1-17, so the server never drops the settings", () => {
    for (const age of [1, 9, 17]) {
      expect(cleanSettings({ age }).age).toBe(age);
      expect(parseSettings({ ...FULL, age })).not.toBeNull();
    }
    for (const age of [0, 18, 20, 29, 9.5]) {
      expect(cleanSettings({ age }).age).toBeUndefined();
      expect(parseSettings({ ...FULL, age })).toBeNull();
    }
  });

  it("the age screen never offers an age no child has for saving", () => {
    // "she is 20": parsed, but the screen asks for the child's age instead of confirming it.
    const parsed = parseSetupAnswer("she is 20", "age").age;
    expect(parsed).toBe(20);
    expect(ageAnswer(parsed)).toEqual({ ok: false, notice: "notChildAge" });
    expect(ageAnswer(9)).toEqual({ ok: true, age: 9 });
    expect(ageAnswer(17)).toEqual({ ok: true, age: 17 });
    expect(ageAnswer(undefined)).toEqual({ ok: false, notice: "notUnderstood" });
    // Pre-filled by an earlier sentence: shown as a request, not as "Age 20. Yes?".
    expect(ageDraft(20)).toEqual({ initial: undefined, notice: "notChildAge" });
    expect(ageDraft(9)).toEqual({ initial: 9, notice: null });
    expect(ageDraft(undefined)).toEqual({ initial: undefined, notice: null });
    expect(t("en", "notChildAge")).toMatch(/child/);
    expect(t("hi", "notChildAge")).toMatch(/बच्चे/);
  });

  it("cleanSettings keeps at most two priorities", () => {
    expect(cleanSettings({ priorities: ["calm", "values", "learning", "x"] }).priorities).toEqual(["calm", "values"]);
  });

  it("completeSettings removes the main language from also-fine", () => {
    expect(completeSettings({ ...FULL, alsoFine: ["hi", "en"] })?.alsoFine).toEqual(["en"]);
    expect(completeSettings({ ...FULL, lengthMin: undefined })).toBeNull();
  });

  it("sends settings with the session only once setup is complete", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    saveParentState({ v: 1, uiLang: "en", settings: FULL, setupComplete: false, lastScreen: 5 });
    expect(savedSettingsForSession()).toBeNull();
    await startSession();
    expect(fetchMock.mock.calls[0]).toEqual(["/api/session", { method: "POST" }]);

    saveParentState({ v: 1, uiLang: "en", settings: FULL, setupComplete: true, lastScreen: 5 });
    await startSession();
    const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ settings: FULL });
  });
});

describe("parent strings", () => {
  it("every entry has non-empty English and Hindi", () => {
    for (const [key, row] of Object.entries(STRINGS)) {
      expect(row.en.trim(), key).not.toBe("");
      expect(row.hi.trim(), key).not.toBe("");
    }
  });
  it("fills placeholders", () => {
    expect(t("en", "progress", { n: 1, total: 4 })).toBe("1 of 4");
    expect(t("hi", "confirmAge", { n: 9 })).toBe("उम्र 9 साल।");
  });
});
