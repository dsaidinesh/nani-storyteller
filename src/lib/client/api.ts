// Thin fetch wrappers for the Nani API routes.
import type { Recap, ServiceStatus, TurnResult } from "@/lib/types";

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

export async function startSession(): Promise<TurnResult> {
  return json(await fetch("/api/session", { method: "POST" }));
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
