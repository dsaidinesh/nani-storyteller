import { describe, it, expect } from "vitest";
import { englishWordsUsed } from "@/lib/story/english";

describe("englishWordsUsed", () => {
  it("counts common english words", () => {
    expect(
      englishWordsUsed(["उसका friend एक monkey होगा", "Friend brave xyzqq"], ["brave", "friend", "river", "help", "fast"]),
    ).toEqual({ words: ["friend", "monkey", "brave"], targetHits: ["friend", "brave"] });
  });
  it("empty", () => expect(englishWordsUsed([], ["brave"])).toEqual({ words: [], targetHits: [] }));
});
