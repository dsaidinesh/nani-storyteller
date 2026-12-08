import type { ServiceStatus } from "@/lib/types";

const state = (...keys: (string | undefined)[]) => (keys.every(Boolean) ? "live" : "key not set") as ServiceStatus["stt"];

/**
 * Which keys this server has (never the keys themselves). English speech-to-text and voice run on LiveKit
 * Inference, so they follow the LiveKit keys; Sarvam serves only the paused languages and the narrator sample.
 * OpenAI is used by the agent worker, not by this server, so it is not reported here.
 */
export function serviceStatus(): ServiceStatus {
  const env = process.env;
  const livekit = state(env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  return { stt: livekit, tts: livekit, livekit, sarvam: state(env.SARVAM_API_KEY) };
}
