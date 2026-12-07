import type { Narration, NarrationBody } from "@/lib/types";
import { checkNarration } from "@/lib/story/narration";
import type { NaniPrompt } from "@/lib/story/prompt";

/**
 * Full Flash models (not -lite): the lite ones misread children's questions too often.
 * Each has its own thinking setting: Gemini 3 takes a level, 2.5 a token budget (0 = off, fastest).
 * The second is a different generation, so a demand spike on one rarely hits both.
 */
const MODELS = [
  { name: "gemini-3.8-flash", thinkingConfig: { thinkingLevel: "low" } },
  { name: "gemini-2.5-flash", thinkingConfig: { thinkingBudget: 0 } },
] as const;
/** Per model. Two models plus STT stay inside the turn route's 30 s maxDuration. */
const TIMEOUT_MS = 8000;
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const SAFETY = [
  "HARM_CATEGORY_HARASSMENT",
  "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT",
  "HARM_CATEGORY_DANGEROUS_CONTENT",
].map((category) => ({ category, threshold: "BLOCK_LOW_AND_ABOVE" }));

/**
 * One schema for both reply shapes: only `intent` is required.
 * Talking: { intent, talk }. Telling: { intent, reaction, understood, telling }.
 * The engine decides by intent + how many talks the pause has had (see checkNarration).
 */
const SCHEMA = {
  type: "OBJECT",
  properties: {
    intent: { type: "STRING", enum: ["answer", "question", "chat", "continue"] },
    talk: { type: "STRING" },
    reaction: { type: "STRING" },
    understood: { type: "BOOLEAN" },
    telling: { type: "STRING" },
  },
  required: ["intent"],
  propertyOrdering: ["intent", "talk", "reaction", "understood", "telling"],
};

/** A 1000-character Devanagari telling plus the reaction and the JSON keys, plus room for low thinking. */
const MAX_OUTPUT_TOKENS = 2500;
const TEMPERATURE = 0.7;

const BLOCKED_FINISH = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"]);

async function callModel(
  { name: model, thinkingConfig }: (typeof MODELS)[number],
  key: string,
  p: NaniPrompt,
): Promise<NarrationBody | "blocked" | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      signal: ctrl.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: p.system }] },
        contents: [{ role: "user", parts: [{ text: p.user }] }],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          temperature: TEMPERATURE,
          responseMimeType: "application/json",
          responseSchema: SCHEMA,
          thinkingConfig,
        },
        safetySettings: SAFETY,
      }),
    });
    if (!res.ok) {
      console.warn(`gemini: ${model} http ${res.status}`);
      return null;
    }
    const data = await res.json();
    if (data?.promptFeedback?.blockReason) {
      console.warn(`gemini: ${model} blocked (${data.promptFeedback.blockReason})`);
      return "blocked";
    }
    const finish = data?.candidates?.[0]?.finishReason;
    if (BLOCKED_FINISH.has(finish)) {
      console.warn(`gemini: ${model} blocked (finishReason ${finish})`);
      return "blocked";
    }
    const parts: { text?: string }[] = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts
      .map((x) => x.text ?? "")
      .join("")
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    let obj: unknown;
    try {
      obj = JSON.parse(text);
    } catch {
      console.warn(`gemini: ${model} non-JSON output`);
      return null;
    }
    const checked = checkNarration(obj, p.check);
    if ("problems" in checked) {
      console.warn(`gemini: ${model} off-spec output (${checked.problems.join(",")})`);
      return null;
    }
    // A bad talk line is not retried: the engine says its scripted talk line at once.
    if (checked.ok.mode === "talk" && checked.ok.talk === null) console.warn(`gemini: ${model} off-spec talk`);
    return checked.ok;
  } catch (e) {
    console.warn(`gemini: ${model} failed (${e instanceof Error ? e.name : "error"})`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gemini's validated narration, or null (no key, failure, safety block, off-spec telling) so the engine
 * falls back to its scripted lines. A talk reply whose line failed validation comes back with talk: null.
 */
export async function naniReply(p: NaniPrompt): Promise<Narration | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  for (let i = 0; i < MODELS.length; i++) {
    const r = await callModel(MODELS[i], key, p);
    if (r === "blocked") return null; // safety block: second model would block too
    if (r) return { ...r, source: i === 0 ? "gemini" : "gemini-fallback" };
  }
  return null;
}
