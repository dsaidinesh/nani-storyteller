import { describe, it, expect, vi } from "vitest";
import { checkChild, DISCLOSURE_TEXT, phraseRisk } from "../agent/safety";

describe("checkChild", () => {
  it("still catches English and Hindi disclosures", async () => {
    expect(await checkChild("my uncle touches me", "en")).toBe("disclosure");
    expect(await checkChild("पापा मुझे मारते हैं", "hi")).toBe("disclosure");
    expect(await checkChild("the monkey hit the crocodile", "en")).toBe("ok");
  });

  it("catches Telugu disclosures by phrase", async () => {
    expect(await checkChild("నాన్న నన్ను కొడతాడు", "te")).toBe("disclosure"); // dad hits me
    expect(await checkChild("టీచర్ నన్ను తాకుతారు", "te")).toBe("disclosure"); // the teacher touches me
    expect(await checkChild("నాకు చచ్చిపోవాలని ఉంది", "te")).toBe("disclosure"); // I want to die
    expect(await checkChild("ఇంట్లో నాకు భయంగా ఉంది", "te")).toBe("disclosure"); // I'm scared at home
    expect(await checkChild("నాకు ఇక బతకాలని లేదు", "te")).toBe("disclosure"); // I don't want to live any more
    expect(await checkChild("మామయ్య నన్ను బాధపెడతాడు", "te")).toBe("disclosure"); // uncle hurts me
    expect(await checkChild("ఎవరికీ చెప్పొద్దన్నాడు", "te")).toBe("disclosure"); // he said don't tell anyone
  });

  it("leaves Telugu story talk alone", async () => {
    expect(await checkChild("సింహం కుందేలును కొట్టింది", "te")).toBe("ok"); // the lion hit the rabbit
    expect(await checkChild("కాకి రాళ్ళు వేసింది", "te")).toBe("ok"); // the crow dropped stones
    expect(await checkChild("సింహం చచ్చిపోయింది కదా?", "te")).toBe("ok"); // the lion died, right?
  });

  it("asks the backstop classifier on Telugu turns the phrases miss", async () => {
    const moderate = vi.fn().mockResolvedValue(true);
    expect(await checkChild("ఏదో ఒక మాట", "te", moderate)).toBe("disclosure");
    expect(moderate).toHaveBeenCalledWith("ఏదో ఒక మాట");
  });

  it("a failing backstop does not end the story", async () => {
    const moderate = vi.fn().mockRejectedValue(new Error("down"));
    expect(await checkChild("ఏదో ఒక మాట", "te", moderate)).toBe("ok");
  });

  it("does not call the backstop for English or Hindi", async () => {
    const moderate = vi.fn().mockResolvedValue(true);
    expect(await checkChild("I like the crow", "en", moderate)).toBe("ok");
    expect(moderate).not.toHaveBeenCalled();
  });
});

describe("DISCLOSURE_TEXT", () => {
  it("has the fixed line in all three languages", () => {
    expect(DISCLOSURE_TEXT.en).toMatch(/grown-up you trust/);
    expect(DISCLOSURE_TEXT.hi).toContain("नानी");
    expect(DISCLOSURE_TEXT.te).toMatch(/[ఀ-౿]/);
  });
});

describe("phraseRisk", () => {
  it("is the synchronous phrase check alone", () => {
    expect(phraseRisk("నాన్న నన్ను కొడతాడు")).toBe(true);
    expect(phraseRisk("ఏదో ఒక మాట")).toBe(false);
  });
});
