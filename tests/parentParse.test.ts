import { describe, expect, it } from "vitest";
import { isStoryTime, parseSetupAnswer, suggestedLength } from "@/lib/parent/parse";

describe("parseSetupAnswer: languages", () => {
  it("Hindi mostly, English bhi chalega", () => {
    expect(parseSetupAnswer("Hindi mostly, English bhi chalega")).toEqual({ mainLang: "hi", alsoFine: ["en"] });
  });
  it("first named is main; also/too mark also-fine", () => {
    expect(parseSetupAnswer("English, and Hindi too")).toEqual({ mainLang: "en", alsoFine: ["hi"] });
    expect(parseSetupAnswer("Mostly English but Hindi is also fine")).toEqual({ mainLang: "en", alsoFine: ["hi"] });
  });
  it("'mostly' wins over order", () => {
    expect(parseSetupAnswer("English is also fine, but mostly Hindi")).toEqual({ mainLang: "hi", alsoFine: ["en"] });
  });
  it("a single language", () => {
    expect(parseSetupAnswer("Hindi")).toEqual({ mainLang: "hi" });
    expect(parseSetupAnswer("english please")).toEqual({ mainLang: "en" });
    expect(parseSetupAnswer("English is fine")).toEqual({ mainLang: "en" });
  });
  it("only / negation empty the also-fine list", () => {
    expect(parseSetupAnswer("only Hindi")).toEqual({ mainLang: "hi", alsoFine: [] });
    expect(parseSetupAnswer("Hindi, no English")).toEqual({ mainLang: "hi", alsoFine: [] });
    expect(parseSetupAnswer("sirf English")).toEqual({ mainLang: "en", alsoFine: [] });
  });
  it("Devanagari and nukta / spelling variants", () => {
    expect(parseSetupAnswer("हिंदी ज़्यादा, अंग्रेज़ी भी चलेगी")).toEqual({ mainLang: "hi", alsoFine: ["en"] });
    expect(parseSetupAnswer("हिन्दी")).toEqual({ mainLang: "hi" });
    expect(parseSetupAnswer("angrezi mostly, hindi bhi")).toEqual({ mainLang: "en", alsoFine: ["hi"] });
  });
  it("mixed script in one sentence", () => {
    expect(parseSetupAnswer("Hindi ज़्यादा, English भी ठीक है")).toEqual({ mainLang: "hi", alsoFine: ["en"] });
  });
  it("flags an unclear main language", () => {
    expect(parseSetupAnswer("English bhi chalega")).toEqual({ alsoFine: ["en"], mainUnclear: true });
  });
  it("finds nothing in unrelated text", () => {
    expect(parseSetupAnswer("hmm let me think")).toEqual({});
    expect(parseSetupAnswer("")).toEqual({});
  });
});

describe("parseSetupAnswer: age", () => {
  it("she is nine", () => {
    expect(parseSetupAnswer("She is nine.")).toEqual({ age: 9, ageBand: "8-9" });
  });
  it("नौ साल", () => {
    expect(parseSetupAnswer("नौ साल")).toEqual({ age: 9, ageBand: "8-9" });
  });
  it("digits, Devanagari digits and Hindi words", () => {
    expect(parseSetupAnswer("11")).toMatchObject({ age: 11, ageBand: "10-12" });
    expect(parseSetupAnswer("१२ साल की है")).toMatchObject({ age: 12, ageBand: "10-12" });
    expect(parseSetupAnswer("woh aath saal ka hai")).toMatchObject({ age: 8 });
    expect(parseSetupAnswer("gyarah saal")).toMatchObject({ age: 11 });
    expect(parseSetupAnswer("barah")).toMatchObject({ age: 12 });
    expect(parseSetupAnswer("ग्यारह")).toMatchObject({ age: 11 });
    expect(parseSetupAnswer("he's twelve years old")).toMatchObject({ age: 12 });
    expect(parseSetupAnswer("9yrs")).toMatchObject({ age: 9 });
  });
  it("'das' / ten: age with age words, length with minute words", () => {
    expect(parseSetupAnswer("das saal")).toEqual({ age: 10, ageBand: "10-12" });
    expect(parseSetupAnswer("he is ten")).toEqual({ age: 10, ageBand: "10-12" });
    expect(parseSetupAnswer("das minute")).toEqual({ lengthMin: 10 });
  });
  it("a bare ten needs the screen's hint", () => {
    expect(parseSetupAnswer("ten")).toEqual({});
    expect(parseSetupAnswer("das", "age")).toEqual({ age: 10, ageBand: "10-12" });
    expect(parseSetupAnswer("das", "length")).toEqual({ lengthMin: 10 });
    expect(parseSetupAnswer("10", "length")).toEqual({ lengthMin: 10 });
  });
  it("keeps ages outside 8-12 so the screen can warn", () => {
    expect(parseSetupAnswer("she is six")).toMatchObject({ age: 6, ageBand: "8-9" });
    expect(parseSetupAnswer("14 years")).toMatchObject({ age: 14 });
  });
});

describe("parseSetupAnswer: length", () => {
  it("numbers and words with minutes", () => {
    expect(parseSetupAnswer("Ten minutes.")).toEqual({ lengthMin: 10 });
    expect(parseSetupAnswer("15 min")).toEqual({ lengthMin: 15 });
    expect(parseSetupAnswer("5mins")).toEqual({ lengthMin: 5 });
    expect(parseSetupAnswer("paanch minat")).toEqual({ lengthMin: 5 });
    expect(parseSetupAnswer("pandrah minute")).toEqual({ lengthMin: 15 });
    expect(parseSetupAnswer("दस मिनट")).toEqual({ lengthMin: 10 });
  });
  it("short / medium / long and Hindi chhota / lamba", () => {
    expect(parseSetupAnswer("short")).toEqual({ lengthMin: 5 });
    expect(parseSetupAnswer("medium")).toEqual({ lengthMin: 10 });
    expect(parseSetupAnswer("long ones")).toEqual({ lengthMin: 15 });
    expect(parseSetupAnswer("chhota")).toEqual({ lengthMin: 5 });
    expect(parseSetupAnswer("lambi kahani")).toEqual({ lengthMin: 15 });
    expect(parseSetupAnswer("छोटी")).toEqual({ lengthMin: 5 });
  });
  it("bare 5 and 15 are lengths; odd minutes snap", () => {
    expect(parseSetupAnswer("15")).toEqual({ lengthMin: 15 });
    expect(parseSetupAnswer("five")).toEqual({ lengthMin: 5 });
    expect(parseSetupAnswer("20 minutes")).toEqual({ lengthMin: 15 });
    expect(parseSetupAnswer("7 minutes")).toEqual({ lengthMin: 5 });
  });
});

describe("parseSetupAnswer: priorities", () => {
  it("calm sleep and a little learning", () => {
    expect(parseSetupAnswer("calm sleep and a little learning")).toEqual({ priorities: ["calm", "learning"] });
  });
  it("values and Hindi words", () => {
    expect(parseSetupAnswer("good values, morals")).toEqual({ priorities: ["values"] });
    expect(parseSetupAnswer("achhi neend aur sanskar")).toEqual({ priorities: ["calm", "values"] });
    expect(parseSetupAnswer("padhai aur seekhna")).toEqual({ priorities: ["learning"] });
    // The input's nukta is stripped before matching, with or without it in the input.
    expect(parseSetupAnswer("पढ़ना")).toEqual({ priorities: ["learning"] });
    expect(parseSetupAnswer("पढना")).toEqual({ priorities: ["learning"] });
    expect(parseSetupAnswer("seekh")).toEqual({ priorities: ["values"] });
    expect(parseSetupAnswer("शांत नींद, और संस्कार")).toEqual({ priorities: ["calm", "values"] });
    expect(parseSetupAnswer("curiosity and questions")).toEqual({ priorities: ["learning"] });
  });
  it("keeps at most two, in the order named", () => {
    expect(parseSetupAnswer("learning, values and calm sleep")).toEqual({ priorities: ["learning", "values"] });
  });
});

describe("parseSetupAnswer: several answers at once", () => {
  it("Hindi mostly, English also fine, he's nine, ten minutes", () => {
    expect(parseSetupAnswer("Hindi mostly, English also fine, he's nine, ten minutes")).toEqual({
      mainLang: "hi",
      alsoFine: ["en"],
      age: 9,
      ageBand: "8-9",
      lengthMin: 10,
    });
  });
  // The built-in mic returns speech with no punctuation.
  it("unpunctuated: Hindi mostly English also fine he's nine ten minutes", () => {
    expect(parseSetupAnswer("Hindi mostly English also fine he's nine ten minutes")).toEqual({
      mainLang: "hi",
      alsoFine: ["en"],
      age: 9,
      ageBand: "8-9",
      lengthMin: 10,
    });
  });
  it("unpunctuated: she is eight five minutes", () => {
    expect(parseSetupAnswer("she is eight five minutes")).toEqual({ age: 8, ageBand: "8-9", lengthMin: 5 });
  });
  it("unpunctuated: nau saal das minute", () => {
    expect(parseSetupAnswer("nau saal das minute")).toEqual({ age: 9, ageBand: "8-9", lengthMin: 10 });
  });
  it("unpunctuated Hindi: languages, age and length", () => {
    expect(parseSetupAnswer("hindi zyada english bhi chalega beti gyarah saal ki hai pandrah minute")).toEqual({
      mainLang: "hi",
      alsoFine: ["en"],
      age: 11,
      ageBand: "10-12",
      lengthMin: 15,
    });
    expect(parseSetupAnswer("हिंदी ज़्यादा अंग्रेज़ी भी चलेगी नौ साल दस मिनट")).toEqual({
      mainLang: "hi",
      alsoFine: ["en"],
      age: 9,
      ageBand: "8-9",
      lengthMin: 10,
    });
  });
  it("a minute word binds only to the number right before it", () => {
    expect(parseSetupAnswer("he is ten fifteen minutes")).toEqual({ age: 10, ageBand: "10-12", lengthMin: 15 });
    expect(parseSetupAnswer("twelve years old ten minutes")).toEqual({ age: 12, ageBand: "10-12", lengthMin: 10 });
  });
  it("romanised Hindi sentence with age, priority and length", () => {
    expect(parseSetupAnswer("Hindi mein, das saal ki hai, neend aur sanskar, pandrah minute")).toEqual({
      mainLang: "hi",
      age: 10,
      ageBand: "10-12",
      priorities: ["calm", "values"],
      lengthMin: 15,
    });
  });
  it("Devanagari sentence", () => {
    expect(parseSetupAnswer("हिंदी, अंग्रेज़ी भी, नौ साल, दस मिनट")).toEqual({
      mainLang: "hi",
      alsoFine: ["en"],
      age: 9,
      ageBand: "8-9",
      lengthMin: 10,
    });
  });
});

describe("helpers", () => {
  it("suggestedLength by age band", () => {
    expect(suggestedLength(undefined)).toBe(10);
    expect(suggestedLength(8)).toBe(10);
    expect(suggestedLength(9)).toBe(10);
    expect(suggestedLength(10)).toBe(15);
    expect(suggestedLength(12)).toBe(15);
  });
  it("isStoryTime matches the mic test phrase fuzzily", () => {
    for (const s of ["Story time", "story time.", "Storytime!", "स्टोरी टाइम", "kahani", "कहानी"]) {
      expect(isStoryTime(s), s).toBe(true);
    }
    for (const s of ["hello", "glory dime", ""]) expect(isStoryTime(s), s).toBe(false);
  });
});

describe("parseSetupAnswer: Telugu", () => {
  it("recognises Telugu in English, Hindi and Telugu script", () => {
    expect(parseSetupAnswer("Telugu").mainLang).toBe("te");
    expect(parseSetupAnswer("तेलुगु").mainLang).toBe("te");
    expect(parseSetupAnswer("తెలుగు").mainLang).toBe("te");
  });
});
