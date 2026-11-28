import { describe, it, expect } from "vitest";
import { extractName, fillSlots, matchChoice, isValidNaniLine } from "@/lib/story/text";
import type { Choice } from "@/lib/types";

describe("extractName", () => {
  it.each([
    ["मेरा नाम Aarav है", "Aarav"],
    ["मेरा नाम आरव है", "आरव"],
    ["my name is Riya", "Riya"],
    ["Kabir", "Kabir"],
  ])("%s", (i, o) => expect(extractName(i)).toBe(o));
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
    expect(isValidNaniLine("वाह! Golu तो बहुत brave है। अब क्या करें?", { final: false })).toBe(true));
});
