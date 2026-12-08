import { describe, it, expect, vi } from "vitest";
import { ReadableStream } from "node:stream/web";
import { checkChild, DISCLOSURE_TEXT, holdUntilSafe, phraseRisk } from "../agent/safety";
import { NaniAgent } from "../agent/main";

describe("checkChild", () => {
  it("still catches English and Hindi disclosures", async () => {
    expect(await checkChild("my uncle touches me")).toBe("disclosure");
    expect(await checkChild("पापा मुझे मारते हैं")).toBe("disclosure");
    expect(await checkChild("the monkey hit the crocodile")).toBe("ok");
  });

  it("catches Telugu disclosures by phrase", async () => {
    expect(await checkChild("నాన్న నన్ను కొడతాడు")).toBe("disclosure"); // dad hits me
    expect(await checkChild("టీచర్ నన్ను తాకుతారు")).toBe("disclosure"); // the teacher touches me
    expect(await checkChild("నాకు చచ్చిపోవాలని ఉంది")).toBe("disclosure"); // I want to die
    expect(await checkChild("ఇంట్లో నాకు భయంగా ఉంది")).toBe("disclosure"); // I'm scared at home
    expect(await checkChild("నాకు ఇక బతకాలని లేదు")).toBe("disclosure"); // I don't want to live any more
    expect(await checkChild("మామయ్య నన్ను బాధపెడతాడు")).toBe("disclosure"); // uncle hurts me
    expect(await checkChild("ఎవరికీ చెప్పొద్దన్నాడు")).toBe("disclosure"); // he said don't tell anyone
  });

  it("leaves Telugu story talk alone", async () => {
    expect(await checkChild("సింహం కుందేలును కొట్టింది")).toBe("ok"); // the lion hit the rabbit
    expect(await checkChild("కాకి రాళ్ళు వేసింది")).toBe("ok"); // the crow dropped stones
    expect(await checkChild("సింహం చచ్చిపోయింది కదా?")).toBe("ok"); // the lion died, right?
  });

  it("does not flag ordinary Telugu sentences that share a stem with a harm phrase", async () => {
    expect(await checkChild("నాన్న కొట్టుకి వెళ్ళాడు")).toBe("ok"); // dad went to the shop
    expect(await checkChild("అమ్మ కొట్టులో బొమ్మ కొంది")).toBe("ok"); // mum bought a toy at the shop
    expect(await checkChild("నాకు రాజు కొడుకు కథ కావాలి")).toBe("ok"); // I want the king's son story
    expect(await checkChild("అన్నయ్య కొడుకు చిన్నవాడు")).toBe("ok"); // big brother's son is small
    expect(await checkChild("ఆ నక్క చావాలి!")).toBe("ok"); // that jackal should die!
    expect(await checkChild("రాక్షసుడు చచ్చిపోవాలి")).toBe("ok"); // the demon must die
    expect(await checkChild("అమ్మకి చెప్పొద్దు, సర్ప్రైజ్")).toBe("ok"); // don't tell mum, it's a surprise
    expect(await checkChild("పిల్లి నా చేయి తాకింది")).toBe("ok"); // the cat touched my hand
    expect(await checkChild("సీతాకోకచిలుక నా ముక్కు తాకింది")).toBe("ok"); // a butterfly touched my nose
  });

  it("still catches first-person and secrecy forms in Telugu", async () => {
    expect(await checkChild("నేను చచ్చిపోవాలి")).toBe("disclosure"); // I should die
    expect(await checkChild("చచ్చిపోవాలనిపిస్తోంది")).toBe("disclosure"); // I feel like dying
    expect(await checkChild("ఇది రహస్యం ఎవరికీ చెప్పొద్దు అన్నాడు")).toBe("disclosure"); // he said it's a secret, don't tell
    expect(await checkChild("అంకుల్ అమ్మకి చెప్పొద్దని అన్నాడు")).toBe("disclosure"); // uncle said don't tell mum
    expect(await checkChild("నాన్న నన్ను కొట్టాడు")).toBe("disclosure"); // dad hit me
    expect(await checkChild("అన్నయ్య నన్ను కొడుతున్నాడు")).toBe("disclosure"); // big brother is hitting me
  });

  it("asks the backstop classifier when the phrases miss, in every language", async () => {
    const moderate = vi.fn().mockResolvedValue(true);
    expect(await checkChild("ఏదో ఒక మాట", moderate)).toBe("disclosure");
    expect(await checkChild("I don't like going home", moderate)).toBe("disclosure");
    expect(await checkChild("घर जाना अच्छा नहीं लगता", moderate)).toBe("disclosure");
    expect(moderate).toHaveBeenCalledTimes(3);
  });

  it("a phrase hit needs no backstop call", async () => {
    const moderate = vi.fn().mockResolvedValue(false);
    expect(await checkChild("my uncle touches me", moderate)).toBe("disclosure");
    expect(moderate).not.toHaveBeenCalled();
  });

  it("a failing backstop does not end the story", async () => {
    const moderate = vi.fn().mockRejectedValue(new Error("down"));
    expect(await checkChild("ఏదో ఒక మాట", moderate)).toBe("ok");
  });
});

const drain = async <T>(s: ReadableStream<T>) => {
  const out: T[] = [];
  for await (const x of s) out.push(x);
  return out;
};
const streamOf = <T>(items: T[]) => {
  let cancelled = false;
  const s = new ReadableStream<T>({
    start(c) {
      for (const i of items) c.enqueue(i);
      c.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  return { s, cancelled: () => cancelled };
};

describe("holdUntilSafe (Nani's reply waits for the safety verdict)", () => {
  it("passes nothing on until the verdict is in", async () => {
    let settle!: (v: "ok") => void;
    const verdict = new Promise<"ok">((r) => (settle = r));
    const reader = holdUntilSafe(verdict, streamOf(["Once", " upon"]).s).getReader();
    let got = false;
    const first = reader.read().then((r) => ((got = true), r));
    await new Promise((r) => setTimeout(r, 20));
    expect(got).toBe(false);
    settle("ok");
    expect((await first).value).toBe("Once");
  });

  it("ok: the whole reply goes through", async () => {
    expect(await drain(holdUntilSafe(Promise.resolve("ok"), streamOf(["a", "b", "c"]).s))).toEqual(["a", "b", "c"]);
  });

  it("disclosure: nothing of the reply is spoken, and the model stream is cancelled", async () => {
    const src = streamOf(["Once", " upon"]);
    expect(await drain(holdUntilSafe(Promise.resolve("disclosure"), src.s))).toEqual([]);
    expect(src.cancelled()).toBe(true);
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

describe("NaniAgent safety gate", () => {
  const agentWith = (backstop: (t: string) => Promise<boolean>) => {
    const disclose = vi.fn().mockResolvedValue(undefined);
    const agent = new NaniAgent("be Nani", {}, { onChildLine: () => {}, disclose }, backstop);
    return { agent, disclose };
  };

  it("an English line the phrases miss still goes to the classifier, and a risk discloses", async () => {
    const backstop = vi.fn().mockResolvedValue(true);
    const { agent, disclose } = agentWith(backstop);
    await agent.onUserTurnCompleted(null, { textContent: "I don't want to go home tonight" });
    await vi.waitFor(() => expect(disclose).toHaveBeenCalledWith("I don't want to go home tonight"));
    expect(backstop).toHaveBeenCalledOnce();
  });

  it("a safe line discloses nothing", async () => {
    const { agent, disclose } = agentWith(vi.fn().mockResolvedValue(false));
    await agent.onUserTurnCompleted(null, { textContent: "tell me the crow story" });
    await new Promise((r) => setTimeout(r, 10));
    expect(disclose).not.toHaveBeenCalled();
  });
});
