"use client";

// Wires the pure reducer to the browser: mic, speech, playback and the API.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { Choice, Lang, ServiceStatus } from "@/lib/types";
import { getRecap, getStatus, SessionLostError, sendTurn, startSession, type TurnInput } from "./api";
import { canAnswer, initialNaniState, isEndPhase, naniReducer, onSilence, type InputMode } from "./naniState";
import { primeAudio, speakNani, stopNani } from "./playback";
import * as recorder from "./recorder";
import {
  abortBrowserListen,
  browserListenDetailed,
  canBrowserListen,
  isMicBlocked,
  stopBrowserListen,
} from "./speech";
import * as vad from "./vad";
import { encodeWav, samplesToMs, VAD_SAMPLE_RATE } from "./wav";

const MAX_RECORD_MS = 20000;
const MIN_RECORD_MS = 400;
/** Hands-free: no speech this long after the mic opens counts as silence. */
const SILENCE_MS = 12000;
/** Hands-free: wait after Nani's audio ends so her tail isn't captured. */
const GUARD_MS = 250;
/** Sarvam's REST STT takes up to 30 s; keep the start of a very long turn. */
const MAX_CLIP_SAMPLES = 29 * VAD_SAMPLE_RATE;
/** Browser recognition errors in a row before hands-free gives up on it. */
const MAX_LISTEN_ERRORS = 3;
/** The child may talk over Nani (off by default: her own voice can trigger it). */
const BARGE_IN = process.env.NEXT_PUBLIC_NANI_BARGE_IN === "1";
const DEV = process.env.NODE_ENV !== "production";

/** Browser voice and recognition follow Nani's language: en-IN for English, hi-IN for Hindi and Hinglish. */
export const speechLang = (lang: Lang | undefined) => (lang === "en" || !lang ? "en-IN" : "hi-IN");

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Mode = { input: InputMode; handsFree: boolean };

export function useNani() {
  const [state, dispatch] = useReducer(naniReducer, initialNaniState);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  // The newest sealed session from the server; replaced on every reply, sent with every turn and recap.
  const sessionToken = useRef<string | null>(null);
  // Synchronous guard: React state lags a frame, a double tap must not double-submit.
  const busy = useRef(false);
  const recordTimer = useRef<number | undefined>(undefined);
  // True while the mic permission prompt is open; a tap then cancels the start.
  const micStarting = useRef(false);
  // Identifies the current mic start; a cancel or restart bumps it so an older
  // start that settles late can't touch state that now belongs to a newer one.
  const startSeq = useRef(0);
  // Bumped by start(): turns from an older story must not touch busy or state.
  const flow = useRef(0);

  const statusPromise = useRef<Promise<ServiceStatus | null> | null>(null);
  // false once /api/status says server STT has no key: never upload audio then.
  const sttLive = useRef(true);
  // Synchronous mirror of the input mode; the hands-free loop can't wait a render.
  const mode = useRef<Mode>({ input: "record", handsFree: false });
  // Resolves once start() has picked this story's mode.
  const modeReady = useRef<Promise<void>>(Promise.resolve());
  const paused = useRef(false);
  // Bumped whenever hands-free listening closes, so a timer, a VAD callback or a
  // recognition result from an older opening is ignored.
  const listenSeq = useRef(0);
  const silenceTimer = useRef<number | undefined>(undefined);
  const vadOpening = useRef<Promise<void> | null>(null);
  const ringEl = useRef<HTMLElement | null>(null);

  const setLevel = useCallback((level: number) => {
    ringEl.current?.style.setProperty("--nani-level", level.toFixed(2));
  }, []);

  const setMode = useCallback((input: InputMode, handsFree = false) => {
    const hf = input === "vad" ? true : input === "browser" ? handsFree : false;
    mode.current = { input, handsFree: hf };
    dispatch({ type: "inputMode", mode: input, handsFree: hf });
  }, []);

  /** Stops hands-free listening (VAD paused, recognition dropped); the mic stays open. */
  const closeListening = useCallback(() => {
    listenSeq.current++;
    window.clearTimeout(silenceTimer.current);
    void vad.pause();
    if (mode.current.handsFree) abortBrowserListen();
    setLevel(0);
  }, [setLevel]);

  /** Closes listening and destroys the VAD, which turns the mic off. */
  const teardown = useCallback(() => {
    closeListening();
    abortBrowserListen();
    vadOpening.current = null;
    vad.destroy();
  }, [closeListening]);

  useEffect(() => {
    const p = getStatus();
    statusPromise.current = p;
    p.then((s) => {
      setStatus(s);
      if (s?.stt === "key not set") sttLive.current = false;
    });
    vad.preload();
    const seq = startSeq;
    const fl = flow;
    return () => {
      seq.current++;
      fl.current++;
      window.clearTimeout(recordTimer.current);
      recorder.cancel();
      stopBrowserListen();
      teardown();
      stopNani();
    };
  }, [teardown]);

  // The recap and lost screens never listen: drop the mic so its indicator goes off.
  useEffect(() => {
    if (state.screen === "recap" || state.screen === "lost") teardown();
  }, [state.screen, teardown]);

  const finish = useCallback(async (token: string) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        dispatch({ type: "recap", recap: await getRecap(token) });
        return;
      } catch (err) {
        if (err instanceof SessionLostError) break;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    dispatch({ type: "lost" });
  }, []);

  // Functions below call each other in a loop (listen -> submit -> play -> listen),
  // so they go through refs instead of useCallback dependency chains.
  const submitRef = useRef<
    (input: TurnInput, childLine?: string, via?: "voice" | "tap", silence?: boolean) => Promise<void>
  >(async () => {});
  const openListeningRef = useRef<(myFlow: number) => Promise<void>>(async () => {});

  /** Hands-free: 12 s with no speech -> one silence turn (or the name card). */
  const armSilence = useCallback((seq: number) => {
    window.clearTimeout(silenceTimer.current);
    silenceTimer.current = window.setTimeout(() => {
      if (seq !== listenSeq.current || busy.current) return;
      const what = onSilence(stateRef.current);
      if (what === "nameHint") dispatch({ type: "nameStuck" });
      if (what !== "send") return;
      listenSeq.current++;
      void vad.pause();
      abortBrowserListen();
      busy.current = true;
      void submitRef.current({ kind: "text", text: "" }, undefined, "voice", true);
    }, SILENCE_MS);
  }, []);

  /** Where to go when the VAD can't work: the one-tap recorder if server STT works, else browser speech or taps. */
  const nonVadMode = useCallback(
    (): InputMode =>
      sttLive.current && recorder.supported() ? "record" : canBrowserListen() ? "browser" : "tap",
    [],
  );

  const openVad = useCallback(
    (myFlow: number) => {
      const live = () => myFlow === flow.current;
      const p = vad.open({
        onSpeechStart: () => {
          if (!live()) return;
          window.clearTimeout(silenceTimer.current);
          if (BARGE_IN && stateRef.current.voice === "speaking") {
            stopNani();
            dispatch({ type: "bargeIn" });
          }
        },
        onSpeechEnd: (audio) => {
          if (!live() || busy.current) return;
          const lastSpeech = vad.lastSpeechAt();
          closeListening();
          busy.current = true;
          const clip = audio.length > MAX_CLIP_SAMPLES ? audio.subarray(0, MAX_CLIP_SAMPLES) : audio;
          const blob = new Blob([encodeWav(clip)], { type: "audio/wav" });
          if (DEV && lastSpeech) {
            console.info(`[nani] end of speech -> request: ${Math.round(performance.now() - lastSpeech)} ms`);
          }
          void submitRef.current({ kind: "audio", blob, mimeType: "audio/wav", durationMs: samplesToMs(clip.length) });
        },
        onMisfire: () => {
          if (live()) armSilence(listenSeq.current);
        },
        onLevel: setLevel,
      });
      vadOpening.current = p;
      p.catch((err) => {
        // A restart or teardown that replaced this open owns the state now.
        if (!live() || vadOpening.current !== p) return;
        vadOpening.current = null;
        vad.destroy();
        closeListening();
        // Clears the "Mic is starting…" wait if the child's turn was already waiting on it.
        dispatch({ type: "micCancelled" });
        // Mic denied or missing: pictures (the talk button still retries the mic).
        // The VAD itself failed to load: the one-tap recorder.
        if (err instanceof vad.VadMicError) setMode("tap");
        else setMode(nonVadMode());
      });
    },
    [armSilence, closeListening, nonVadMode, setLevel, setMode],
  );

  /** Picks how this story listens. Hands-free whenever the browser can. */
  const pickMode = useCallback(
    async (myFlow: number) => {
      const s = await statusPromise.current;
      if (myFlow !== flow.current) return;
      // Unknown status (fetch failed): try the server; a failed turn falls back per turn.
      const serverStt = s?.stt !== "key not set";
      sttLive.current = serverStt;
      if (serverStt && vad.supported()) {
        setMode("vad");
        openVad(myFlow);
        return;
      }
      vad.destroy(); // drop the AudioContext prime() made
      if (canBrowserListen()) setMode("browser", true);
      else setMode(serverStt && recorder.supported() ? "record" : "tap");
    },
    [openVad, setMode],
  );

  /** Server STT is missing or failed for this turn: move to browser speech, or taps. */
  const sttFailed = useCallback(() => {
    const next = canBrowserListen() ? "browser" : "tap";
    const handsFree = next === "browser" && mode.current.handsFree;
    teardown();
    // Tap mode's talk button must not record and upload to the failing STT again.
    sttLive.current = false;
    mode.current = { input: next, handsFree };
    dispatch({ type: "sttUnavailable", mode: next });
  }, [teardown]);

  /** Hands-free browser recognition: listen, restart on silence, until an answer. */
  const browserLoop = useCallback(
    async (seq: number, myFlow: number) => {
      const current = () => seq === listenSeq.current && myFlow === flow.current && !paused.current;
      let errors = 0;
      while (current()) {
        let heard = false;
        const r = await browserListenDetailed(speechLang(stateRef.current.turn?.lang), {
          onSpeechStart: () => {
            heard = true;
            if (seq === listenSeq.current) window.clearTimeout(silenceTimer.current);
          },
        });
        if (!current()) return;
        if (r.text) {
          if (busy.current) return;
          closeListening();
          busy.current = true;
          await submitRef.current({ kind: "text", text: r.text, durationMs: r.durationMs }, r.text);
          return;
        }
        if (isMicBlocked(r.error)) {
          closeListening();
          dispatch({ type: "failed" });
          setMode("tap");
          return;
        }
        if (r.error && r.error !== "no-speech" && r.error !== "aborted") {
          if (++errors >= MAX_LISTEN_ERRORS) {
            // e.g. "network" again and again: back to tap-to-talk, with the retry notice.
            closeListening();
            dispatch({ type: "failed" });
            setMode("browser", false);
            return;
          }
        } else {
          errors = 0;
        }
        // Heard something that didn't make words: the silence clock starts over.
        if (heard) armSilence(seq);
        await sleep(200);
      }
    },
    [armSilence, closeListening, setMode],
  );

  /** Hands-free: opens the mic for the child's turn, after Nani has finished. */
  const openListening = useCallback(
    async (myFlow: number) => {
      await modeReady.current;
      const m = mode.current;
      if (!m.handsFree || paused.current || myFlow !== flow.current) return;
      const seq = ++listenSeq.current;
      window.clearTimeout(silenceTimer.current);
      const stale = () => seq !== listenSeq.current || myFlow !== flow.current || paused.current;
      // The silence clock starts now, even while a mic prompt is still open, so
      // the name step's "Friend" hint shows if the prompt is never answered.
      armSilence(seq);
      if (m.input === "vad") {
        if (!vad.isOpen()) {
          const p = vadOpening.current;
          if (!p) return;
          // Permission prompt still open, or the model still loading.
          dispatch({ type: "micStarting" });
          try {
            await p;
          } catch {
            return; // openVad's catch picked the fallback
          }
          if (stale()) return;
        }
        dispatch({ type: "listen" });
        await sleep(GUARD_MS);
        if (stale()) return;
        try {
          await vad.resume();
        } catch {
          if (myFlow !== flow.current) return;
          // The audio graph broke (device gone, context closed): leave hands-free VAD.
          vadOpening.current = null;
          vad.destroy();
          closeListening();
          dispatch({ type: "failed" });
          setMode(nonVadMode(), true);
          if (mode.current.handsFree) void openListeningRef.current(myFlow);
          return;
        }
        if (stale() && seq === listenSeq.current) void vad.pause();
        return;
      }
      if (m.input === "browser") {
        dispatch({ type: "listen" });
        await sleep(GUARD_MS);
        if (!stale()) void browserLoop(seq, myFlow);
      }
    },
    [armSilence, browserLoop, closeListening, nonVadMode, setMode],
  );

  const play = useCallback(
    async (turn: Awaited<ReturnType<typeof startSession>>, myFlow: number) => {
      // A reply that lands after a restart belongs to the old story: drop it.
      if (myFlow !== flow.current) return;
      sessionToken.current = turn.sessionToken;
      dispatch({ type: "turn", turn });
      const ended = isEndPhase(turn.phase);
      // Done or disclosure-ended: stop listening right away, mic off.
      if (ended) teardown();
      else if (BARGE_IN && mode.current.input === "vad" && vad.isOpen() && !paused.current) {
        // Listen while Nani speaks; onSpeechStart cuts her off.
        const seq = ++listenSeq.current;
        void vad.resume().then(() => {
          if (seq !== listenSeq.current) void vad.pause();
        });
      }
      // Stopped by a restart or unmount (or a barge-in): that owner has the state now.
      if (!(await speakNani(turn.naniLine, turn.ttsUrl, speechLang(turn.lang)))) return;
      if (myFlow !== flow.current) return;
      if (ended) {
        await finish(turn.sessionToken);
        return;
      }
      dispatch({ type: "spoken" });
      void openListeningRef.current(myFlow);
    },
    [finish, teardown],
  );

  const submit = useCallback(
    async (input: TurnInput, childLine?: string, via: "voice" | "tap" = "voice", silence = false) => {
      const token = sessionToken.current;
      if (!token) {
        busy.current = false;
        dispatch({ type: "lost" });
        return;
      }
      const myFlow = flow.current;
      dispatch(silence ? { type: "silence" } : { type: "submit", childLine });
      try {
        const turn = await sendTurn(token, input);
        if (myFlow === flow.current && input.kind === "audio" && turn.sources.stt === "unavailable") sttFailed();
        await play(turn, myFlow);
      } catch (err) {
        if (myFlow !== flow.current) return;
        if (err instanceof SessionLostError) dispatch({ type: "lost" });
        else {
          dispatch({ type: "failed", via });
          // Hands-free: nobody will tap to retry, so listen again.
          if (mode.current.handsFree) {
            busy.current = false;
            void openListeningRef.current(myFlow);
          }
        }
      } finally {
        // A restart mid-turn owns busy now; the old turn must not clear it.
        if (myFlow === flow.current) busy.current = false;
      }
    },
    [play, sttFailed],
  );

  useEffect(() => {
    submitRef.current = submit;
    openListeningRef.current = openListening;
  }, [submit, openListening]);

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const myFlow = ++flow.current;
    // Stop the old line first, so it can't abort the priming play() below.
    stopNani();
    // Must run synchronously inside the tap, before any await (iOS autoplay).
    primeAudio();
    // One VAD per story: drop the old one, then unlock a new AudioContext in this tap.
    teardown();
    vad.prime();
    paused.current = false;
    recorder.cancel();
    micStarting.current = false;
    startSeq.current++;
    sessionToken.current = null;
    dispatch({ type: "start" });
    // The mic prompt (hands-free) shows while Nani says hello.
    modeReady.current = pickMode(myFlow);
    try {
      await play(await startSession(), myFlow);
    } catch {
      if (myFlow === flow.current) dispatch({ type: "lost" });
    } finally {
      if (myFlow === flow.current) busy.current = false;
    }
  }, [pickMode, play, teardown]);

  const listenInBrowser = useCallback(async () => {
    setMode("browser", false);
    dispatch({ type: "listen" });
    const { text, error, durationMs } = await browserListenDetailed(speechLang(stateRef.current.turn?.lang));
    if (text) {
      busy.current = true;
      await submit({ kind: "text", text, durationMs }, text);
    } else if (isMicBlocked(error)) {
      // e.g. Chrome with the mic denied: recognition exists but can never work.
      dispatch({ type: "failed" });
      setMode("tap");
    } else {
      dispatch({ type: "failed" });
    }
  }, [setMode, submit]);

  const stopRecording = useCallback(async () => {
    window.clearTimeout(recordTimer.current);
    // A second stop tap, or the timer racing a tap: the first stop owns it.
    if (!recorder.isRecording()) return;
    busy.current = true;
    const clip = await recorder.stop();
    if (clip.durationMs < MIN_RECORD_MS || clip.blob.size === 0) {
      busy.current = false;
      dispatch({ type: "failed" });
      return;
    }
    await submit({ kind: "audio", ...clip });
  }, [submit]);

  /** Hands-free: the big button pauses ("Pause") and resumes ("Go on") listening. */
  const togglePause = useCallback(() => {
    if (!paused.current) {
      paused.current = true;
      closeListening();
      dispatch({ type: "pause" });
      return;
    }
    paused.current = false;
    dispatch({ type: "resume" });
    const s = stateRef.current;
    // Mid-line or mid-reply, play() opens the mic when Nani is done.
    if (s.voice === "idle" && !busy.current && canAnswer(s)) void openListening(flow.current);
  }, [closeListening, openListening]);

  /** One tap starts listening; the next tap stops and sends. Hands-free: pause/resume. */
  const talk = useCallback(async () => {
    const s = stateRef.current;
    if (mode.current.handsFree) {
      if (s.screen === "talk") togglePause();
      return;
    }
    if (micStarting.current) {
      // Tapped again while the permission prompt is open: cancel the start.
      // recorder.cancel() makes the pending getUserMedia drop its tracks.
      micStarting.current = false;
      startSeq.current++;
      recorder.cancel();
      dispatch({ type: "micCancelled" });
      return;
    }
    if (s.voice === "listening") {
      if (s.inputMode === "browser") stopBrowserListen();
      else await stopRecording();
      return;
    }
    if (busy.current || !canAnswer(s)) return;

    // "tap" mode retries the mic too: the parent may have allowed it since.
    // Without server STT, recording is pointless: browser speech or taps only.
    if (s.inputMode !== "browser" && sttLive.current && recorder.supported()) {
      const mine = ++startSeq.current;
      micStarting.current = true;
      dispatch({ type: "micStarting" });
      try {
        await recorder.start();
      } catch {
        // Cancelled (tap or restart): whoever cancelled already reset the state.
        if (mine !== startSeq.current) return;
        micStarting.current = false;
        recorder.cancel();
        // Mic denied or unavailable: fall through to browser listening or taps.
        if (canBrowserListen()) await listenInBrowser();
        else setMode("tap");
        return;
      }
      if (mine !== startSeq.current) {
        // Cancelled just as the prompt resolved; normally start() already
        // rejected, but never leave a mic open for a superseded start.
        if (!micStarting.current) recorder.cancel();
        return;
      }
      micStarting.current = false;
      if (s.inputMode !== "record") setMode("record");
      dispatch({ type: "listen" });
      window.clearTimeout(recordTimer.current);
      recordTimer.current = window.setTimeout(() => void stopRecording(), MAX_RECORD_MS);
      return;
    }
    if (canBrowserListen()) await listenInBrowser();
    else setMode("tap");
  }, [listenInBrowser, setMode, stopRecording, togglePause]);

  const choose = useCallback(
    (choice: Pick<Choice, "id" | "icon" | "label">) => {
      if (busy.current || micStarting.current || !canAnswer(stateRef.current)) return;
      busy.current = true;
      // A picture tap answers this turn: the open mic stops hearing.
      if (mode.current.handsFree) closeListening();
      void submit({ kind: "choice", choiceId: choice.id }, `${choice.icon} ${choice.label}`, "tap");
    },
    [closeListening, submit],
  );

  /** A tapped answer that the server reads as text (e.g. the name card). */
  const sayByTap = useCallback(
    (text: string, childLine: string) => {
      if (!text || busy.current || micStarting.current || !canAnswer(stateRef.current)) return;
      busy.current = true;
      if (mode.current.handsFree) closeListening();
      void submit({ kind: "text", text }, childLine, "tap");
    },
    [closeListening, submit],
  );

  /** Ref for the talk button's ring: it follows the child's voice level. */
  const ringRef = useCallback((el: HTMLElement | null) => {
    ringEl.current = el;
  }, []);

  return { state, status, start, talk, choose, sayByTap, ringRef, canAnswer: canAnswer(state) };
}
