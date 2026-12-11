/**
 * Messages between the Nani agent and the page, over LiveKit text streams.
 * Agent → page on UI_TOPIC; page → agent on TAP_TOPIC. Each message is one JSON text.
 */
import type { ProgressRecord, Recap, SafetyFlag } from "@/lib/types";

export const UI_TOPIC = "nani.ui";
export const TAP_TOPIC = "nani.tap";
/** The agent the page's token dispatches (agent/main.ts registers under it). */
export const AGENT_NAME = "nani";
/**
 * The agent name in use: NANI_AGENT_NAME overrides it, so a test build (e.g. the GPT-Live one, "nani-live")
 * can run beside the live agent without taking its sessions. Page server and agent must agree.
 */
export const agentName = (env: Record<string, string | undefined> = process.env): string =>
  env.NANI_AGENT_NAME?.trim() || AGENT_NAME;

export type StoryCard = { id: string; title: string; emoji: string; summary: string; minutes: number };
export type Choice = { emoji: string; label: string };
/** "error": the session closed by itself (a provider failed, or the child left). */
export type EndReason = "goodnight" | "disclosure" | "timeout" | "silence" | "error";

export type UiMsg =
  | { type: "stories"; cards: StoryCard[] }
  | { type: "choices"; options: Choice[] }
  | { type: "record"; record: ProgressRecord }
  | { type: "flag"; flag: SafetyFlag }
  | { type: "recap"; recap: Recap }
  | { type: "ended"; reason: EndReason };

/** A story card or answer chip tapped, or the Stop button (confirmed on the page). */
export type TapMsg = { type: "pick"; storyId: string } | { type: "choice"; label: string } | { type: "stop" };

/** A parsed message of `kind`, or null for anything that isn't one (never trust the wire). */
export function parseMsg(raw: string, kind: "ui"): UiMsg | null;
export function parseMsg(raw: string, kind: "tap"): TapMsg | null;
export function parseMsg(raw: string, kind: "ui" | "tap"): UiMsg | TapMsg | null {
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object" || typeof (o as { type?: unknown }).type !== "string") return null;
  const m = o as Record<string, unknown>;
  if (kind === "tap") {
    if (m.type === "pick" && typeof m.storyId === "string") return { type: "pick", storyId: m.storyId.slice(0, 80) };
    if (m.type === "choice" && typeof m.label === "string") return { type: "choice", label: m.label.slice(0, 80) };
    if (m.type === "stop") return { type: "stop" };
    return null;
  }
  const ok = ["stories", "choices", "record", "flag", "recap", "ended"].includes(m.type as string);
  return ok ? (m as unknown as UiMsg) : null;
}
