import { describe, it, expect } from "vitest";
import { detectLang } from "@/lib/story/lang";

describe("detectLang", () => {
  it.each([
    ["I think the crow will drop stones in the pot", "en"],
    ["My name is Aarav", "en"],
    ["Hello Nani", "en"],
    ["What happens next?", "en"],
  ])("English: %s", (t, want) => expect(detectLang(t)).toBe(want));

  it.each([
    ["मुझे लगता है कौआ पत्थर डालेगा", "hi"],
    ["मेरा नाम आरव है", "hi"],
    ["हाँ", "hi"],
    // A name in Latin letters inside Hindi is still Hindi.
    ["मेरा नाम Aarav है", "hi"],
  ])("Devanagari Hindi: %s", (t, want) => expect(detectLang(t)).toBe(want));

  it.each([
    ["मुझे लगता है crow stones डालेगा", "mix"],
    ["वो बहुत clever था", "mix"],
  ])("Devanagari + English: %s", (t, want) => expect(detectLang(t)).toBe(want));

  it.each([
    ["mera naam Aarav hai", "hi"],
    ["mujhe nahi pata", "hi"],
    ["kauwa ne pathar dale", "hi"],
    ["mujhe lagta hai the crow is very clever", "mix"],
  ])("romanized Hindi: %s", (t, want) => expect(detectLang(t)).toBe(want));

  it.each([["yes"], ["Aarav"], ["ok"], [""], ["   "], ["!!"], [null], [undefined]])(
    "too short or empty keeps the previous language: %s",
    (t) => expect(detectLang(t as string)).toBeNull(),
  );
});
