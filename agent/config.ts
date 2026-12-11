/** What a session needs from its speech services, decided from the parent's settings (pure, unit-tested). */
import type { voice } from "@livekit/agents";
import type { ParentSettings } from "@/lib/types";

type ExpressiveOptions = voice.ExpressiveOptions;

export const DEFAULT_PACE = 0.85;
export const CALM_PACE = 0.75;
export const DEFAULT_MODEL = "gpt-6-luna";
/** How much the model thinks before its first word (NANI_LLM_EFFORT overrides): less thinking, faster first word. */
export type Effort = "none" | "minimal" | "low" | "medium";
export const DEFAULT_EFFORT: Effort = "low";
export const llmEffort = (env: Record<string, string | undefined> = process.env): Effort =>
  (["none", "minimal", "low", "medium"] as const).find((e) => e === env.NANI_LLM_EFFORT) ?? DEFAULT_EFFORT;

/** Telugu has no LiveKit turn-detector model: end of turn is silence-based, a little patient for children. */
const TELUGU_ENDPOINTING = { minDelay: 800, maxDelay: 3000 };
/** With the turn detector: its own judgement, bounded. */
const MODEL_ENDPOINTING = { minDelay: 500, maxDelay: 3000 };

/** English: everything through LiveKit Inference, billed to the LiveKit project (no other speech keys). */
export const EN_STT = { model: "deepgram/nova-3", language: "en-IN" } as const;
/**
 * Inworld TTS 2, "Priya": female, Indian English accent (Inworld voice lists). Other Indian female voices there:
 * Anjali, Saanvi; "Ashley" is the warm American one. Override with NANI_TTS="model:voice".
 */
export const EN_TTS = "inworld/inworld-tts-2:Priya";
/** For a voice that takes a spoken delivery direction (Google Gemini TTS). */
const NANI_STYLE =
  "A warm, gentle Indian grandmother telling a bedtime story to a small child: soft, smiling, unhurried, " +
  "with natural pauses and expression. Indian English accent.";
const CALM_STYLE = " Slow and sleepy, very soothing.";

/** Provider options for Nani's delivery: a little slower than normal, slower still for Calm sleep. */
const STORYTELLER_DELIVERY =
  "You are a grandmother telling a bedtime story to a small child. Sound warm and alive: let your voice follow the " +
  "story (curious, excited, hushed for a secret, a soft chuckle at something funny), and give characters a little " +
  "voice of their own. Stay gentle: never scary, sarcastic or loud.";

/** Expressive delivery for a storyteller: no "um"s, no crying or coughs, slower at bedtime. */
export function expressiveOptions(calm: boolean): ExpressiveOptions {
  return {
    speechSteering: {
      disfluencies: false,
      nonverbalSounds: { crying: false, reflexSounds: false },
      pace: calm ? "slow" : "normal",
    },
    ttsInstructionsAppend: STORYTELLER_DELIVERY,
  };
}

function ttsOptions(model: string, calm: boolean): Record<string, unknown> {
  if (model.startsWith("inworld/")) return { speaking_rate: calm ? 0.85 : 0.95 };
  if (model.startsWith("google/")) return { style: NANI_STYLE + (calm ? CALM_STYLE : "") };
  if (model.startsWith("cartesia/")) return { speed: calm ? "slow" : "normal" };
  return {};
}

type SarvamSpeech = {
  kind: "sarvam";
  stt: { model: "saaras:v3"; languageCode: "en-IN" | "hi-IN" | "te-IN"; mode: "transcribe" | "codemix" };
  tts: { model: "bulbul:v3"; speaker: string; targetLanguageCode: "en-IN" | "hi-IN" | "te-IN"; pace: number };
};
type LiveKitSpeech = {
  kind: "livekit";
  stt: { model: string; language: string };
  tts: { model: string; voice: string; sampleRate: number; options: Record<string, unknown> };
  /** LiveKit's expressive mode: the model marks each line's delivery (playful, hushed, a chuckle) and the TTS acts it. */
  expressive: ExpressiveOptions;
};

export type SessionConfig = {
  /** English runs on LiveKit Inference; Hindi and Telugu (hidden in the parent setup for now) on Sarvam. */
  speech: SarvamSpeech | LiveKitSpeech;
  llm: { model: string };
  /** true: LiveKit's turn-detector model (English, Hindi); false: VAD/STT endpointing (Telugu). */
  turnDetector: boolean;
  endpointing: { minDelay: number; maxDelay: number };
};

export function sessionConfig(s: ParentSettings, env: Record<string, string | undefined> = process.env): SessionConfig {
  const calm = s.priorities.includes("calm");
  const common = {
    llm: { model: env.NANI_LLM_MODEL || DEFAULT_MODEL },
    turnDetector: s.mainLang !== "te",
    endpointing: s.mainLang === "te" ? TELUGU_ENDPOINTING : MODEL_ENDPOINTING,
  };
  if (s.mainLang === "en") {
    const spec = env.NANI_TTS || EN_TTS;
    const cut = spec.indexOf(":");
    const tts = { model: cut < 0 ? spec : spec.slice(0, cut), voice: cut < 0 ? "" : spec.slice(cut + 1) };
    return {
      ...common,
      speech: {
        kind: "livekit",
        stt: { ...EN_STT },
        tts: { ...tts, sampleRate: 24000, options: ttsOptions(tts.model, calm) },
        expressive: expressiveOptions(calm),
      },
    };
  }
  const code = s.mainLang === "hi" ? "hi-IN" : "te-IN";
  return {
    ...common,
    speech: {
      kind: "sarvam",
      stt: { model: "saaras:v3", languageCode: code, mode: "codemix" },
      tts: { model: "bulbul:v3", speaker: env.NANI_TTS_VOICE || "ritu", targetLanguageCode: code, pace: calm ? CALM_PACE : DEFAULT_PACE },
    },
  };
}

/**
 * GPT-Live (OpenAI's full-duplex voice model) instead of STT -> LLM -> TTS, when NANI_ENGINE=live.
 * Billed to the OpenAI key (OPENAI_API_KEY): the voice per minute, the backend model per token.
 */
export type LiveConfig = {
  model: string;
  /** A named voice ("marin"), or a custom (prompt-designed) voice by id. */
  voice: string | { id: string };
  /** The Responses model GPT-Live hands story work (the tools) to. */
  backend: string;
  /** The backend only picks a tool and copies text: little thinking keeps the hand-off fast. */
  effort: "none" | "low";
};
/** "none" was tried (2026-12-11): faster, but the helper chained next_part calls and dropped "hand off again". */
export const DEFAULT_LIVE_EFFORT = "low";
export const DEFAULT_LIVE_MODEL = "gpt-live-1.1";
export const DEFAULT_LIVE_VOICE = "marin";
export const liveEngine = (env: Record<string, string | undefined> = process.env): boolean => env.NANI_ENGINE === "live";
export function liveConfig(env: Record<string, string | undefined> = process.env): LiveConfig {
  const v = env.NANI_LIVE_VOICE?.trim();
  return {
    model: env.NANI_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL,
    voice: v ? (v.startsWith("voice_") ? { id: v } : v) : DEFAULT_LIVE_VOICE,
    backend: env.NANI_LIVE_BACKEND?.trim() || env.NANI_LLM_MODEL?.trim() || DEFAULT_MODEL,
    effort: (["none", "low"] as const).find((e) => e === env.NANI_LIVE_EFFORT) ?? DEFAULT_LIVE_EFFORT,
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
