import { describe, it, expect } from "vitest";
import {
  AGE_RULE,
  allowedLangs,
  budgetLeft,
  CALM_TTS_PACE,
  maxTalks,
  OFFER_MARGIN_MS,
  parseSettings,
  speakMs,
  ttsPace,
  TURN_GAP_MS,
  turnMs,
} from "@/lib/story/settings";
import { langAllowed, nextAllowedLang, nextLang } from "@/lib/story/lang";
import { createSession, openSession, sealSession } from "@/lib/story/session";
import { buildNarratorPrompt, buildQuizPrompt } from "@/lib/story/prompt";
import { checkNarration } from "@/lib/story/narration";
import { getStory, quizQuestions } from "@/lib/stories";
import { fitTtsText, MAX_TTS_CHARS, voice } from "@/lib/services/sarvam";
import { chunkAt, chunkText, goodNight, listStories } from "@/lib/stories";
import { MAX_REACTION_CHARS, maxTellingChars } from "@/lib/story/narration";
import { LINES } from "@/lib/story/engine";
import { fillSlots } from "@/lib/story/text";
import { parsePace, signedString, signLine, ttsPath, verifyLine } from "@/lib/story/voiced";
import type { ParentSettings } from "@/lib/types";

const valid: ParentSettings = {
  mainLang: "hi",
  alsoFine: ["en"],
  age: 9,
  ageBand: "8-9",
  priorities: ["calm"],
  lengthMin: 10,
};

describe("parseSettings", () => {
  it("accepts a valid ParentSettings and returns a clean copy", () => {
    const out = parseSettings({ ...valid, extra: "dropped" });
    expect(out).toEqual(valid);
    expect(out).not.toHaveProperty("extra");
    expect(parseSettings({ ...valid, alsoFine: [], priorities: ["values", "learning"], lengthMin: 5 })).not.toBeNull();
    // "Continue anyway": an age outside 8-12 is kept.
    expect(parseSettings({ ...valid, age: 6 })?.age).toBe(6);
  });

  it("derives the age band from an age in 8-12; keeps the given band outside it", () => {
    expect(parseSettings({ ...valid, age: 11, ageBand: "8-9" })?.ageBand).toBe("10-12");
    expect(parseSettings({ ...valid, age: 8, ageBand: "10-12" })?.ageBand).toBe("8-9");
    expect(parseSettings({ ...valid, age: 12, ageBand: "8-9" })?.ageBand).toBe("10-12");
    expect(parseSettings({ ...valid, age: 6, ageBand: "8-9" })?.ageBand).toBe("8-9");
    expect(parseSettings({ ...valid, age: 14, ageBand: "10-12" })?.ageBand).toBe("10-12");
    expect(parseSettings({ ...valid, age: 14, ageBand: "8-9" })?.ageBand).toBe("8-9");
  });

  it("rejects anything off-contract", () => {
    const bad: unknown[] = [
      null,
      undefined,
      "settings",
      [],
      42,
      {},
      { ...valid, mainLang: "ta" },
      { ...valid, mainLang: "mix" },
      { ...valid, alsoFine: "en" },
      { ...valid, alsoFine: ["en", "en"] },
      { ...valid, alsoFine: ["ta"] },
      { ...valid, age: "9" },
      { ...valid, age: 9.5 },
      { ...valid, age: 0 },
      { ...valid, age: 40 },
      { ...valid, age: 18 },
      { ...valid, ageBand: "3-5" },
      { ...valid, priorities: [] },
      { ...valid, priorities: ["calm", "values", "learning"] },
      { ...valid, priorities: ["calm", "calm"] },
      { ...valid, priorities: ["sleep"] },
      { ...valid, lengthMin: 7 },
      { ...valid, lengthMin: "10" },
    ];
    for (const b of bad) expect(parseSettings(b)).toBeNull();
  });
});

describe("allowed languages", () => {
  it("allowed = main + also fine", () => {
    expect(allowedLangs({ ...valid, mainLang: "en", alsoFine: [] })).toEqual(["en"]);
    expect(allowedLangs({ ...valid, mainLang: "hi", alsoFine: ["hi"] })).toEqual(["hi"]);
    expect(allowedLangs({ ...valid, mainLang: "hi", alsoFine: ["en"] })).toEqual(["en", "hi"]);
    expect(langAllowed("mix", ["en"])).toBe(false);
    expect(langAllowed("mix", ["en", "hi"])).toBe(true);
  });

  it("without a limit it is exactly nextLang", () => {
    for (const t of ["mujhe kahani bahut pasand hai", "I like the clever crow story", "मुझे crow story बहुत पसंद है", "ok"]) {
      expect(nextAllowedLang("en", t)).toBe(nextLang("en", t));
      expect(nextAllowedLang("hi", t)).toBe(nextLang("hi", t));
    }
  });

  it("English only: Hindi and Hinglish replies never switch Nani out of English", () => {
    for (const t of ["mujhe kahani bahut pasand hai", "कौआ बहुत प्यासा था और पानी ढूँढ रहा था", "मुझे crow story बहुत पसंद है yes"]) {
      expect(nextAllowedLang("en", t, ["en"])).toBe("en");
    }
  });

  it("Hindi only: English replies keep Hindi; a Hinglish reply leaning Hindi stays Hindi", () => {
    expect(nextAllowedLang("hi", "I think the crow put stones in the pot", ["hi"])).toBe("hi");
    expect(nextAllowedLang("hi", "मुझे लगता है crow ने stone डाले", ["hi"])).toBe("hi");
  });

  it("mix only when both are allowed; else the language the reply leans to, if allowed", () => {
    const hinglish = "mujhe crow pasand hai, it is very clever and kind";
    expect(nextLang("en", hinglish)).toBe("mix");
    expect(nextAllowedLang("en", hinglish, ["en", "hi"])).toBe("mix");
    // Leans English (more English words): English when allowed.
    expect(nextAllowedLang("hi", hinglish, ["en"])).toBe("en");
    expect(nextAllowedLang("hi", hinglish, ["hi"])).toBe("hi");
  });
});

describe("profile effects", () => {
  const s = (over: Partial<ParentSettings> = {}) => createSession({ ...valid, ...over });

  it("calm: slower signed pace and 1 talk per pause; otherwise the defaults", () => {
    expect(ttsPace(s())).toBe(CALM_TTS_PACE);
    expect(maxTalks(s())).toBe(1);
    expect(ttsPace(s({ priorities: ["learning"] }))).toBeUndefined();
    expect(maxTalks(s({ priorities: ["learning", "values"] }))).toBe(2);
    expect(ttsPace(createSession())).toBeUndefined();
    expect(maxTalks(createSession())).toBe(2);
  });

  it("estimates speaking time from characters (~14/s English, ~11/s Hindi, slower when calm)", () => {
    expect(speakMs("x".repeat(140), "en")).toBe(10_000);
    expect(speakMs("x".repeat(110), "hi")).toBe(10_000);
    expect(speakMs("x".repeat(110), "mix")).toBe(10_000);
    expect(speakMs("x".repeat(140), "en", CALM_TTS_PACE)).toBeGreaterThan(11_000);
    expect(turnMs()).toBe(TURN_GAP_MS);
    expect(turnMs(30_000)).toBe(30_000);
  });

  it("the budget leaves room for another story only before lengthMin - 2 minutes", () => {
    const five = s({ lengthMin: 5 });
    expect(budgetLeft({ ...five, elapsedMs: 0 })).toBe(true);
    expect(budgetLeft({ ...five, elapsedMs: 3 * 60_000 - 1 })).toBe(true);
    expect(budgetLeft({ ...five, elapsedMs: 3 * 60_000 })).toBe(false);
    expect(budgetLeft({ ...five, elapsedMs: 0 }, 5 * 60_000 - OFFER_MARGIN_MS)).toBe(false);
    expect(budgetLeft(createSession())).toBe(false);
  });
});

describe("Sarvam voice pace", () => {
  it("a signed pace wins; otherwise NANI_TTS_PACE, else 0.85", () => {
    const saved = process.env.NANI_TTS_PACE;
    try {
      delete process.env.NANI_TTS_PACE;
      expect(voice().pace).toBe(0.85);
      expect(voice(0.75).pace).toBe(0.75);
      process.env.NANI_TTS_PACE = "0.9";
      expect(voice().pace).toBe(0.9);
      expect(voice(0.75).pace).toBe(0.75);
    } finally {
      if (saved === undefined) delete process.env.NANI_TTS_PACE;
      else process.env.NANI_TTS_PACE = saved;
    }
  });

  it("only plain in-range paces parse from a URL", () => {
    expect(parsePace("0.75")).toBe(0.75);
    expect(parsePace("1")).toBe(1);
    for (const bad of [null, "", "0.1", "3", "1e0", "0.755", " 0.75", "-1"]) expect(parsePace(bad)).toBeNull();
  });

  it("paced and unpaced signatures cannot collide", () => {
    const exp = Date.now() + 60_000;
    // Under a naive "exp.lang.p<pace>.text" form, unpaced "p0.75.X" would equal paced "X".
    expect(signedString("p0.75.X", "en", exp)).not.toBe(signedString("X", "en", exp, 0.75));
    expect(signedString("X", "en", exp)).toBe(`${exp}.en.X`); // old URLs keep their form
    const pacedSig = signLine("X", "en", exp, 0.75);
    expect(verifyLine("p0.75.X", "en", pacedSig, String(exp))).toBe(false);
    expect(verifyLine("X", "en", signLine("p0.75.X", "en", exp), String(exp), "0.75")).toBe(false);
    expect(verifyLine("X", "en", pacedSig, String(exp), "0.75")).toBe(true);
  });

  it("a ttsPath with a pace verifies only with that pace; one without keeps the old form", () => {
    const now = Date.now();
    const withPace = new URL(ttsPath("नमस्ते", "hi", now, 0.75), "http://x");
    const sig = withPace.searchParams.get("sig");
    const exp = withPace.searchParams.get("exp");
    expect(verifyLine("नमस्ते", "hi", sig, exp, "0.75")).toBe(true);
    expect(verifyLine("नमस्ते", "hi", sig, exp)).toBe(false);
    expect(verifyLine("नमस्ते", "hi", sig, exp, "0.8")).toBe(false);
    const without = new URL(ttsPath("नमस्ते", "hi", now), "http://x");
    expect(without.searchParams.has("pace")).toBe(false);
    expect(verifyLine("नमस्ते", "hi", without.searchParams.get("sig"), exp)).toBe(true);
    expect(verifyLine("नमस्ते", "hi", without.searchParams.get("sig"), exp, "0.75")).toBe(false);
  });
});

describe("final line length with an added moral", () => {
  it("the longest possible final line still fits one TTS request, so the moral is never cut", () => {
    const name = "x".repeat(20);
    for (const story of listStories()) {
      const last = chunkAt(story, story.segments.length - 1)!;
      const start = chunkAt(story, last.start)!;
      for (const key of ["en", "hi"] as const) {
        const stored = chunkText(story, start, key, name, "moral");
        // Gemini at its caps, then the added moral, then the longest follow-up (quiz or offer).
        const added = Math.max(
          goodNight(story, key, "", "moral").length,
          fillSlots(LINES.rememberMoral[key], { moral: story.moral[key] }).length,
        );
        const follow = Math.max(
          ...quizQuestions(story).map((q) => fillSlots(LINES.quizIntro[key], { childName: name }).length + 1 + q.question[key].length),
          LINES.offer[key].length,
        );
        const worst = MAX_REACTION_CHARS + 1 + maxTellingChars(stored.length) + 1 + added + 1 + follow;
        expect(worst).toBeLessThan(MAX_TTS_CHARS);
        const line = `${"r".repeat(MAX_REACTION_CHARS)} ${"t".repeat(maxTellingChars(stored.length))}. ${story.moral[key]}`;
        expect(fitTtsText(line)).toBe(line);
      }
    }
  });
});

describe("session token with settings", () => {
  it("createSession starts in the main language and seals the settings", () => {
    const s = createSession(valid);
    expect(s.lang).toBe("hi");
    const back = openSession(sealSession(s))!;
    expect(back.settings).toEqual(valid);
    expect(back.told).toEqual([]);
  });

  it("no settings: the session has no new fields (token as before)", () => {
    const s = createSession();
    expect(s.lang).toBe("en");
    for (const k of ["settings", "told", "elapsedMs", "quiz", "quizIndex"]) expect(s).not.toHaveProperty(k);
    expect(openSession(sealSession(s))).toBeDefined();
  });

  it("a sealed session with malformed new fields does not open", () => {
    const base = createSession(valid);
    for (const bad of [
      { settings: { ...valid, lengthMin: 7 } },
      { told: "clever-crow" },
      { elapsedMs: "1" },
      { quiz: { asked: 1 } },
      { quizIndex: "0" },
      { phase: "intermission" },
    ]) {
      expect(openSession(sealSession({ ...base, ...bad } as never))).toBeUndefined();
    }
    expect(openSession(sealSession({ ...base, phase: "quiz", quizIndex: 1, quiz: { asked: 2, correct: 1 } }))).toBeDefined();
    expect(openSession(sealSession({ ...base, phase: "offer" }))).toBeDefined();
  });
});

describe("prompts with settings", () => {
  const crow = getStory("clever-crow")!;
  const at = (settings?: ParentSettings) => ({
    ...createSession(settings),
    phase: "story" as const,
    storyId: "clever-crow",
    childName: "Aarav",
  });

  it("every prompt gets one line on simplicity by age band; none without settings", () => {
    const young = buildNarratorPrompt(at({ ...valid, priorities: ["learning"] }), crow, { kind: "picked" });
    expect(young.system).toContain(AGE_RULE["8-9"]);
    expect(young.system).toContain("aged 9");
    const older = buildNarratorPrompt(at({ ...valid, age: 11, ageBand: "10-12", priorities: ["learning"] }), crow, { kind: "picked" });
    expect(older.system).toContain(AGE_RULE["10-12"]);
    expect(older.system).not.toContain(AGE_RULE["8-9"]);
    const plain = buildNarratorPrompt(at(), crow, { kind: "picked" });
    expect(plain.system).not.toContain(AGE_RULE["8-9"]);
    expect(plain.system).not.toContain(AGE_RULE["10-12"]);
    expect(plain.system).toContain("aged 8-12");
    const quiz = buildQuizPrompt(at(valid), crow, quizQuestions(crow)[0], "stones", true);
    expect(quiz.system).toContain(AGE_RULE["8-9"]);
    expect(quiz.check.reactionOnly).toBe(true);
  });

  it("calm adds a soft wind-down line", () => {
    expect(buildNarratorPrompt(at(valid), crow, { kind: "picked" }).system).toMatch(/soft, slow and soothing/);
    expect(buildNarratorPrompt(at(), crow, { kind: "picked" }).system).not.toMatch(/soothing/);
  });

  it("the final chunk's rule follows the closing; values asks for the moral's own words", () => {
    const last = crow.segments.length - 1;
    const s = { ...at({ ...valid, priorities: ["values"] }), segmentIndex: last };
    const moral = buildNarratorPrompt(s, crow, { kind: "picked" }, "moral");
    expect(moral.system).toContain("Do not say good night yet");
    expect(moral.system).toContain(crow.moral.hi);
    expect(moral.user).not.toContain("शुभ रात्रि");
    expect(buildNarratorPrompt(s, crow, { kind: "picked" }, "calm").system).toMatch(/sleepy good night/);
  });

  it("a quiz reaction is validated like a reaction, with no question of its own", () => {
    const c = { lang: "en" as const, storedChars: 0, reactionOnly: true };
    expect(checkNarration({ intent: "answer", reaction: "Yes, the stones lifted the water!" }, c)).toEqual({
      ok: { mode: "tell", intent: "answer", reaction: "Yes, the stones lifted the water!", understood: true, telling: "" },
    });
    expect(checkNarration({ intent: "answer", reaction: "Was it stones?" }, c)).toHaveProperty("problems");
    expect(checkNarration({ intent: "answer", reaction: "x".repeat(250) }, c)).toHaveProperty("problems");
    expect(checkNarration({ intent: "answer", reaction: "हाँ, पत्थर!" }, c)).toHaveProperty("problems");
    expect(checkNarration({ intent: "answer" }, c)).toHaveProperty("problems");
  });
});

describe("Telugu", () => {
  it("is a valid main story language", () => {
    expect(parseSettings({ ...valid, mainLang: "te", alsoFine: [] })?.mainLang).toBe("te");
  });
});
