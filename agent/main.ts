/**
 * The Nani voice agent (LiveKit Agents for Node). One job per child session: the page's token dispatches
 * agent "nani" with the parent's settings as job metadata.
 *
 * Dev:   npm run agent:dev     (needs LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET, OPENAI_API_KEY, SARVAM_API_KEY)
 * Prod:  npm run agent:start
 */
import { fileURLToPath } from "node:url";
import { cli, defineAgent, inference, ServerOptions, voice, type JobContext, type JobProcess } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import * as sarvam from "@livekit/agents-plugin-sarvam";
import * as silero from "@livekit/agents-plugin-silero";
import { getLib } from "@/lib/library";
import { AGENT_NAME, parseMsg, TAP_TOPIC, UI_TOPIC, type EndReason, type UiMsg } from "@/lib/live/protocol";
import { parseSettings } from "@/lib/story/settings";
import { sessionConfig } from "./config";
import { buildInstructions } from "./instructions";
import { buildRecap } from "./recap";
import { DISCLOSURE_TEXT, phraseRisk, riskClassifier } from "./safety";
import { StoryState } from "./state";
import { makeTools } from "./tools";

/** Seconds of silence (both sides) before the child counts as away. */
const AWAY_SECONDS = 25;
/** How often the hard stop is checked. */
const CLOCK_MS = 15_000;
/** Nani's tool chains (note_answer → next_part, set_child_name → list_stories) need a few steps. */
const MAX_TOOL_STEPS = 5;

/** The hooks NaniAgent needs from the session wiring in entry(). */
type Gate = {
  onChildLine: (text: string) => void;
  disclose: (text: string) => Promise<void>;
};

export class NaniAgent extends voice.Agent {
  constructor(
    instructions: string,
    tools: ReturnType<typeof makeTools>,
    private readonly gate: Gate,
    private readonly lang: StoryState["lang"],
  ) {
    super({ instructions, tools });
  }

  /** The safety gate: runs on every final child turn before the LLM replies. */
  override async onUserTurnCompleted(_chatCtx: unknown, newMessage: { textContent?: string }): Promise<void> {
    const text = newMessage.textContent?.trim() ?? "";
    if (!text) return;
    this.gate.onChildLine(text);
    if (phraseRisk(text)) {
      await this.gate.disclose(text);
      throw new voice.StopResponse();
    }
    // Telugu's phrase list is small: a classifier double-checks, in parallel with Nani's reply.
    if (this.lang === "te") {
      void riskClassifier(text)
        .then((risk) => (risk ? this.gate.disclose(text) : undefined))
        .catch((e) => console.warn(`[nani] safety backstop failed (${e instanceof Error ? e.message : "error"})`));
    }
  }
}

export default defineAgent({
  prewarm: async (proc: JobProcess) => {
    proc.userData.vad = await silero.VAD.load();
  },

  entry: async (ctx: JobContext) => {
    let raw: unknown = null;
    try {
      raw = JSON.parse(ctx.job.metadata || "null");
    } catch {
      raw = null;
    }
    const settings = parseSettings((raw as { settings?: unknown } | null)?.settings ?? raw);
    if (!settings) {
      console.warn("[nani] job without valid parent settings; not starting");
      ctx.shutdown("no_settings");
      return;
    }
    await ctx.connect();

    const state = new StoryState(getLib(), settings);
    const cfg = sessionConfig(settings);

    const ui = (m: UiMsg) => {
      void ctx.room.localParticipant
        ?.sendText(JSON.stringify(m), { topic: UI_TOPIC })
        .catch((e: unknown) => console.warn(`[nani] ui send failed (${e instanceof Error ? e.message : "error"})`));
    };

    const session = new voice.AgentSession({
      vad: ctx.proc.userData.vad as silero.VAD,
      stt: new sarvam.STT(cfg.stt),
      llm: new openai.responses.LLM({ model: cfg.llm.model, reasoning: { effort: "low" } }),
      tts: new sarvam.TTS(cfg.tts),
      maxToolSteps: MAX_TOOL_STEPS,
      userAwayTimeout: AWAY_SECONDS,
      turnHandling: {
        turnDetection: cfg.turnDetector ? new inference.TurnDetector() : "vad",
        endpointing: cfg.endpointing,
        interruption: { enabled: true, resumeFalseInterruption: true },
      },
    });
    let ending = false;
    const end = async (reason: EndReason) => {
      if (ending) return;
      ending = true;
      clearInterval(clock);
      ui({ type: "recap", recap: buildRecap(state) });
      ui({ type: "ended", reason });
      // Let the last line finish playing, then leave.
      session.shutdown({ drain: true, reason });
    };

    const disclose = async (text: string) => {
      if (ending) return;
      state.flag(text);
      ui({ type: "flag", flag: state.flags.at(-1)! });
      await session.interrupt({ force: true }).await.catch(() => undefined);
      const handle = session.say(DISCLOSURE_TEXT[state.lang], { allowInterruptions: false, addToChatCtx: false });
      await handle.waitForPlayout().catch(() => undefined);
      await end("disclosure");
    };

    const tools = makeTools(state, ui, end);
    const agent = new NaniAgent(
      buildInstructions({ lang: state.lang, age: settings.age, priorities: settings.priorities }),
      tools,
      { onChildLine: (t) => state.childSaid(t), disclose },
      state.lang,
    );


    // Taps from the page: a story card or an answer chip, spoken to Nani as the child's words.
    ctx.room.registerTextStreamHandler(TAP_TOPIC, (reader) => {
      void reader.readAll().then((text) => {
        const tap = parseMsg(text, "tap");
        if (!tap || ending) return;
        const said = tap.type === "pick" ? `(tapped) I pick the story with id ${tap.storyId}` : `(tapped) ${tap.label}`;
        state.childSaid(tap.type === "pick" ? tap.storyId : tap.label);
        session.interrupt();
        session.generateReply({ userInput: said });
      });
    });

    // A quiet child: one gentle check-in, then good night.
    let checkedIn = false;
    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
      if (ev.newState !== "away" || ending) return;
      if (!checkedIn) {
        checkedIn = true;
        session.generateReply({
          instructions: "The child has been quiet for a while. In one short, soft line, check whether they are still there.",
        });
      } else {
        const h = session.generateReply({
          instructions: "The child is still quiet, probably asleep. Say one short, soft good night. Do not call any tool.",
          toolChoice: "none",
        });
        void h.waitForPlayout().then(() => end("silence"));
      }
    });
    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => {
      if (ev.newState === "speaking") checkedIn = false;
    });

    // The hard stop: the parent's length + 5 minutes, whatever is happening.
    const clock = setInterval(() => {
      if (!state.pastHardStop() || ending) return;
      const h = session.generateReply({
        instructions: "Time is up for tonight. Say one short, warm good night. Do not call any tool.",
        toolChoice: "none",
      });
      void h.waitForPlayout().then(() => end("timeout"));
    }, CLOCK_MS);

    ctx.addShutdownCallback(async () => {
      clearInterval(clock);
    });

    await session.start({ agent, room: ctx.room });
    session.generateReply({ instructions: "Greet the child warmly as Nani, in one or two short lines, and ask their name." });
  },
});

// Run as a worker only when executed directly (tests import NaniAgent without starting one).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: AGENT_NAME }));
}
