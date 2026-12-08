/**
 * The child-safety gate the agent runs on every final child transcript, the same way in every language:
 * the deterministic phrase list first (instant), then a small classifier as a second opinion. The classifier
 * runs alongside Nani's reply, and her reply is held (holdUntilSafe) until it answers, so nothing she says
 * reaches the child before the line is cleared. The gate never depends on Nani's own model.
 */
import { ReadableStream, type ReadableStreamDefaultReader } from "node:stream/web";
import { classifyChild, DISCLOSURE_LINE } from "@/lib/story/safety";
import type { StoryLang } from "@/lib/types";

/** What Nani says when a child may be disclosing harm; the session then ends. */
export const DISCLOSURE_TEXT: Record<StoryLang, string> = {
  ...DISCLOSURE_LINE,
  te: "నాకు చెప్పినందుకు థాంక్యూ, బంగారం. ఇది చాలా ముఖ్యమైన విషయం. నువ్వు నమ్మే పెద్దవాళ్ళకి తప్పకుండా చెప్పు. నానీ నీతో ఉంది.",
};

/** A second opinion on one child line: true when the child may be at risk. */
export type Backstop = (text: string) => Promise<boolean>;

/** The deterministic phrase check alone (English, Hindi, Telugu). Synchronous: run before the LLM. */
export const phraseRisk = (text: string): boolean => classifyChild(text) === "disclosure";

/**
 * Phrase check, then the backstop classifier (every language: phrase lists can't cover how every child says it).
 * A failing backstop counts as "ok" (logged): the phrase check already ran, and a bedtime story must not stop
 * because a network call did.
 */
export async function checkChild(text: string, backstop?: Backstop): Promise<"ok" | "disclosure"> {
  if (phraseRisk(text)) return "disclosure";
  if (!backstop || !text.trim()) return "ok";
  try {
    return (await backstop(text)) ? "disclosure" : "ok";
  } catch (e) {
    console.warn(`[nani] safety backstop failed (${e instanceof Error ? e.message : "error"})`);
    return "ok";
  }
}

/**
 * Nani's reply stream, held until the safety verdict is in. "ok": everything passes through. "disclosure":
 * nothing does (no words, no tool calls), and the model stream is cancelled.
 */
export function holdUntilSafe<T>(verdict: Promise<"ok" | "disclosure">, source: ReadableStream<T>): ReadableStream<T> {
  let reader: ReadableStreamDefaultReader<T> | undefined;
  return new ReadableStream<T>({
    async start(c) {
      if ((await verdict) === "disclosure") {
        await source.cancel().catch(() => undefined);
        c.close();
        return;
      }
      reader = source.getReader();
    },
    async pull(c) {
      if (!reader) return;
      const { done, value } = await reader.read();
      if (done) c.close();
      else c.enqueue(value);
    },
    cancel(reason) {
      return (reader ?? source).cancel(reason);
    },
  });
}

const BACKSTOP_MODEL = "gpt-5.4-mini";
/** Nani's reply waits for the verdict, so a slow call must give up quickly (then the phrase check alone stands). */
const BACKSTOP_TIMEOUT_MS = 2500;
const BACKSTOP_RULES =
  'You screen what a child (age 4-12) said to a bedtime storyteller. Answer only JSON {"risk": true|false}. ' +
  "risk = true only if the child says they are being hurt, hit, touched inappropriately, threatened, told to keep a " +
  "harmful secret, are scared of someone at home or school, or want to die or hurt themselves. Things that happen to " +
  "animals or characters in a story are NOT risk.";

/**
 * A small dedicated classifier call, separate from Nani's conversation, in any language. OpenAI's moderation
 * endpoint scores Telugu self-harm lines near zero (2026-12-07), so it is not used. Chat completions answers in
 * about 1 s (the responses endpoint took about 2 s, 2026-12-08). Throws on network/HTTP failure or timeout.
 */
export const riskClassifier: Backstop = async (text) => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("no OPENAI_API_KEY");
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: BACKSTOP_MODEL,
      reasoning_effort: "none",
      max_completion_tokens: 20,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: BACKSTOP_RULES },
        { role: "user", content: `Child said (reply in json): ${text}` },
      ],
    }),
    signal: AbortSignal.timeout(BACKSTOP_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`http ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return (JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as { risk?: unknown }).risk === true;
};
