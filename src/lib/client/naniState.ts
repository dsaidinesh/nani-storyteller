// Pure screen state for the Nani page. No browser APIs here, so it is unit-tested.
import type { Phase, Recap, ServiceStatus, TurnResult } from "@/lib/types";

export type Voice = "idle" | "listening" | "thinking" | "speaking";
export type Screen = "welcome" | "talk" | "recap" | "lost";
export type InputMode = "record" | "browser" | "tap";
export type Notice = "retry" | "tapHint" | "tapRetry" | null;

export type NaniState = {
  screen: Screen;
  voice: Voice;
  turn: TurnResult | null;
  childLine: string | null;
  recap: Recap | null;
  inputMode: InputMode;
  notice: Notice;
  /** The mic permission prompt / getUserMedia is in flight. */
  micStarting: boolean;
};

export type NaniAction =
  | { type: "start" }
  | { type: "listen" }
  | { type: "submit"; childLine?: string }
  | { type: "turn"; turn: TurnResult }
  | { type: "spoken" }
  | { type: "recap"; recap: Recap }
  | { type: "lost" }
  | { type: "micStarting" }
  | { type: "micCancelled" }
  | { type: "failed"; via?: "voice" | "tap" }
  | { type: "inputMode"; mode: InputMode }
  | { type: "reset" };

export const initialNaniState: NaniState = {
  screen: "welcome",
  voice: "idle",
  turn: null,
  childLine: null,
  recap: null,
  inputMode: "record",
  notice: null,
  micStarting: false,
};

export function isEndPhase(phase: Phase | undefined): boolean {
  return phase === "done" || phase === "disclosure-ended";
}

export function naniReducer(state: NaniState, action: NaniAction): NaniState {
  switch (action.type) {
    case "start":
      return { ...initialNaniState, inputMode: state.inputMode, screen: "talk", voice: "thinking" };
    case "micStarting":
      return { ...state, micStarting: true, notice: state.notice === "tapHint" ? "tapHint" : null };
    case "micCancelled":
      return { ...state, micStarting: false, notice: null };
    case "listen":
      return {
        ...state,
        voice: "listening",
        micStarting: false,
        notice: state.notice === "tapHint" ? "tapHint" : null,
      };
    case "submit":
      return {
        ...state,
        voice: "thinking",
        childLine: action.childLine ?? state.childLine,
        notice: state.notice === "tapHint" ? "tapHint" : null,
      };
    case "turn": {
      const heard = action.turn.transcript?.trim();
      return {
        ...state,
        turn: action.turn,
        voice: "speaking",
        childLine: heard ? heard : state.childLine,
      };
    }
    case "spoken":
      return { ...state, voice: "idle" };
    case "recap":
      return { ...state, screen: "recap", voice: "idle", recap: action.recap };
    case "lost":
      return { ...state, screen: "lost", voice: "idle" };
    case "failed": {
      const notice: Notice =
        action.via === "tap" ? "tapRetry" : state.inputMode === "tap" ? "tapHint" : "retry";
      return { ...state, voice: "idle", micStarting: false, notice };
    }
    case "inputMode":
      return {
        ...state,
        inputMode: action.mode,
        micStarting: action.mode === "tap" ? false : state.micStarting,
        notice: action.mode === "tap" ? "tapHint" : state.notice === "tapHint" ? null : state.notice,
      };
    case "reset":
      return { ...initialNaniState, inputMode: state.inputMode };
  }
}

/** Talk and picture taps are allowed only when Nani is waiting for the child. */
export function canAnswer(state: NaniState): boolean {
  return (
    state.screen === "talk" &&
    state.voice === "idle" &&
    !state.micStarting &&
    !!state.turn &&
    !isEndPhase(state.turn.phase)
  );
}

export type StatusSummary = "live" | "fallback" | "key not set";

/** One word for the judges' pill: any missing key wins, then any fallback source. */
export function summarizeStatus(
  status: ServiceStatus | null,
  sources?: TurnResult["sources"],
): StatusSummary | null {
  if (!status) return null;
  if (status.stt !== "live" || status.llm !== "live" || status.tts !== "live") return "key not set";
  const used = sources ? [sources.stt, sources.llm] : [];
  if (used.some((s) => /fallback|scripted|browser/i.test(s))) return "fallback";
  return "live";
}

/** "45 sec", "~2 min" — rounded the way a parent would say it. */
export function formatSpokenTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} sec`;
  return `~${Math.round(s / 60)} min`;
}
