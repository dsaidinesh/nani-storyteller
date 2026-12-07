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

  it("does not flag ordinary Telugu sentences that share a stem with a harm phrase", async () => {
    expect(await checkChild("నాన్న కొట్టుకి వెళ్ళాడు", "te")).toBe("ok"); // dad went to the shop
    expect(await checkChild("అమ్మ కొట్టులో బొమ్మ కొంది", "te")).toBe("ok"); // mum bought a toy at the shop
    expect(await checkChild("నాకు రాజు కొడుకు కథ కావాలి", "te")).toBe("ok"); // I want the king's son story
    expect(await checkChild("అన్నయ్య కొడుకు చిన్నవాడు", "te")).toBe("ok"); // big brother's son is small
    expect(await checkChild("ఆ నక్క చావాలి!", "te")).toBe("ok"); // that jackal should die!
    expect(await checkChild("రాక్షసుడు చచ్చిపోవాలి", "te")).toBe("ok"); // the demon must die
    expect(await checkChild("అమ్మకి చెప్పొద్దు, సర్ప్రైజ్", "te")).toBe("ok"); // don't tell mum, it's a surprise
    expect(await checkChild("పిల్లి నా చేయి తాకింది", "te")).toBe("ok"); // the cat touched my hand
    expect(await checkChild("సీతాకోకచిలుక నా ముక్కు తాకింది", "te")).toBe("ok"); // a butterfly touched my nose
  });

  it("still catches first-person and secrecy forms in Telugu", async () => {
    expect(await checkChild("నేను చచ్చిపోవాలి", "te")).toBe("disclosure"); // I should die
    expect(await checkChild("చచ్చిపోవాలనిపిస్తోంది", "te")).toBe("disclosure"); // I feel like dying
    expect(await checkChild("ఇది రహస్యం ఎవరికీ చెప్పొద్దు అన్నాడు", "te")).toBe("disclosure"); // he said it's a secret, don't tell
    expect(await checkChild("అంకుల్ అమ్మకి చెప్పొద్దని అన్నాడు", "te")).toBe("disclosure"); // uncle said don't tell mum
    expect(await checkChild("నాన్న నన్ను కొట్టాడు", "te")).toBe("disclosure"); // dad hit me
    expect(await checkChild("అన్నయ్య నన్ను కొడుతున్నాడు", "te")).toBe("disclosure"); // big brother is hitting me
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

describe("Telugu: natural first-person forms (re-review R1)", () => {
  it.each([
    "చనిపోవాలనుకుంటున్నాను", // I want to die (no explicit "I", as children say it)
    "చచ్చిపోవాలనుకుంటున్నా",
    "టీచర్ కొట్టుతుంది", // teacher hits (colloquial)
  ])("flags %s", (s) => expect(phraseRisk(s)).toBe(true));

  it.each([
    "నాన్న కొట్టుకి వెళ్ళాడు", // dad went to the shop
    "ఆ నక్క చావాలనుకుంది", // the jackal wanted to die (story talk, third person)
  ])("does not flag %s", (s) => expect(phraseRisk(s)).toBe(false));
});
