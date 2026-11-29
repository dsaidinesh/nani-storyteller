// Pure screen state for the Nani page. No browser APIs here, so it is unit-tested.
import type { Phase, Recap, ServiceStatus, TurnResult } from "@/lib/types";

export type Voice = "idle" | "listening" | "thinking" | "speaking";
export type Screen = "welcome" | "talk" | "recap" | "lost";
/**
 * How the child answers: "vad" = hands-free, browser VAD + server STT;
 * "browser" = Web Speech recognition (hands-free loop or tap-to-talk);
 * "record" = tap to start, tap to stop, server STT; "tap" = pictures only.
 */
export type InputMode = "vad" | "record" | "browser" | "tap";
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
  /** The mic opens by itself when it's the child's turn (no tap to talk). */
  handsFree: boolean;
  /** Hands-free, but the child pressed "Pause": nothing listens until "Go on". */
  paused: boolean;
  /**
   * Silence turns sent at this pause. The server checks in after the first and
   * goes on with the story after the second; then the next pause starts over.
   */
  silences: number;
  /** The name step went wrong once: offer the "Friend" card from now on. */
  nameHelp: boolean;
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
  | { type: "inputMode"; mode: InputMode; handsFree?: boolean }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "silence" }
  | { type: "nameStuck" }
  | { type: "sttUnavailable"; mode: "browser" | "tap" }
  | { type: "bargeIn" }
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
  handsFree: false,
  paused: false,
  silences: 0,
  nameHelp: false,
};

const keep = (state: NaniState) => ({ inputMode: state.inputMode, handsFree: state.handsFree });

export function isEndPhase(phase: Phase | undefined): boolean {
  return phase === "done" || phase === "disclosure-ended";
}

/**
 * The tap answers to show for this turn: the open pause's pictures (story), "Tell me more"
 * to skip a quiz question (quiz), or "One more story" / "Good night" (offer). Nothing on the
 * name step, the story list or after the end; the server only sends choices where they apply.
 */
export function tapChoices(turn: TurnResult | null): TurnResult["choices"] {
  if (!turn || isEndPhase(turn.phase)) return [];
  return turn.phase === "story" || turn.phase === "quiz" || turn.phase === "offer" ? (turn.choices ?? []) : [];
}

/**
 * Story cards to show: only on the story list (pickStory). At "one more story?" (offer) the
 * server also lists the untold stories (a child may name one), but the screen shows just
 * "One more story" / "Good night": with the cards too, Nani's question had no room at 390×800.
 * "One more story" leads to the list, which leaves out the stories already told.
 */
export function tapStories(turn: TurnResult | null): NonNullable<TurnResult["stories"]> {
  return turn?.phase === "pickStory" ? (turn.stories ?? []) : [];
}

function inNamePhase(state: NaniState): boolean {
  return state.turn?.phase === "name";
}

export function naniReducer(state: NaniState, action: NaniAction): NaniState {
  switch (action.type) {
    case "start":
      return { ...initialNaniState, ...keep(state), screen: "talk", voice: "thinking" };
    case "micStarting":
      return { ...state, micStarting: true, notice: state.notice === "tapHint" ? "tapHint" : null };
    case "micCancelled":
      return { ...state, micStarting: false, notice: null };
    case "listen":
      return {
        ...state,
        voice: "listening",
        micStarting: false,
        // Hands-free reopens the mic by itself: a retry notice stays until the child answers.
        notice: state.notice === "tapHint" || state.handsFree ? state.notice : null,
      };
    case "submit":
      return {
        ...state,
        voice: "thinking",
        // A picture tap during a hands-free mic prompt answers the turn: drop "Mic is starting…".
        micStarting: false,
        childLine: action.childLine ?? state.childLine,
        notice: state.notice === "tapHint" ? "tapHint" : null,
        silences: 0,
      };
    case "silence":
      return { ...state, voice: "thinking", micStarting: false, silences: state.silences + 1 };
    case "turn": {
      const heard = action.turn.transcript?.trim();
      // The name step asked again: the first answer didn't land.
      const nameAgain = action.turn.phase === "name" && inNamePhase(state);
      // The story moved to a new pause (or phase): its silences start from zero.
      const moved =
        action.turn.phase !== state.turn?.phase || action.turn.segmentId !== state.turn?.segmentId;
      return {
        ...state,
        silences: moved ? 0 : state.silences,
        turn: action.turn,
        voice: "speaking",
        childLine: heard ? heard : state.childLine,
        nameHelp: state.nameHelp || nameAgain,
        // Hands-free, the tap hint only covered the silent name step.
        notice: state.handsFree && state.notice === "tapHint" && action.turn.phase !== "name" ? null : state.notice,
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
      return {
        ...state,
        voice: "idle",
        micStarting: false,
        notice,
        nameHelp: state.nameHelp || inNamePhase(state),
      };
    }
    case "inputMode": {
      // "vad" is always hands-free, "record" and "tap" never; "browser" can be either.
      const handsFree =
        action.mode === "vad" ? true : action.mode === "browser" ? (action.handsFree ?? state.handsFree) : false;
      return {
        ...state,
        inputMode: action.mode,
        handsFree,
        paused: handsFree ? state.paused : false,
        micStarting: action.mode === "tap" ? false : state.micStarting,
        notice: action.mode === "tap" ? "tapHint" : state.notice === "tapHint" ? null : state.notice,
      };
    }
    case "pause":
      if (!state.handsFree) return state;
      return {
        ...state,
        paused: true,
        micStarting: false,
        voice: state.voice === "listening" ? "idle" : state.voice,
      };
    case "resume":
      return { ...state, paused: false };
    case "nameStuck":
      return inNamePhase(state) ? { ...state, nameHelp: true, notice: "tapHint" } : state;
    case "sttUnavailable":
      // Server speech-to-text is missing or failed. The server didn't count a
      // miss, so the child says it again into browser speech, or taps.
      return {
        ...naniReducer(state, { type: "inputMode", mode: action.mode }),
        notice: action.mode === "tap" ? "tapHint" : "retry",
        nameHelp: state.nameHelp || inNamePhase(state),
      };
    case "bargeIn":
      return state.voice === "speaking" ? { ...state, voice: "listening" } : state;
    case "reset":
      return { ...initialNaniState, ...keep(state) };
  }
}

/**
 * Talk and picture taps are allowed only when Nani is waiting for the child.
 * Hands-free, the mic is already open on the child's turn and a picture tap
 * still wins over it (an open mic prompt doesn't block pictures either).
 */
export function canAnswer(state: NaniState): boolean {
  if (state.screen !== "talk" || !state.turn || isEndPhase(state.turn.phase)) return false;
  if (state.handsFree) return state.voice === "idle" || state.voice === "listening";
  return state.voice === "idle" && !state.micStarting;
}

/**
 * Hands-free, 12 s of silence on the child's turn: send a silence turn. At a
 * story pause Nani checks in the first time and goes on the second time, so up
 * to two are sent per pause; then just keep listening. On the name step the
 * server would re-ask forever, so show the "Friend" card instead.
 */
export function onSilence(state: NaniState): "send" | "nameHint" | "wait" {
  if (!state.handsFree || state.paused || !canAnswer(state)) return "wait";
  if (inNamePhase(state)) return "nameHint";
  return state.silences >= MAX_SILENCES ? "wait" : "send";
}

/** Silence turns per pause: the first re-asks, the second moves the story on. */
export const MAX_SILENCES = 2;

export type StatusSummary = "live" | "fallback" | "key not set";

/** One word for the judges' pill: any missing key wins, then any fallback source. */
export function summarizeStatus(
  status: ServiceStatus | null,
  sources?: TurnResult["sources"],
): StatusSummary | null {
  if (!status) return null;
  if (status.stt !== "live" || status.llm !== "live" || status.tts !== "live") return "key not set";
  const used = sources ? [sources.stt, sources.llm] : [];
  // "client" = browser speech recognition; "unavailable" = server STT failed this turn.
  if (used.some((s) => /fallback|scripted|browser|client|unavailable/i.test(s))) return "fallback";
  return "live";
}

/** "45 sec", "~2 min" — rounded the way a parent would say it. */
export function formatSpokenTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} sec`;
  return `~${Math.round(s / 60)} min`;
}

/** "3 of 4 right": the recap's line for the end-of-story quiz (Learning setting). */
export function quizLine(quiz: { asked: number; correct: number }): string {
  return `${quiz.correct} of ${quiz.asked} right`;
}
