/** What a session needs from its speech services, decided from the parent's settings (pure, unit-tested). */
import type { ParentSettings } from "@/lib/types";

export const DEFAULT_PACE = 0.85;
export const CALM_PACE = 0.75;
export const DEFAULT_MODEL = "gpt-6-luna";

/** Telugu has no LiveKit turn-detector model: end of turn is silence-based, a little patient for children. */
const TELUGU_ENDPOINTING = { minDelay: 800, maxDelay: 3000 };
/** With the turn detector: its own judgement, bounded. */
const MODEL_ENDPOINTING = { minDelay: 500, maxDelay: 3000 };

export type SessionConfig = {
  stt: { model: "saaras:v3"; languageCode: "en-IN" | "hi-IN" | "te-IN"; mode: "transcribe" | "codemix" };
  tts: { model: "bulbul:v3"; speaker: string; targetLanguageCode: "en-IN" | "hi-IN" | "te-IN"; pace: number };
  llm: { model: string };
  /** true: LiveKit's turn-detector model (English, Hindi); false: VAD/STT endpointing (Telugu). */
  turnDetector: boolean;
  endpointing: { minDelay: number; maxDelay: number };
};

export function sessionConfig(s: ParentSettings, env: NodeJS.ProcessEnv = process.env): SessionConfig {
  const code = s.mainLang === "en" ? "en-IN" : s.mainLang === "hi" ? "hi-IN" : "te-IN";
  const calm = s.priorities.includes("calm");
  return {
    stt: { model: "saaras:v3", languageCode: code, mode: s.mainLang === "en" ? "transcribe" : "codemix" },
    tts: {
      model: "bulbul:v3",
      speaker: env.NANI_TTS_VOICE || "ritu",
      targetLanguageCode: code,
      pace: calm ? CALM_PACE : DEFAULT_PACE,
    },
    llm: { model: env.NANI_LLM_MODEL || DEFAULT_MODEL },
    turnDetector: s.mainLang !== "te",
    endpointing: s.mainLang === "te" ? TELUGU_ENDPOINTING : MODEL_ENDPOINTING,
  };
}

/** Sessions one agent worker runs at once, unless NANI_MAX_JOBS says otherwise. */
export const DEFAULT_MAX_JOBS = 10;

/**
 * The worker's load as the share of its session cap in use; the worker stops taking jobs at 1 (self-hosted,
 * loadThreshold 1). LiveKit Cloud fixes the threshold at 0.7, so there it is full at 70% of the cap.
 */
export function jobLoad(active: number, env: Record<string, string | undefined> = process.env): number {
  const max = Number(env.NANI_MAX_JOBS);
  return active / (Number.isInteger(max) && max > 0 ? max : DEFAULT_MAX_JOBS);
}
