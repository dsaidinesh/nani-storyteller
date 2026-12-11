import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLifecycle, type SessionLike } from "../agent/lifecycle";
import type { UiMsg } from "@/lib/live/protocol";
import type { Recap, SafetyFlag } from "@/lib/types";

/** A speech handle whose playout the test finishes by hand. */
function handle() {
  let done!: () => void;
  const playout = new Promise<void>((r) => (done = r));
  return { waitForPlayout: () => playout, done };
}

function fakeSession() {
  const replies: { opts: Record<string, unknown>; h: ReturnType<typeof handle> }[] = [];
  const says: { text: string; h: ReturnType<typeof handle> }[] = [];
  let uninterruptible = false;
  const session = {
    generateReply: vi.fn((opts: Record<string, unknown>) => {
      const h = handle();
      replies.push({ opts, h });
      return h;
    }),
    say: vi.fn((text: string) => {
      const h = handle();
      says.push({ text, h });
      return h;
    }),
    interrupt: vi.fn((o?: { force?: boolean }) => {
      if (uninterruptible && !o?.force) throw new Error("speech does not allow interruptions");
      return { await: Promise.resolve() };
    }),
    shutdown: vi.fn(),
  };
  return {
    session: session as SessionLike & typeof session,
    replies,
    says,
    setUninterruptible: (v: boolean) => (uninterruptible = v),
  };
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setup(o: { pastHardStop?: () => boolean; storyGoesOn?: () => boolean; msSinceLastPart?: () => number } = {}) {
  const f = fakeSession();
  const ui: UiMsg[] = [];
  const flags: SafetyFlag[] = [];
  const childSaid = vi.fn();
  const leave = vi.fn().mockResolvedValue(undefined);
  const lc = createLifecycle({
    session: f.session,
    ui: async (m) => void ui.push(m),
    recap: () => ({ flags: [...flags] }) as unknown as Recap,
    flag: (words) => flags.push({ kind: "disclosure", words, at: 0 }),
    lastFlag: () => flags.at(-1)!,
    childSaid,
    pastHardStop: o.pastHardStop ?? (() => false),
    storyGoesOn: o.storyGoesOn,
    msSinceLastPart: o.msSinceLastPart,
    disclosureText: "Please tell a grown-up you trust.",
    sayLine: (text) => f.session.say(text),
    leave,
    awayMs: 25_000,
    clockMs: 15_000,
  });
  return { ...f, ui, flags, childSaid, leave, lc };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("silence: one check-in, then our own timer, then good night", () => {
  it("says good night and ends 25 s after the check-in played, without a second away event", async () => {
    const t = setup();
    t.lc.onUserState("away");
    expect(t.replies).toHaveLength(1);
    t.replies[0].h.done();
    await flush();
    await vi.advanceTimersByTimeAsync(24_000);
    expect(t.replies).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(t.replies).toHaveLength(2);
    expect(t.replies[1].opts).toMatchObject({ toolChoice: "none" });
    t.replies[1].h.done();
    await flush();
    expect(t.ui.map((m) => m.type)).toEqual(["recap", "ended"]);
    expect(t.ui.at(-1)).toEqual({ type: "ended", reason: "silence" });
    expect(t.session.shutdown).toHaveBeenCalledWith({ drain: true, reason: "silence" });
  });

  it("the child speaking after the check-in cancels the good night", async () => {
    const t = setup();
    t.lc.onUserState("away");
    t.replies[0].h.done();
    await flush();
    t.lc.onUserState("speaking");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.replies).toHaveLength(1);
    expect(t.session.shutdown).not.toHaveBeenCalled();
    // ...and a later silence gets a fresh check-in.
    t.lc.onUserState("away");
    expect(t.replies).toHaveLength(2);
  });

  it("a tap after the check-in also cancels the good night", async () => {
    const t = setup();
    t.lc.onUserState("away");
    t.replies[0].h.done();
    await flush();
    t.lc.onTap({ type: "choice", label: "Water" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.replies.filter((r) => r.opts.toolChoice === "none")).toHaveLength(0);
  });
});

describe("hard stop", () => {
  it("fires once: one good night even if ticks keep coming while it plays", async () => {
    let past = false;
    const t = setup({ pastHardStop: () => past });
    t.lc.startClock();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.replies).toHaveLength(0);
    past = true;
    await vi.advanceTimersByTimeAsync(15_000 * 4);
    expect(t.replies).toHaveLength(1);
    expect(t.session.interrupt).toHaveBeenCalled();
    t.replies[0].h.done();
    await flush();
    expect(t.ui.at(-1)).toEqual({ type: "ended", reason: "timeout" });
    expect(t.session.shutdown).toHaveBeenCalledTimes(1);
  });
});

describe("end", () => {
  it("sends recap then ended once, drains the session, and leaves the room after it closes", async () => {
    const t = setup();
    await t.lc.end("goodnight");
    await t.lc.end("goodnight");
    expect(t.ui.map((m) => m.type)).toEqual(["recap", "ended"]);
    expect(t.session.shutdown).toHaveBeenCalledTimes(1);
    expect(t.leave).not.toHaveBeenCalled();
    await t.lc.onClose("goodnight");
    expect(t.leave).toHaveBeenCalledTimes(1);
    expect(t.ui).toHaveLength(2);
  });
});

describe("the SDK closing the session itself", () => {
  it("sends recap + ended(error) once, stops the timers, and leaves", async () => {
    let past = false;
    const t = setup({ pastHardStop: () => past });
    t.lc.startClock();
    t.lc.onUserState("away");
    t.replies[0].h.done();
    await flush();
    await t.lc.onClose("error");
    await t.lc.onClose("error");
    expect(t.ui.map((m) => m.type)).toEqual(["recap", "ended"]);
    expect(t.ui.at(-1)).toEqual({ type: "ended", reason: "error" });
    expect(t.leave).toHaveBeenCalledTimes(1);
    past = true;
    await vi.advanceTimersByTimeAsync(120_000);
    // No timer touches the closed session.
    expect(t.replies).toHaveLength(1);
    expect(t.session.shutdown).not.toHaveBeenCalled();
  });
});

describe("disclose", () => {
  it("is re-entrant safe: one flag, one disclosure line, cards and chips cleared", async () => {
    const t = setup();
    const a = t.lc.disclose("he hits me");
    const b = t.lc.disclose("he hits me again");
    await flush();
    expect(t.flags).toHaveLength(1);
    expect(t.says).toHaveLength(1);
    expect(t.session.interrupt).toHaveBeenCalledTimes(1);
    expect(t.ui).toEqual(
      expect.arrayContaining([
        { type: "flag", flag: t.flags[0] },
        { type: "stories", cards: [] },
        { type: "choices", options: [] },
      ]),
    );
    t.says[0].h.done();
    await Promise.all([a, b]);
    expect(t.ui.at(-1)).toEqual({ type: "ended", reason: "disclosure" });
    expect(t.session.shutdown).toHaveBeenCalledTimes(1);
  });

  it("taps while disclosing are ignored and never throw", async () => {
    const t = setup();
    void t.lc.disclose("he hits me");
    t.setUninterruptible(true);
    expect(() => t.lc.onTap({ type: "choice", label: "Water" })).not.toThrow();
    expect(t.replies).toHaveLength(0);
  });

  it("a disclosure during the hard-stop good night wins: it ends as a disclosure", async () => {
    const t = setup({ pastHardStop: () => true });
    t.lc.startClock();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.replies).toHaveLength(1);
    const d = t.lc.disclose("he hits me");
    t.replies[0].h.done(); // interrupted good night resolves
    await flush();
    t.says[0].h.done();
    await d;
    expect(t.ui.filter((m) => m.type === "ended")).toEqual([{ type: "ended", reason: "disclosure" }]);
  });
});

describe("taps", () => {
  it("a choice is recorded as the child's words; a story pick is not", () => {
    const t = setup();
    t.lc.onTap({ type: "pick", storyId: "the-thirsty-crow" });
    t.lc.onTap({ type: "choice", label: "Water" });
    expect(t.childSaid).toHaveBeenCalledTimes(1);
    expect(t.childSaid).toHaveBeenCalledWith("Water");
    expect(t.replies).toHaveLength(2);
  });

  it("an interrupt that throws drops the tap instead of crashing", () => {
    const t = setup();
    t.setUninterruptible(true);
    expect(() => t.lc.onTap({ type: "choice", label: "Water" })).not.toThrow();
    expect(t.replies).toHaveLength(0);
  });

  it("taps after the session ended are ignored", async () => {
    const t = setup();
    await t.lc.end("goodnight");
    t.lc.onTap({ type: "choice", label: "Water" });
    expect(t.replies).toHaveLength(0);
  });
});

describe("the child wants to stop", () => {
  const endsWithGoodnight = async (t: ReturnType<typeof setup>) => {
    expect(t.replies).toHaveLength(1);
    expect(t.replies[0].opts).toMatchObject({ toolChoice: "none" });
    t.replies[0].h.done();
    await flush();
    expect(t.ui.at(-1)).toEqual({ type: "ended", reason: "goodnight" });
    expect(t.session.shutdown).toHaveBeenCalledTimes(1);
  };

  it("the Stop button: a short good night, then the session ends", async () => {
    const t = setup();
    t.lc.onTap({ type: "stop" });
    await endsWithGoodnight(t);
  });

  it("saying stop, then yes when Nani asks, ends the session", async () => {
    const t = setup();
    t.lc.heard("I want to stop");
    expect(t.replies).toHaveLength(0); // Nani asks "shall we stop?" herself
    t.lc.heard("Yes");
    await endsWithGoodnight(t);
  });

  it("saying stop twice also ends it; in Telugu too", async () => {
    const t = setup();
    t.lc.heard("aapu");
    t.lc.heard("stop stop");
    await endsWithGoodnight(t);
  });

  it("no after stop carries on, and a yes much later is just a yes", async () => {
    const t = setup();
    t.lc.heard("stop");
    t.lc.heard("No");
    t.lc.heard("Yes");
    t.lc.heard("bye");
    await vi.advanceTimersByTimeAsync(30_000);
    t.lc.heard("yes");
    expect(t.replies).toHaveLength(0);
    expect(t.session.shutdown).not.toHaveBeenCalled();
  });

  it("stop inside a long sentence about the story is not a request to stop", () => {
    const t = setup();
    t.lc.heard("I think the crocodile should stop being mean to the monkey");
    t.lc.heard("yes");
    expect(t.replies).toHaveLength(0);
  });
});

describe("a quiet pause in the middle of a story", () => {
  it("Nani carries on with the story instead of asking 'are you there?'", async () => {
    const t = setup({ storyGoesOn: () => true });
    t.lc.onUserState("away");
    expect(t.replies).toHaveLength(1);
    expect(String(t.replies[0].opts.instructions)).toMatch(/next part/);
    t.replies[0].h.done();
    await flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.session.shutdown).not.toHaveBeenCalled();
  });

  it("outside a story (or waiting for an answer) it is the usual check-in", () => {
    const t = setup({ storyGoesOn: () => false });
    t.lc.onUserState("away");
    expect(String(t.replies[0].opts.instructions)).toMatch(/still there/);
  });
});

describe("a story stuck between parts", () => {
  it("after 40 s with no new part, Nani is told to carry on; at most once every 40 s", async () => {
    let since = 10_000;
    const t = setup({ storyGoesOn: () => true, msSinceLastPart: () => since });
    t.lc.startClock();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.replies).toHaveLength(0);
    since = 41_000;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.replies).toHaveLength(1);
    expect(String(t.replies[0].opts.instructions)).toMatch(/next part/);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.replies).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.replies).toHaveLength(2);
  });

  it("no nudge outside a story or while waiting for the child's answer", async () => {
    const t = setup({ storyGoesOn: () => false, msSinceLastPart: () => 99_000 });
    t.lc.startClock();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.replies).toHaveLength(0);
  });
});
