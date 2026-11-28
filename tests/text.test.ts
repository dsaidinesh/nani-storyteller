import { describe, it, expect } from "vitest";
import { extractName, fillSlots, matchChoice, isValidNaniLine, naniLineProblems } from "@/lib/story/text";
import type { Choice } from "@/lib/types";

describe("extractName", () => {
  it.each([
    ["मेरा नाम Aarav है", "Aarav"],
    ["मेरा नाम आरव है", "आरव"],
    ["my name is Riya", "Riya"],
    ["Kabir", "Kabir"],
    ["मैं आरव हूँ", "आरव"],
    ["main Aarav hoon", "Aarav"],
    ["I am Riya", "Riya"],
    ["I'm Riya", "Riya"],
    ["नमस्ते नानी, मैं रिया", "रिया"],
    ["Timmy", "Timmy"],
  ])("%s", (i, o) => expect(extractName(i)).toBe(o));
  it.each([["नमस्ते नानी"], ["हाँ"]])("no name in %s", (i) => expect(extractName(i)).toBeNull());
  it("empty", () => expect(extractName("")).toBeNull());
  it("long no pattern", () =>
    expect(extractName("this is a very long sentence without any name pattern at all")).toBeNull());
});

describe("fillSlots", () => {
  it("fills", () =>
    expect(fillSlots("{heroName} और {choice}?", { heroName: "Golu", choice: "monkey" })).toBe("Golu और monkey?"));
  it("unknown slot tidied", () =>
    expect(fillSlots("हेलो {childName} जी", {})).toBe("हेलो जी"));
});

describe("matchChoice", () => {
  const choices: Choice[] = [
    { id: "a", label: "बंदर", icon: "🐒", keywords: ["बंदर", "monkey"] },
    { id: "b", label: "हाथी", icon: "🐘", keywords: ["हाथी", "elephant"] },
  ];
  it("devanagari", () => expect(matchChoice("बंदर", choices)?.id).toBe("a"));
  it("latin", () => expect(matchChoice("I want an Elephant", choices)?.id).toBe("b"));
  it("latin keyword respects word boundary", () =>
    expect(matchChoice("elephant", [{ id: "x", label: "चींटी", icon: "🐜", keywords: ["ant"] }])).toBeUndefined());
  it("none", () => expect(matchChoice("कुछ नहीं", choices)).toBeUndefined());
});

describe("isValidNaniLine", () => {
  it("too long", () =>
    expect(isValidNaniLine(Array(30).fill("शब्द").join(" ") + "?", { final: false })).toBe(false));
  it("no devanagari", () => expect(isValidNaniLine("Hello there?", { final: false })).toBe(false));
  it("non-final needs ?", () => expect(isValidNaniLine("वाह बहुत अच्छा", { final: false })).toBe(false));
  it("final ok without ?", () => expect(isValidNaniLine("वाह बहुत अच्छा", { final: true })).toBe(true));
  it("valid", () =>
    expect(isValidNaniLine("वाह, Golu तो बहुत brave है! अब क्या करें?", { final: false })).toBe(true));
  it("mostly romanized Hindi fails the script ratio", () => {
    expect(isValidNaniLine("Arre wah! Fast river ke liye pul बनाना kitna achha idea hai?", { final: false }))
      .toBe(false);
    expect(isValidNaniLine("वाह Aarav! Golu kitna pyaara naam hai?", { final: false })).toBe(false);
  });
  it("English words in the minority are fine", () =>
    // 6 of 10 word tokens are Devanagari: exactly the 60% floor.
    expect(isValidNaniLine("वाह, brave Golu का friend बहुत अच्छा है, river ना?", { final: false })).toBe(true));
  it("more than 2 sentences fails", () =>
    expect(isValidNaniLine("वाह! गोलू तो बहुत brave है। अब क्या करें?", { final: false })).toBe(false));
  it("a run like !? counts as one terminator", () =>
    expect(isValidNaniLine("सच में?! अब गोलू क्या करेगा?", { final: false })).toBe(true));
});

describe("name-aware script ratio", () => {
  const line = "वाह Aarav, Golu और Priya brave हैं ना?";
  it("fails without names (50% Devanagari)", () => expect(isValidNaniLine(line, { final: false })).toBe(false));
  it("passes with names excluded", () =>
    expect(isValidNaniLine(line, { final: false, names: ["Aarav", "Golu", "Priya"] })).toBe(true));
  it("name match is case-insensitive and ignores punctuation", () =>
    expect(isValidNaniLine(line, { final: false, names: ["aarav", "GOLU", "priya"] })).toBe(true));
  it("names do not excuse fully romanized Hindi", () =>
    expect(isValidNaniLine("Wah Golu, kitna brave hai?", { final: false, names: ["Golu"] })).toBe(false));
});

describe("naniLineProblems", () => {
  it("lists each failure", () => {
    expect(naniLineProblems("वाह! गोलू brave है। चलो।", { final: false }).sort()).toEqual(["question", "sentences"]);
    expect(naniLineProblems("Wah beta, kitna accha?", { final: false })).toEqual(["no-devanagari"]);
    expect(naniLineProblems("वाह beta, kitna accha?", { final: false })).toEqual(["script"]);
    expect(naniLineProblems("वाह बेटा, कितना अच्छा?", { final: false })).toEqual([]);
  });
});
