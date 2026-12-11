/**
 * How a Nani session ends, kept apart from the LiveKit wiring in main.ts so it can be tested with a fake session.
 *
 * Every ending (good night tool, silence, hard stop, disclosure, or the SDK closing the session itself) goes
 * through one path: the recap and "ended" reach the page once, the session drains so the last line plays out,
 * and once it has closed the agent leaves the room. Timers never touch a session that is closing or closed.
 */
import type { EndReason, TapMsg, UiMsg } from "@/lib/live/protocol";
import type { Recap, SafetyFlag } from "@/lib/types";

/** The part of a LiveKit SpeechHandle used here. */
export type HandleLike = { waitForPlayout(): Promise<void> };

/** The part of voice.AgentSession used here. */
export type SessionLike = {
  generateReply(o: { instructions?: string; userInput?: string; toolChoice?: "none" }): HandleLike;
  /** Throws when the current speech disallows interruptions (and force is false) or the session isn't running. */
  interrupt(o?: { force?: boolean }): { await: Promise<unknown> };
  shutdown(o: { drain: boolean; reason: string }): void;
};

export type LifecycleDeps = {
  session: SessionLike;
  /** Sends one message to the page; resolves once sent (never rejects). */
  ui: (m: UiMsg) => Promise<void>;
  recap: () => Recap;
  flag: (words: string) => void;
  lastFlag: () => SafetyFlag;
  childSaid: (text: string) => void;
  pastHardStop: () => boolean;
  disclosureText: string;
  /** Speaks a fixed line, uninterruptibly where the engine allows (pipeline: session.say; GPT-Live: asks the model). */
  sayLine: (text: string) => HandleLike;
  /** A story is mid-way with its next part due: a quiet pause then means Nani stalled, not that the child left. */
  storyGoesOn?: () => boolean;
  /** Time since the last story part was handed out (GPT-Live's stall watch). */
  msSinceLastPart?: () => number;
  /** After the session has closed: leave the room and end the job. */
  leave: (reason: string) => Promise<void>;
  /** Silence after the check-in before the good night. */
  awayMs: number;
  /** How often the hard stop is checked. */
  clockMs: number;
};

const GOODNIGHT_SILENCE =
  "The child is still quiet, probably asleep. Say one short, soft good night. Do not call any tool.";
const GOODNIGHT_TIMEOUT = "Time is up for tonight. Say one short, warm good night. Do not call any tool.";
const GOODNIGHT_STOP = "The child wants to stop now. Say one short, warm good night. Do not call any tool.";

/** A short line asking to stop (English or Telugu). Inside a long sentence "stop" is usually about the story. */
const STOP_WORDS =
  /\b(stop|bye|good ?night|enough|no more|i('?m| am) (done|sleepy|tired)|i want to sleep|aapu|aapey|chaalu)\b|ఆపు|చాలు/i;
/** The answer to Nani's "shall we stop?". */
const YES_WORDS = /^(yes|yeah|yep|ok|okay|haan|ha|avunu)\b|^అవును/i;
const NO_WORDS = /^(no|nope|nahi|kaadu|ledu)\b|^కాదు|^లేదు/i;
const SHORT_LINE_WORDS = 6;
/** How long after "stop" a yes still counts as the answer. */
const STOP_CONFIRM_MS = 20_000;

const CARRY_ON = "Carry on with the story now: hand off to your helper for the next part. Don't ask if the child is there.";

/** A part takes 10-20 s to tell: no new part for this long means the hand-off for the next one got stuck. */
const STALL_MS = 40_000;

const CHECK_IN =
  "The child has been quiet for a while. In one short, soft line, check whether they are still there.";

const warn = (what: string, e: unknown) =>
  console.warn(`[nani] ${what} (${e instanceof Error ? e.message : "error"})`);

export function createLifecycle(d: LifecycleDeps) {
  /** recap + ended have been sent. */
  let ended = false;
  /** The session has closed (our drain finished, or the SDK closed it). */
  let closed = false;
  /** An ending is under way (good night playing, disclosure line, or ended): no new replies for taps. */
  let closing = false;
  let disclosing = false;
  let checkedIn = false;
  let lastNudgeAt = 0;
  /** When the child last asked to stop (Nani then asks "shall we stop?"); 0 when not pending. */
  let stopAskedAt = 0;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let clock: ReturnType<typeof setInterval> | undefined;

  const clearSilence = () => {
    clearTimeout(silenceTimer);
    silenceTimer = undefined;
  };
  const clearTimers = () => {
    clearSilence();
    clearInterval(clock);
    clock = undefined;
  };

  /** generateReply, or null when the session can't take one (closed, or it threw). */
  const reply = (o: Parameters<SessionLike["generateReply"]>[0]): HandleLike | null => {
    if (closed) return null;
    try {
      return d.session.generateReply(o);
    } catch (e) {
      warn("reply failed", e);
      return null;
    }
  };
  /** interrupt(); false when it threw (uninterruptible speech, or the session is not running). */
  const interrupt = (force = false): boolean => {
    try {
      void d.session.interrupt({ force }).await.catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  };
  const playout = (h: HandleLike | null) => (h ? h.waitForPlayout().catch(() => undefined) : Promise.resolve());

  const sendEnd = async (reason: EndReason) => {
    await d.ui({ type: "recap", recap: d.recap() });
    await d.ui({ type: "ended", reason });
  };

  /** The one end path: recap + ended once, then drain (the last line plays), then leave on close. */
  const end = async (reason: EndReason): Promise<void> => {
    if (ended) return;
    ended = closing = true;
    clearTimers();
    await sendEnd(reason);
    if (closed) return;
    try {
      d.session.shutdown({ drain: true, reason });
    } catch (e) {
      warn("shutdown failed", e);
    }
  };

  /** A short good night (no tools), then end with `reason` unless a disclosure took over meanwhile. */
  const goodnight = async (instructions: string, reason: EndReason) => {
    if (closing) return;
    closing = true;
    clearTimers();
    interrupt();
    await playout(reply({ instructions, toolChoice: "none" }));
    if (!disclosing) await end(reason);
  };

  return {
    end,

    /** The child may be disclosing harm: one flag, the fixed line (uninterruptible), then end. */
    async disclose(text: string): Promise<void> {
      if (disclosing || ended) return;
      disclosing = closing = true;
      clearTimers();
      d.flag(text);
      void d.ui({ type: "flag", flag: d.lastFlag() });
      void d.ui({ type: "stories", cards: [] });
      void d.ui({ type: "choices", options: [] });
      interrupt(true);
      let h: HandleLike | null = null;
      if (!closed) {
        try {
          h = d.sayLine(d.disclosureText);
        } catch (e) {
          warn("disclosure line failed", e);
        }
      }
      await playout(h);
      await end("disclosure");
    },

    /** True once an ending is under way: the agent stops replying to the child. */
    isClosing: () => closing,

    /**
     * A final line the child said. "Stop" alone only makes Nani ask; a yes (or stop again) right after ends the
     * session for sure, whether or not the model would have ended it.
     */
    heard(text: string): void {
      if (closing || closed) return;
      const t = text.trim().replace(/[.!?,]+$/, "");
      if (!t || t.split(/\s+/).length > SHORT_LINE_WORDS) return;
      const pending = stopAskedAt > 0 && Date.now() - stopAskedAt < STOP_CONFIRM_MS;
      if (pending && (YES_WORDS.test(t) || STOP_WORDS.test(t))) void goodnight(GOODNIGHT_STOP, "goodnight");
      else if (STOP_WORDS.test(t)) stopAskedAt = Date.now();
      else if (NO_WORDS.test(t)) stopAskedAt = 0;
    },

    /** A story card or answer chip tapped on the page, or the (confirmed) Stop button. */
    onTap(tap: TapMsg): void {
      if (closing || closed) return;
      if (tap.type === "stop") {
        void goodnight(GOODNIGHT_STOP, "goodnight");
        return;
      }
      checkedIn = false;
      clearSilence();
      if (!interrupt()) return; // Nani's current line can't be cut: drop the tap.
      // Only an answer the child chose counts as their words; a story id is not something they said.
      if (tap.type === "choice") d.childSaid(tap.label);
      const said = tap.type === "pick" ? `(tapped) I pick the story with id ${tap.storyId}` : `(tapped) ${tap.label}`;
      reply({ userInput: said });
    },

    /** The SDK's user state: "away" after silence on both sides, "speaking" when the child talks. */
    onUserState(state: string): void {
      if (state === "speaking") {
        checkedIn = false;
        clearSilence();
        return;
      }
      if (state !== "away" || closing || checkedIn) return;
      // GPT-Live sometimes ends a part without handing off for the next one: the story just goes on.
      if (d.storyGoesOn?.()) {
        reply({ instructions: CARRY_ON });
        return;
      }
      checkedIn = true;
      // The SDK won't say "away" again while the child stays silent: after the check-in, our own timer decides.
      void playout(reply({ instructions: CHECK_IN })).then(() => {
        if (!checkedIn || closing) return;
        clearSilence();
        silenceTimer = setTimeout(() => void goodnight(GOODNIGHT_SILENCE, "silence"), d.awayMs);
      });
    },

    /**
     * The hard stop: the parent's length + 5 minutes, whatever is happening. Fires once. Also GPT-Live's stall
     * watch: a story mid-way with no new part for 40 s gets a nudge to carry on (at most every 40 s).
     */
    startClock(): void {
      clearInterval(clock);
      clock = setInterval(() => {
        if (closing) return;
        if (d.pastHardStop()) {
          void goodnight(GOODNIGHT_TIMEOUT, "timeout");
          return;
        }
        const since = d.msSinceLastPart?.();
        if (since === undefined || since < STALL_MS || !d.storyGoesOn?.() || Date.now() - lastNudgeAt < STALL_MS) return;
        lastNudgeAt = Date.now();
        reply({ instructions: CARRY_ON });
      }, d.clockMs);
    },

    /** The job is shutting down (its room is gone): stop every timer, touch nothing else. */
    dispose(): void {
      closed = closing = true;
      clearTimers();
    },

    /** The session closed (after our drain, or by itself on an error or the child leaving). */
    async onClose(reason: string): Promise<void> {
      if (closed) return;
      closed = closing = true;
      clearTimers();
      if (!ended) {
        ended = true;
        await sendEnd("error");
      }
      await d.leave(reason);
    },
  };
}

export type Lifecycle = ReturnType<typeof createLifecycle>;
