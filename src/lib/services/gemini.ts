import type { NaniReply } from "@/lib/types";
import { isValidNaniLine, naniLineProblems } from "@/lib/story/text";
import type { NaniPrompt } from "@/lib/story/prompt";

const MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest"] as const;
const TIMEOUT_MS = 6000;
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const SAFETY = [
  "HARM_CATEGORY_HARASSMENT",
  "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT",
  "HARM_CATEGORY_DANGEROUS_CONTENT",
].map((category) => ({ category, threshold: "BLOCK_LOW_AND_ABOVE" }));

const SCHEMA = {
  type: "OBJECT",
  properties: {
    naniLine: { type: "STRING" },
    stepDone: { type: "BOOLEAN" },
    offTopic: { type: "BOOLEAN" },
    choice: { type: "STRING" },
  },
  required: ["naniLine", "stepDone", "offTopic"],
};

const MAX_OUTPUT_TOKENS = 160;
const TEMPERATURE = 0.7;

/** Splits into sentences; a run of terminators ("!?") ends one sentence. */
function sentences(line: string): string[] {
  return (line.match(/[^।!?]+(?:[।!?]+|$)/g) ?? []).map((x) => x.trim()).filter(Boolean);
}

/**
 * Cheap local repair for a line that fails ONLY on sentence count and/or a missing question:
 * append the step's question if missing, then keep the last 2 sentences. A script, word
 * count or Devanagari failure is never repaired. Returns the repaired line, or null.
 */
export function repairNaniLine(line: string, final: boolean, question?: string): string | null {
  const problems = naniLineProblems(line, { final });
  if (!problems.length) return line;
  if (!problems.every((p) => p === "sentences" || p === "question")) return null;
  let out = line.trim();
  if (!final && !out.includes("?") && question) out = `${out} ${question.trim()}`;
  // Keep the last 2 sentences (after appending, so the question survives the trim).
  out = sentences(out).slice(-2).join(" ");
  return isValidNaniLine(out, { final }) ? out : null;
}

const BLOCKED_FINISH = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"]);

async function callModel(
  model: string,
  key: string,
  p: NaniPrompt,
  final: boolean,
): Promise<Omit<NaniReply, "source"> | "blocked" | null> {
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
    const o = obj as Record<string, unknown>;
    if (typeof o?.naniLine !== "string" || typeof o.stepDone !== "boolean" || typeof o.offTopic !== "boolean") {
      console.warn(`gemini: ${model} off-spec output (shape)`);
      return null;
    }
    const line = repairNaniLine(o.naniLine, final, p.question);
    if (!line) {
      console.warn(`gemini: ${model} off-spec output (${naniLineProblems(o.naniLine, { final }).join(",")})`);
      return null;
    }
    // `choice` is not validated here; the story engine (Task 7) matches it against real choices.
    return {
      naniLine: line.trim(),
      stepDone: o.stepDone,
      offTopic: o.offTopic,
      ...(typeof o.choice === "string" && o.choice ? { choice: o.choice } : {}),
    };
  } catch (e) {
    console.warn(`gemini: ${model} failed (${e instanceof Error ? e.name : "error"})`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function naniReply(
  p: NaniPrompt,
  final: boolean,
): Promise<(Omit<NaniReply, "source"> & { source: "gemini" | "gemini-fallback" }) | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  for (let i = 0; i < MODELS.length; i++) {
    const r = await callModel(MODELS[i], key, p, final);
    if (r === "blocked") return null; // safety block: second model would block too
    if (r) return { ...r, source: i === 0 ? "gemini" : "gemini-fallback" };
  }
  return null;
}
