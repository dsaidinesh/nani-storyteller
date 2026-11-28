import { describe, it, expect } from "vitest";
import { englishWordsUsed } from "@/lib/story/english";

import { listThemes } from "@/lib/themes";

describe("every target word is countable", () => {
  for (const t of listThemes())
    it(t.id, () => {
      const { targetHits } = englishWordsUsed([t.targetWords.join(" ")], t.targetWords);
      expect(targetHits.sort()).toEqual([...new Set(t.targetWords.map((w) => w.toLowerCase()))].sort());
    });
});

describe("englishWordsUsed", () => {
  it("counts common english words", () => {
    expect(
      englishWordsUsed(["उसका friend एक monkey होगा", "Friend brave xyzqq"], ["brave", "friend", "river", "help", "fast"]),
    ).toEqual({ words: ["friend", "monkey", "brave"], targetHits: ["friend", "brave"] });
  });
  it("ignores Hinglish collisions", () =>
    expect(englishWordsUsed(["mera naam to Riya hai, main monkey ko dekha"], []).words).toEqual(["monkey"]));
  it("empty", () => expect(englishWordsUsed([], ["brave"])).toEqual({ words: [], targetHits: [] }));
});
