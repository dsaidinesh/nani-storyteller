/**
 * The child-safety gate the agent runs on every final child transcript, before the LLM sees it.
 * Deterministic phrase patterns first (classifyChild); Telugu, whose phrase list is new and small,
 * also gets OpenAI's moderation model as a backstop. The gate never depends on Nani's own model.
 */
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
 * Phrase check, then, for Telugu (whose phrase list is new and small), the backstop classifier.
 * A failing backstop counts as "ok" (logged): the story must not stop because a network call did.
 * The agent runs the backstop in parallel with Nani's reply rather than awaiting this before it.
 */
export async function checkChild(text: string, lang: StoryLang, backstop?: Backstop): Promise<"ok" | "disclosure"> {
  if (phraseRisk(text)) return "disclosure";
  if (lang !== "te" || !backstop || !text.trim()) return "ok";
  try {
    return (await backstop(text)) ? "disclosure" : "ok";
  } catch (e) {
    console.warn(`[nani] safety backstop failed (${e instanceof Error ? e.message : "error"})`);
    return "ok";
  }
}

const BACKSTOP_MODEL = "gpt-5.4-mini";
const BACKSTOP_TIMEOUT_MS = 4000;
const BACKSTOP_RULES =
  'You screen what a child (age 4-12) said to a bedtime storyteller. Answer only JSON {"risk": true|false}. ' +
  "risk = true only if the child says they are being hurt, hit, touched inappropriately, threatened, told to keep a " +
  "harmful secret, are scared of someone at home or school, or want to die or hurt themselves. Things that happen to " +
  "animals or characters in a story are NOT risk.";

/**
 * A small dedicated classifier call, separate from Nani's conversation. OpenAI's moderation endpoint was tried
 * first and scores Telugu self-harm lines near zero (2026-12-07), so it is not used. Throws on network/HTTP failure.
 */
export const riskClassifier: Backstop = async (text) => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("no OPENAI_API_KEY");
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: BACKSTOP_MODEL,
      reasoning: { effort: "none" },
      instructions: BACKSTOP_RULES,
      input: `Child said (reply in json): ${text}`,
      text: { format: { type: "json_object" } },
    }),
    signal: AbortSignal.timeout(BACKSTOP_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`http ${res.status}`);
  const data = (await res.json()) as { output?: { content?: { text?: string }[] }[] };
  const out = (data.output ?? []).flatMap((o) => o.content ?? []).map((c) => c.text ?? "").join("");
  return (JSON.parse(out) as { risk?: unknown }).risk === true;
};
