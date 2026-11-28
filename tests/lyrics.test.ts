import { describe, expect, it } from "vitest";
import { lineAtChar, lineAtFraction, lyricsLength, splitLyrics } from "@/lib/client/lyrics";

describe("splitLyrics", () => {
  it("splits English sentences and keeps punctuation", () => {
    expect(
      splitLyrics("Once upon a time, a little crow was thirsty. He saw a pot under a tree! What is inside the pot?"),
    ).toEqual([
      "Once upon a time, a little crow was thirsty.",
      "He saw a pot under a tree!",
      "What is inside the pot?",
    ]);
  });

  it("splits Devanagari on the danda", () => {
    expect(splitLyrics("एक बार की बात है, एक प्यासा कौआ था। उसने पेड़ के नीचे एक घड़ा देखा। घड़े में क्या है?")).toEqual([
      "एक बार की बात है, एक प्यासा कौआ था।",
      "उसने पेड़ के नीचे एक घड़ा देखा।",
      "घड़े में क्या है?",
    ]);
  });

  it("handles mixed Hinglish with both danda and Latin enders", () => {
    expect(splitLyrics("Crow bahut thirsty tha। Usne ek pot dekha! Pot mein kya hai, beta?")).toEqual([
      "Crow bahut thirsty tha।",
      "Usne ek pot dekha!",
      "Pot mein kya hai, beta?",
    ]);
  });

  it("keeps an ellipsis with its sentence", () => {
    expect(splitLyrics("The crow waited and waited... Then he had an idea. He found some stones…")).toEqual([
      "The crow waited and waited...",
      "Then he had an idea.",
      "He found some stones…",
    ]);
  });

  it("does not split numbers like 2.5 or dots inside words", () => {
    expect(splitLyrics("The pot was 2.5 feet tall and very old. It cost Rs.10 at the fair.")).toEqual([
      "The pot was 2.5 feet tall and very old.",
      "It cost Rs.10 at the fair.",
    ]);
  });

  it("merges short fragments into a neighbour", () => {
    expect(splitLyrics("Ooh! The crow dropped a stone into the pot. Plop! Plop! The water came up.")).toEqual([
      "Ooh! The crow dropped a stone into the pot. Plop! Plop!",
      "The water came up.",
    ]);
  });

  it("keeps closing quotes on their sentence", () => {
    expect(splitLyrics('The crow said, "I am so thirsty!" Then he flew down to the pot.')).toEqual([
      'The crow said, "I am so thirsty!"',
      "Then he flew down to the pot.",
    ]);
  });

  it("keeps text without an ender as one line, and a lone short line as is", () => {
    expect(splitLyrics("Good night my dear little one")).toEqual(["Good night my dear little one"]);
    expect(splitLyrics("Hi!")).toEqual(["Hi!"]);
  });

  it("returns nothing for empty input", () => {
    expect(splitLyrics("")).toEqual([]);
    expect(splitLyrics("   ")).toEqual([]);
    expect(splitLyrics(null)).toEqual([]);
  });
});

describe("progress to line", () => {
  const lines = ["Once upon a time.", "There was a crow.", "Was he thirsty?"];

  it("maps character positions by cumulative length", () => {
    expect(lyricsLength(lines)).toBe(17 + 17 + 15 + 2);
    expect(lineAtChar(lines, 0)).toBe(0);
    expect(lineAtChar(lines, 16)).toBe(0);
    expect(lineAtChar(lines, 18)).toBe(1);
    expect(lineAtChar(lines, 40)).toBe(2);
    expect(lineAtChar(lines, 999)).toBe(2);
    expect(lineAtChar([], 3)).toBe(-1);
  });

  it("maps fractions, clamped to 0..1", () => {
    expect(lineAtFraction(lines, 0)).toBe(0);
    expect(lineAtFraction(lines, 0.5)).toBe(1);
    expect(lineAtFraction(lines, 1)).toBe(2);
    expect(lineAtFraction(lines, 7)).toBe(2);
    expect(lineAtFraction(lines, Number.NaN)).toBe(0);
  });
});
