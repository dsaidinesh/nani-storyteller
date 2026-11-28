import { describe, it, expect } from "vitest";
import { detectLang, nextLang } from "@/lib/story/lang";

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

describe("nextLang (sticky mirroring)", () => {
  it("stays English for English replies, names and fillers", () => {
    expect(nextLang("en", "I am Sai.")).toBe("en");
    expect(nextLang("en", "I AM Sai")).toBe("en");
    expect(nextLang("en", "Maybe uh any like maybe any mosquito")).toBe("en");
    expect(nextLang("en", "Sai")).toBe("en");
  });

  it("does not flip on one or two stray Hindi words from noisy audio", () => {
    expect(nextLang("en", "हाँ")).toBe("en");
    expect(nextLang("en", "हम्म हाँ")).toBe("en");
    expect(nextLang("en", "accha ok")).toBe("en");
    expect(nextLang("en", "yes haan")).toBe("en");
  });

  it("reads English that the STT wrote in Devanagari as English", () => {
    expect(nextLang("en", "आई एम साई")).toBe("en");
    expect(nextLang("en", "माय नेम इज़ साई")).toBe("en");
  });

  it("switches to Hindi on a real Hindi reply, and back to English on a real English one", () => {
    expect(nextLang("en", "मेरा नाम साई है")).toBe("hi");
    expect(nextLang("en", "mera naam Sai hai")).toBe("hi");
    expect(nextLang("hi", "I think the crow is very clever")).toBe("en");
    expect(nextLang("hi", "yes")).toBe("hi");
  });

  it("goes Hinglish only when both languages are really there", () => {
    expect(nextLang("en", "मुझे crow वाली story पसंद है")).toBe("mix");
    expect(nextLang("en", "वो stones डाल रहा था, very clever")).toBe("mix");
    expect(nextLang("en", "the crow story है")).toBe("en");
  });
});
