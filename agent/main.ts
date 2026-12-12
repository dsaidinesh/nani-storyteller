/**
 * The Nani voice agent (LiveKit Agents for Node). One job per child session: the page's token dispatches
 * agent "nani" with the parent's settings as job metadata.
 *
 * Dev:   npm run agent:dev     (needs LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET, OPENAI_API_KEY, SARVAM_API_KEY)
 * Prod:  npm run agent:start
 */
import { TransformStream, type ReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";
import { cli, defineAgent, inference, llm, ServerOptions, voice, type JobContext, type JobProcess } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import * as sarvam from "@livekit/agents-plugin-sarvam";
import * as silero from "@livekit/agents-plugin-silero";
import { getLib } from "@/lib/library";
import { agentName, parseMsg, type StoryCard, TAP_TOPIC, UI_TOPIC, type UiMsg } from "@/lib/live/protocol";
import { parseSettings } from "@/lib/story/settings";
import { jobLoad, liveConfig, llmEffort, sessionConfig, liveEngine, type SessionConfig } from "./config";
import { buildInstructions } from "./instructions";
import { DIRECT_MAX_WORDS, tellLine } from "./direct";
import { createLifecycle } from "./lifecycle";
import { liveBackendInstructions, liveVoiceInstructions } from "./live";
import { buildRecap } from "./recap";
import { type Backstop, checkChild, DISCLOSURE_TEXT, holdUntilSafe, phraseRisk, riskClassifier } from "./safety";
import { StoryState } from "./state";
import { makeStorySteps, makeTools, SPEAK_IN } from "./tools";
import { louder, outputGain } from "./volume";

/** Seconds of silence (both sides) before the check-in, and again after it before the good night. */
const AWAY_SECONDS = 25;
/** After the session has drained: time for the last audio to reach the page before the room is deleted. */
const LEAVE_GRACE_MS = 2_000;
/** How often the hard stop is checked. */
const CLOCK_MS = 15_000;
/** Nani's tool chains (note_answer → next_part, set_child_name → list_stories) need a few steps. */
const MAX_TOOL_STEPS = 5;

/** The hooks NaniAgent needs from the session wiring in entry(). */
type Gate = {
  onChildLine: (text: string) => void;
  disclose: (text: string) => Promise<void>;
  /** True once the session is ending (good night or disclosure line playing): no new replies. */
  isClosing?: () => boolean;
};

/** Makes Nani's audio louder (phones played her too quietly). Frames are boosted in place; gain 1 passes through. */
function boosted<F extends { data: Int16Array }>(audio: ReadableStream<F> | null, gain: number): ReadableStream<F> | null {
  if (!audio || gain === 1) return audio;
  return audio.pipeThrough(
    new TransformStream<F, F>({
      transform(frame, out) {
        louder(frame.data, gain, frame.data);
        out.enqueue(frame);
      },
    }),
  );
}

export class NaniAgent extends voice.Agent {
  /** The safety verdict on the child's latest line. Nani's next reply is held until it is in. */
  private verdict: Promise<"ok" | "disclosure"> = Promise.resolve("ok");
  private readonly gain = outputGain();

  constructor(
    instructions: string,
    tools: ReturnType<typeof makeTools> | Record<string, never>,
    private readonly gate: Gate,
    private readonly backstop: Backstop = riskClassifier,
  ) {
    super({ instructions, tools });
  }

  /**
   * The safety gate, the same in every language: runs on every final child turn before the LLM replies.
   * A phrase hit stops the turn at once. Otherwise the classifier runs alongside the LLM, and llmNode holds
   * Nani's reply until it answers, so a risky line is never answered with story talk.
   */
  override async onUserTurnCompleted(_chatCtx: unknown, newMessage: { textContent?: string }): Promise<void> {
    const text = newMessage.textContent?.trim() ?? "";
    if (!text) return;
    this.gate.onChildLine(text);
    if (phraseRisk(text)) {
      await this.gate.disclose(text);
      throw new voice.StopResponse();
    }
    // The classifier runs even while Nani says good night (e.g. the child said "stop" then something worrying):
    // a disclosure overrides the good night. Only the reply is skipped when closing.
    const verdict = checkChild(text, this.backstop);
    void verdict.then((v) => (v === "disclosure" ? this.gate.disclose(text) : undefined));
    if (this.gate.isClosing?.()) throw new voice.StopResponse();
    this.verdict = verdict;
  }

  override async llmNode(
    chatCtx: llm.ChatContext,
    toolCtx: llm.ToolContext,
    modelSettings: voice.ModelSettings,
  ): Promise<ReadableStream<llm.ChatChunk | string> | null> {
    const reply = await voice.Agent.default.llmNode(this, chatCtx, toolCtx, modelSettings);
    return reply && holdUntilSafe(this.verdict, reply);
  }

  /** Nani's speech, made louder before it is sent (phones played her too quietly). Frames are boosted in place. */
  override async ttsNode(
    text: Parameters<voice.Agent["ttsNode"]>[0],
    modelSettings: voice.ModelSettings,
  ): ReturnType<voice.Agent["ttsNode"]> {
    return boosted(await voice.Agent.default.ttsNode(this, text, modelSettings), this.gain);
  }
}

/**
 * Nani on GPT-Live (NANI_ENGINE=live): the model hears and speaks itself, so the pipeline's turn hooks don't run.
 * The safety check runs on the child's transcripts instead (see entry), and the volume boost on the model's audio.
 */
export class LiveNaniAgent extends voice.Agent {
  private readonly gain = outputGain();

  constructor(instructions: string, tools: ReturnType<typeof makeTools>) {
    super({ instructions, tools });
  }

  override async realtimeAudioOutputNode(
    audio: Parameters<voice.Agent["realtimeAudioOutputNode"]>[0],
    modelSettings: voice.ModelSettings,
  ): ReturnType<voice.Agent["realtimeAudioOutputNode"]> {
    return boosted(await voice.Agent.default.realtimeAudioOutputNode(this, audio, modelSettings), this.gain);
  }
}

/** English: LiveKit Inference (billed to the LiveKit project). Hindi/Telugu: Sarvam. */
function speechToText(sp: SessionConfig["speech"]) {
  return sp.kind === "livekit"
    ? new inference.STT({ model: sp.stt.model, language: sp.stt.language })
    : new sarvam.STT(sp.stt);
}
function textToSpeech(sp: SessionConfig["speech"]) {
  if (sp.kind === "sarvam") return new sarvam.TTS(sp.tts);
  const { model, voice, sampleRate, options } = sp.tts;
  return new inference.TTS({ model, voice: voice || undefined, sampleRate, modelOptions: options });
}

/** STT -> LLM -> TTS: Nani's replies wait for the safety gate (see NaniAgent). */
function pipelineSession(vad: silero.VAD, cfg: SessionConfig) {
  return new voice.AgentSession({
    vad,
    stt: speechToText(cfg.speech),
    // Plain HTTP per request, not the plugin's long-lived WebSocket: after a network blip that socket went
    // dead and a reply hung for 60 s (2026-12-08). A stuck request now gives up after 8 s and is retried.
    llm: new openai.responses.LLM({ model: cfg.llm.model, reasoning: { effort: llmEffort() }, useWebSocket: false }),
    connOptions: { llmConnOptions: { timeoutMs: 8_000, maxRetry: 2 } },
    tts: textToSpeech(cfg.speech),
    // Only LiveKit Inference voices can act out delivery; Sarvam (Hindi/Telugu) speaks the plain text.
    expressive: cfg.speech.kind === "livekit" ? cfg.speech.expressive : false,
    maxToolSteps: MAX_TOOL_STEPS,
    userAwayTimeout: AWAY_SECONDS,
    turnHandling: {
      turnDetection: cfg.turnDetector ? new inference.TurnDetector() : "vad",
      endpointing: cfg.endpointing,
      interruption: { enabled: true, resumeFalseInterruption: true },
      // The LLM must not see a line before the safety gate has run on it (a disclosure turn never reaches it).
      preemptiveGeneration: { enabled: false },
    },
  });
}

/** A story part (about 35 words) takes Nani 10+ seconds to tell; the next one can't be due sooner than this. */
const MIN_PART_GAP_MS = 4_000;

/** A hand-off still open after this long is taken as lost (its helper never answered). */
const HANDOFF_MAX_MS = 20_000;

/**
 * GPT-Live's hand-offs to its helper, from the model's server events: whether one is under way (the stall watch
 * waits for it), and a log line for each so a session's stalls can be read back afterwards.
 */
function watchHandoffs(source: { on(event: string, f: (ev: unknown) => void): unknown }) {
  const open = new Map<string, number>();
  source.on("openai_server_event_received", (raw) => {
    const ev = raw as { type?: string; delegation?: { id?: string }; delegation_id?: string; event?: { type?: string } };
    if (ev.type === "session.delegation.created" && ev.delegation?.id) {
      open.set(ev.delegation.id, Date.now());
      console.info(`[nani] hand-off ${ev.delegation.id} started`);
      return;
    }
    const inner = ev.type === "response.event" ? ev.event?.type : undefined;
    if (ev.delegation_id && (inner === "response.completed" || inner === "response.failed" || inner === "response.incomplete")) {
      const at = open.get(ev.delegation_id);
      if (at === undefined) return; // already closed (a hand-off's response can complete more than once)
      open.delete(ev.delegation_id);
      console.info(`[nani] hand-off ${ev.delegation_id} ${inner.slice(9)} after ${Date.now() - at} ms`);
    }
  });
  return {
    busy(): boolean {
      const now = Date.now();
      for (const [id, at] of open) if (now - at > HANDOFF_MAX_MS) open.delete(id);
      return open.size > 0;
    },
  };
}

/** GPT-Live: it decides its own turns; the VAD only lets the child cut Nani's audio (barge-in). */
function liveSession(vad: silero.VAD, lang: StoryState["lang"], offered: StoryCard[]) {
  const lv = liveConfig();
  return new voice.AgentSession({
    vad,
    llm: new openai.realtime.GPTLiveModel({
      model: lv.model,
      voice: lv.voice,
      responsesOptions: {
        model: lv.backend,
        instructions: liveBackendInstructions(lang, offered),
        reasoning: { effort: lv.effort },
      },
    }),
    userAwayTimeout: AWAY_SECONDS,
  });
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

    const ui = (m: UiMsg): Promise<void> =>
      (ctx.room.localParticipant?.sendText(JSON.stringify(m), { topic: UI_TOPIC }) ?? Promise.resolve())
        .then(() => undefined)
        .catch((e: unknown) => console.warn(`[nani] ui send failed (${e instanceof Error ? e.message : "error"})`));

    const live = liveEngine();
    const vad = ctx.proc.userData.vad as silero.VAD;
    // GPT-Live: tonight's stories are chosen first, so both Nani and her helper know them (in order).
    const offered = live ? state.offer() : [];
    const session = live ? liveSession(vad, state.lang, offered) : pipelineSession(vad, sessionConfig(settings));
    // GPT-Live: one story part per hand-off (see ToolOptions); the same steps run from our code (see direct.ts).
    const steps = makeStorySteps(state, (m) => void ui(m), live ? { minPartGapMs: MIN_PART_GAP_MS, throughQuestion: true } : {});
    const speakIn = SPEAK_IN[state.lang];
    let handoffs: ReturnType<typeof watchHandoffs> | undefined;

    const life = createLifecycle({
      session,
      ui,
      recap: () => buildRecap(state),
      flag: (words) => state.flag(words),
      lastFlag: () => state.flags.at(-1)!,
      childSaid: (t) => state.childSaid(t),
      pastHardStop: () => state.pastHardStop(),
      disclosureText: DISCLOSURE_TEXT[state.lang],
      storyGoesOn: live ? () => state.storyGoesOn : undefined,
      msSinceLastPart: live ? () => state.msSinceLastPart() : undefined,
      direct: live
        ? {
            pick: (id) => {
              if (state.current?.id === id && state.storyUnderWay) return null;
              const card = offered.find((c) => c.id === id);
              const step = steps.start(id, DIRECT_MAX_WORDS);
              return tellLine(step, { kind: "pick", title: card?.title ?? state.current?.title ?? id }, speakIn);
            },
            answer: (label) => tellLine(steps.next(DIRECT_MAX_WORDS), { kind: "answer", label }, speakIn),
            goOn: () => tellLine(steps.next(DIRECT_MAX_WORDS), { kind: "goOn" }, speakIn),
          }
        : undefined,
      handoffBusy: live ? () => handoffs?.busy() ?? false : undefined,
      // The session has drained: give the last audio a moment, close the room (the page's mic too), end the job.
      leave: async (reason) => {
        await new Promise((r) => setTimeout(r, LEAVE_GRACE_MS));
        await ctx.deleteRoom().catch((e: unknown) => console.warn(`[nani] room delete failed (${e instanceof Error ? e.message : "error"})`));
        ctx.shutdown(reason);
      },
      awayMs: AWAY_SECONDS * 1000,
      clockMs: CLOCK_MS,
      // GPT-Live has no TTS to say a fixed line: it is asked to say it (t is our own fixed text, never the child's).
      sayLine: live
        ? (t) =>
            session.generateReply({
              instructions: `Say exactly this, gently and slowly, then stop: "${t}"`,
              allowInterruptions: false,
              toolChoice: "none",
            })
        : (t) => session.say(t, { allowInterruptions: false, addToChatCtx: false }),
    });

    const tools = makeTools(state, (m) => void ui(m), life.end, {}, steps);
    // GPT-Live's voice can't call list_stories itself, so tonight's stories are picked up front (and shown as cards).
    const agent = live
      ? new LiveNaniAgent(
          liveVoiceInstructions({ lang: state.lang, age: settings.age, priorities: settings.priorities, childName: state.childName, offered }),
          tools,
        )
      : new NaniAgent(
          buildInstructions({ lang: state.lang, age: settings.age, priorities: settings.priorities, childName: state.childName }),
          tools,
          {
            onChildLine: (t) => {
              state.childSaid(t);
              life.heard(t);
            },
            disclose: life.disclose,
            isClosing: life.isClosing,
          },
        );

    if (live) {
      // Basic safety on GPT-Live: every final line the child says is checked (phrases, then the classifier).
      session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (ev) => {
        const text = ev.isFinal ? ev.transcript.trim() : "";
        if (!text) return;
        // Heard while Nani talks: maybe her own voice echoed back, so not taken as the answer to her question.
        state.childSaid(text, session.agentState !== "speaking");
        life.heard(text); // "stop" then "yes": the session ends for sure
        // Checked even while Nani says good night: disclose() overrides a good night and ignores repeats.
        // checkChild runs the phrase list first, then the classifier.
        void checkChild(text, riskClassifier).then((v) => (v === "disclosure" ? life.disclose(text) : undefined));
      });
    }

    // Taps from the page: a story card or an answer chip, spoken to Nani as the child's words.
    ctx.room.registerTextStreamHandler(TAP_TOPIC, (reader) => {
      reader
        .readAll()
        .then((text) => {
          const tap = parseMsg(text, "tap");
          if (tap) life.onTap(tap);
        })
        .catch((e: unknown) => console.warn(`[nani] tap failed (${e instanceof Error ? e.message : "error"})`));
    });

    // A quiet child: one gentle check-in, then (our own timer) good night.
    session.on(voice.AgentSessionEventTypes.UserStateChanged, (ev) => life.onUserState(ev.newState));
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (ev) => life.onAgentState(ev.newState));
    // Every close (our drain after an ending, a provider error, the child leaving) runs the same end path once.
    session.on(voice.AgentSessionEventTypes.Close, (ev) => {
      if (ev.error) console.warn(`[nani] session closed on error (${ev.error.type ?? "error"})`);
      void life.onClose(String(ev.reason));
    });

    await session.start({ agent, room: ctx.room });
    if (live) {
      try {
        handoffs = watchHandoffs((agent as LiveNaniAgent).duplexSession as unknown as Parameters<typeof watchHandoffs>[0]);
      } catch (e) {
        console.warn(`[nani] hand-off watch unavailable (${e instanceof Error ? e.message : "error"})`);
      }
    }
    life.startClock();
    ctx.addShutdownCallback(async () => life.dispose());
    if (offered.length) void ui({ type: "stories", cards: offered });
    session.generateReply({
      instructions: live
        ? "Greet the child now, as your Start instruction says."
        : state.childName
          ? `Greet ${state.childName} warmly by name as Nani, in one or two short lines (don't ask their name), then offer stories.`
          : "Greet the child warmly as Nani, in one or two short lines, and ask their name.",
    });
  },
});

// Run as a worker only when executed directly (tests import NaniAgent without starting one).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  cli.runApp(
    new ServerOptions({
      agent: fileURLToPath(import.meta.url),
      agentName: agentName(),
      // A cap on concurrent sessions (each one is paid speech, model and voice time).
      loadFunc: async (worker) => jobLoad(worker.activeJobs.length),
      loadThreshold: 1,
      // A session process loads the story library and the voice models; on a cold or small machine that
      // passed LiveKit's 10 s default (seen 2026-12-08), which failed the first try of the job.
      initializeProcessTimeout: 60_000,
    }),
  );
}
