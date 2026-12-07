// Thin fetch wrappers for the Nani API routes.
import { savedSettingsForSession } from "@/lib/parent/storage";
import type { Recap, ServiceStatus, StoryLang, TurnResult } from "@/lib/types";

export class SessionLostError extends Error {
  constructor() {
    super("session_not_found");
  }
}

async function json<T>(res: Response): Promise<T> {
  if (res.status === 404) throw new SessionLostError();
  if (!res.ok) throw new Error(`http_${res.status}`);
  return (await res.json()) as T;
}

/** Starts a story session; sends the parent's saved settings when setup is complete. */
export async function startSession(): Promise<TurnResult> {
  const settings = savedSettingsForSession();
  if (!settings) return json(await fetch("/api/session", { method: "POST" }));
  return json(
    await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings }),
    }),
  );
}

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

export type TurnInput =
  | { kind: "audio"; blob: Blob; mimeType: string; durationMs: number }
  | { kind: "text"; text: string; durationMs?: number }
  | { kind: "choice"; choiceId: string };

export async function sendTurn(sessionToken: string, input: TurnInput): Promise<TurnResult> {
  if (input.kind === "audio") {
    const form = new FormData();
    form.append("sessionToken", sessionToken);
    form.append("audio", input.blob, "child-turn");
    form.append("mimeType", input.mimeType);
    form.append("durationMs", String(input.durationMs));
    return json(await fetch("/api/turn", { method: "POST", body: form }));
  }
  const body =
    input.kind === "text"
      ? { sessionToken, text: input.text, durationMs: input.durationMs }
      : { sessionToken, choiceId: input.choiceId };
  return json(
    await fetch("/api/turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

export async function getRecap(sessionToken: string): Promise<Recap> {
  return json(
    await fetch("/api/recap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionToken }),
    }),
  );
}

export async function getStatus(): Promise<ServiceStatus | null> {
  try {
    const res = await fetch("/api/status");
    return res.ok ? ((await res.json()) as ServiceStatus) : null;
  } catch {
    return null;
  }
}
