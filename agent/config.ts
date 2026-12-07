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
