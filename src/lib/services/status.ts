import type { ServiceStatus } from "@/lib/types";

const state = (key: string | undefined) => (key ? "live" : "key not set") as ServiceStatus["stt"];

export function serviceStatus(): ServiceStatus {
  const sarvam = state(process.env.SARVAM_API_KEY);
  return { stt: sarvam, llm: state(process.env.GEMINI_API_KEY), tts: sarvam };
}
