// Fetch wrapper for the parent's narrator sample (the child's session runs over LiveKit: see useNaniLive).
import type { StoryLang } from "@/lib/types";

/**
 * The narrator sample for the parent's "Hear the narrator" check.
 * Returns the audio, or null when the server has no voice (204) or fails.
 */
export async function fetchTtsSample(lang: StoryLang): Promise<Blob | null> {
  try {
    // A cold synthesis can be slow; never leave the parent's button busy for ever.
    const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(15000) : undefined;
    const res = await fetch(`/api/tts-sample?lang=${lang}`, { signal });
    if (res.status !== 200) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}
