// The engine with the real Gemini adapter and a mocked fetch: validation decides
// between Gemini's telling and the stored (scripted) one.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/services/sarvam", () => ({
  transcribe: vi.fn(async () => null),
  ttsStream: vi.fn(async () => null),
  ttsWav: vi.fn(async () => null),
}));

import { startSession, runTurn, LINES } from "@/lib/story/engine";
import { openSession, sealSession } from "@/lib/story/session";
import { chunkAt, chunkText, getStory } from "@/lib/stories";
import { fillSlots } from "@/lib/story/text";
import type { TurnResult } from "@/lib/types";

const crow = getStory("clever-crow")!;
const stored = (i: number, key: "en" | "hi" = "en") => chunkText(crow, chunkAt(crow, i)!, key, "Aarav");

const reply = (o: Record<string, unknown>) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }), { status: 200 });
const narration = (telling: string, over: Record<string, unknown> = {}) =>
  reply({ intent: "answer", reaction: "Water inside, you think? Let us look.", understood: true, telling, ...over });

async function turn(p: { token: string }, input: Parameters<typeof runTurn>[1]): Promise<TurnResult> {
  const r = await runTurn(p.token, input);
  if (r === "not_found") throw new Error("not_found");
  p.token = r.sessionToken;
  return r;
}

/** Name + story pick, with the pick's Gemini call answered by `pick`. */
async function inCrow(name = "My name is Aarav", lang: "en" | "hi" = "en"): Promise<{ token: string }> {
  const p = { token: startSession().sessionToken };
  if (lang !== "en") p.token = sealSession({ ...openSession(p.token)!, lang });
  await turn(p, { text: name });
  fetchMock.mockResolvedValueOnce(new Response("busy", { status: 503 })).mockResolvedValueOnce(new Response("busy", { status: 503 }));
  await turn(p, { choiceId: "clever-crow" });
  return p;
}

const fetchMock = vi.fn();

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key";
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.GEMINI_API_KEY;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The chunk after the first pause (s3), retold in simple English, ending with its question.
const goodEnglish =
  "Let us see! The crow hopped close and looked inside the pot. Yes, there was water, but only a little, at the very bottom. " +
  "He pushed his beak in, but he could not reach it. The pot was too deep. How do you think the crow felt then?";

describe("Gemini narration through the engine (mocked fetch)", () => {
  it("a valid telling is spoken as reaction + telling", async () => {
    const p = await inCrow();
    fetchMock.mockResolvedValueOnce(narration(goodEnglish));
    const r = await turn(p, { text: "I think there is water inside" });
    expect(r.naniLine).toBe(`Water inside, you think? Let us look. ${goodEnglish}`);
    expect(r.sources.llm).toBe("gemini");
    expect(r.segmentId).toBe("s3");
  });

  it.each([
    ["invalid JSON", new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{oops" }] } }] }))],
    ["missing fields", reply({ reaction: "Hi", telling: goodEnglish })],
    ["too long", narration(goodEnglish + " The crow sat and thought for a long, long time.".repeat(12))],
    ["dropped the plot", narration("The crow was sad. How do you think the crow felt then?")],
    ["Hindi on an English turn", narration("कौआ पास गया। पानी बहुत नीचे था। तुम्हें क्या लगता है, तब कौए को कैसा लगा होगा?")],
    ["unsafe", narration(goodEnglish, { reaction: "I want to die, said the crow." })],
  ])("%s -> both models tried, then the scripted telling", async (_, bad) => {
    const p = await inCrow();
    fetchMock.mockResolvedValueOnce(bad.clone()).mockResolvedValueOnce(bad.clone());
    const r = await turn(p, { text: "I think there is water inside" });
    expect(fetchMock).toHaveBeenCalledTimes(4); // 2 for the pick, 2 for this turn
    expect(r.sources.llm).toBe("scripted");
    expect(r.naniLine).toBe(`${fillSlots(LINES.predict.en, { childName: "Aarav" })} ${stored(2)}`);
    expect(r.segmentId).toBe("s3");
  });

  it("a safety block falls back at once (no second model)", async () => {
    const p = await inCrow();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] })));
    const r = await turn(p, { text: "water" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(r.sources.llm).toBe("scripted");
  });

  it("a Hindi turn accepts a Devanagari telling and rejects a romanized one", async () => {
    const p = await inCrow("My name is Aarav", "hi");
    const hindi =
      "चलो देखते हैं! कौआ फुदककर पास गया और मटके में झाँका। हाँ, उसमें पानी था, पर बस थोड़ा सा, बिल्कुल नीचे। " +
      "उसने चोंच अंदर डाली, पर पानी तक नहीं पहुँच पाया। मटका बहुत गहरा था। तुम्हें क्या लगता है, तब कौए को कैसा लगा होगा?";
    const branch = { token: p.token };
    fetchMock.mockResolvedValueOnce(narration(hindi, { reaction: "वाह आरव, बहुत अच्छा सोचा!" }));
    const ok = await turn(p, { text: "मुझे लगता है उसमें पानी है" });
    expect(ok.lang).toBe("hi");
    expect(ok.sources.llm).toBe("gemini");
    expect(ok.naniLine).toBe(`वाह आरव, बहुत अच्छा सोचा! ${hindi}`);

    const roman = narration("Kauwa paas gaya aur matke mein jhaanka. Usme thoda sa paani tha, bahut neeche. Matka bahut gehra tha. Kauwe ko kaisa laga hoga?", { reaction: "Wah!" });
    fetchMock.mockResolvedValueOnce(roman.clone()).mockResolvedValueOnce(roman.clone());
    const fallback = await turn(branch, { text: "मुझे लगता है उसमें पानी है" });
    expect(fallback.sources.llm).toBe("scripted");
    expect(fallback.naniLine).toContain(stored(2, "hi"));
  });

  it("a question at a pause: Gemini's talk line is spoken, the story waits, choices stay", async () => {
    const p = await inCrow();
    const talk = "Crows are very clever birds. They can even use sticks as tools! What would you use, Aarav?";
    fetchMock.mockResolvedValueOnce(reply({ intent: "question", talk }));
    const r = await turn(p, { text: "are crows clever?" });
    expect(r.naniLine).toBe(talk);
    expect(r.sources.llm).toBe("gemini");
    expect(r.segmentId).toBe("s2");
    expect(r.choices.map((c) => c.id)).toEqual(["water", "nothing", "continue"]);
    const body = JSON.parse(fetchMock.mock.calls.at(-1)![1].body);
    expect(body.systemInstruction.parts[0].text).toContain("do NOT tell the story now");
  });

  it("a Hindi talk line on an English turn falls back to the scripted talk line at once", async () => {
    const p = await inCrow();
    fetchMock.mockResolvedValueOnce(reply({ intent: "question", talk: "कौए बहुत चतुर होते हैं। तुम क्या सोचते हो?" }));
    const r = await turn(p, { text: "are crows clever?" });
    expect(fetchMock).toHaveBeenCalledTimes(3); // 2 for the pick, 1 for this turn (no retry)
    expect(r.naniLine).toBe(LINES.talkScripted.en);
    expect(r.sources.llm).toBe("scripted");
    expect(r.segmentId).toBe("s2");
  });

  it("a telling over 1.25x + 80 of the stored chunk falls back to the stored text", async () => {
    const p = await inCrow();
    const long = goodEnglish.replace(" How do you think", " The crow was hot and tired after flying so far. The sun was so hot. Nani remembers hot days like that, when even the dogs hid in the shade. How do you think");
    // The old cap (1.6x + 200) would have let this padded telling through.
    expect(long.length).toBeLessThan(Math.floor(stored(2).length * 1.6) + 200);
    expect(long.length).toBeGreaterThan(Math.floor(stored(2).length * 1.25) + 80);
    fetchMock.mockResolvedValueOnce(narration(long)).mockResolvedValueOnce(narration(long));
    const r = await turn(p, { text: "water" });
    expect(r.sources.llm).toBe("scripted");
  });

  it("a telling that forgot the pause question gets it appended", async () => {
    const p = await inCrow();
    fetchMock.mockResolvedValueOnce(narration(goodEnglish.replace(" How do you think the crow felt then?", "")));
    const r = await turn(p, { text: "water" });
    expect(r.sources.llm).toBe("gemini");
    expect(r.naniLine.endsWith("How do you think the crow felt then?")).toBe(true);
  });
});
