import type { ServiceStatus } from "@/lib/types";

const state = (...keys: (string | undefined)[]) => (keys.every(Boolean) ? "live" : "key not set") as ServiceStatus["stt"];

/** Which services have their keys set (never the keys themselves). */
export function serviceStatus(): ServiceStatus {
  const env = process.env;
  const sarvam = state(env.SARVAM_API_KEY);
  return {
    stt: sarvam,
    llm: state(env.OPENAI_API_KEY),
    tts: sarvam,
    livekit: state(env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET),
  };
}
