import { describe, it, expect } from "vitest";
import { extractName, fillSlots, matchesKeyword } from "@/lib/story/text";

describe("extractName", () => {
  it.each([
    ["मेरा नाम Aarav है", "Aarav"],
    ["मेरा नाम आरव है", "आरव"],
    ["my name is Riya", "Riya"],
    ["My name is Aarav.", "Aarav"],
    ["Hi Nani, my name is Aarav", "Aarav"],
    ["Kabir", "Kabir"],
    ["Aarav!", "Aarav"],
    ["मैं आरव हूँ", "आरव"],
    ["main Aarav hoon", "Aarav"],
    ["mera naam Aarav hai", "Aarav"],
    ["I am Riya", "Riya"],
    ["I'm Riya", "Riya"],
    ["Hello Nani, I'm Riya", "Riya"],
    ["call me Kabir", "Kabir"],
    ["नमस्ते नानी, मैं रिया", "रिया"],
    ["Friend", "Friend"],
  ])("%s", (i, o) => expect(extractName(i)).toBe(o));
  it.each([["नमस्ते नानी"], ["हाँ"], ["hello nani"], ["yes"]])("no name in %s", (i) =>
    expect(extractName(i)).toBeNull(),
  );
  it("empty", () => expect(extractName("")).toBeNull());
  it("long no pattern", () =>
    expect(extractName("this is a very long sentence without any name pattern at all")).toBeNull());
});

describe("fillSlots", () => {
  it("fills", () => expect(fillSlots("{a} और {b}?", { a: "Golu", b: "monkey" })).toBe("Golu और monkey?"));
  it("unknown slot tidied, including a dangling comma", () => {
    expect(fillSlots("हेलो {childName} जी", {})).toBe("हेलो जी");
    expect(fillSlots("Good try, {childName}!", {})).toBe("Good try!");
  });
});

describe("matchesKeyword", () => {
  const expect_ = ["stone", "pathar", "पत्थर"];
  it("Latin keywords match whole words and plurals", () => {
    expect(matchesKeyword("He dropped Stones!", expect_)).toBe(true);
    expect(matchesKeyword("usne pathar dale", expect_)).toBe(true);
    expect(matchesKeyword("milestone", expect_)).toBe(false);
  });
  it("Devanagari keywords match inside words (suffixes)", () => {
    expect(matchesKeyword("कौए ने पत्थरों को डाला", expect_)).toBe(true);
  });
  it("no keywords, no match", () => {
    expect(matchesKeyword("anything", undefined)).toBe(false);
    expect(matchesKeyword("leaves", expect_)).toBe(false);
  });
});
