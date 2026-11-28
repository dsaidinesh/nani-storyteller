"use client";

// Wires the pure reducer to the browser: mic, speech, playback and the API.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { Choice, ServiceStatus } from "@/lib/types";
import { getRecap, getStatus, SessionLostError, sendTurn, startSession, type TurnInput } from "./api";
import { canAnswer, initialNaniState, isEndPhase, naniReducer, type InputMode } from "./naniState";
import { primeAudio, speakNani, stopNani } from "./playback";
import * as recorder from "./recorder";
import { browserListenDetailed, canBrowserListen, isMicBlocked, stopBrowserListen } from "./speech";

const MAX_RECORD_MS = 20000;
const MIN_RECORD_MS = 400;

export function useNani() {
  const [state, dispatch] = useReducer(naniReducer, initialNaniState);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const sessionId = useRef<string | null>(null);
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

  useEffect(() => {
    getStatus().then(setStatus);
    const mode: InputMode = recorder.supported() ? "record" : canBrowserListen() ? "browser" : "tap";
    dispatch({ type: "inputMode", mode });
    const seq = startSeq;
    const fl = flow;
    return () => {
      seq.current++;
      fl.current++;
      window.clearTimeout(recordTimer.current);
      recorder.cancel();
      stopBrowserListen();
      stopNani();
    };
  }, []);

  const finish = useCallback(async (id: string) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        dispatch({ type: "recap", recap: await getRecap(id) });
        return;
      } catch (err) {
        if (err instanceof SessionLostError) break;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    dispatch({ type: "lost" });
  }, []);

  const play = useCallback(
    async (turn: Awaited<ReturnType<typeof startSession>>, myFlow: number) => {
      // A reply that lands after a restart belongs to the old story: drop it.
      if (myFlow !== flow.current) return;
      sessionId.current = turn.sessionId;
      dispatch({ type: "turn", turn });
      // Stopped by a restart or unmount: that newer flow owns the state now.
      if (!(await speakNani(turn.naniLine, turn.ttsUrl))) return;
      if (myFlow !== flow.current) return;
      if (isEndPhase(turn.phase)) await finish(turn.sessionId);
      else dispatch({ type: "spoken" });
    },
    [finish],
  );

  const submit = useCallback(
    async (input: TurnInput, childLine?: string, via: "voice" | "tap" = "voice") => {
      const id = sessionId.current;
      if (!id) {
        busy.current = false;
        dispatch({ type: "lost" });
        return;
      }
      const myFlow = flow.current;
      dispatch({ type: "submit", childLine });
      try {
        await play(await sendTurn(id, input), myFlow);
      } catch (err) {
        if (myFlow !== flow.current) return;
        if (err instanceof SessionLostError) dispatch({ type: "lost" });
        else dispatch({ type: "failed", via });
      } finally {
        // A restart mid-turn owns busy now; the old turn must not clear it.
        if (myFlow === flow.current) busy.current = false;
      }
    },
    [play],
  );

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const myFlow = ++flow.current;
    // Stop the old line first, so it can't abort the priming play() below.
    stopNani();
    // Must run synchronously inside the tap, before any await (iOS autoplay).
    primeAudio();
    recorder.cancel();
    micStarting.current = false;
    startSeq.current++;
    sessionId.current = null;
    dispatch({ type: "start" });
    try {
      await play(await startSession(), myFlow);
    } catch {
      if (myFlow === flow.current) dispatch({ type: "lost" });
    } finally {
      if (myFlow === flow.current) busy.current = false;
    }
  }, [play]);

  const listenInBrowser = useCallback(async () => {
    dispatch({ type: "inputMode", mode: "browser" });
    dispatch({ type: "listen" });
    const { text, error } = await browserListenDetailed("hi-IN");
    if (text) {
      busy.current = true;
      await submit({ kind: "text", text }, text);
    } else if (isMicBlocked(error)) {
      // e.g. Chrome with the mic denied: recognition exists but can never work.
      dispatch({ type: "failed" });
      dispatch({ type: "inputMode", mode: "tap" });
    } else {
      dispatch({ type: "failed" });
    }
  }, [submit]);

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

  /** One tap starts listening; the next tap stops and sends. */
  const talk = useCallback(async () => {
    const s = stateRef.current;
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
    if (s.inputMode !== "browser" && recorder.supported()) {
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
        else dispatch({ type: "inputMode", mode: "tap" });
        return;
      }
      if (mine !== startSeq.current) {
        // Cancelled just as the prompt resolved; normally start() already
        // rejected, but never leave a mic open for a superseded start.
        if (!micStarting.current) recorder.cancel();
        return;
      }
      micStarting.current = false;
      if (s.inputMode !== "record") dispatch({ type: "inputMode", mode: "record" });
      dispatch({ type: "listen" });
      window.clearTimeout(recordTimer.current);
      recordTimer.current = window.setTimeout(() => void stopRecording(), MAX_RECORD_MS);
      return;
    }
    if (canBrowserListen()) await listenInBrowser();
    else dispatch({ type: "inputMode", mode: "tap" });
  }, [listenInBrowser, stopRecording]);

  const choose = useCallback(
    (choice: Pick<Choice, "id" | "icon" | "label">) => {
      if (busy.current || micStarting.current || !canAnswer(stateRef.current)) return;
      busy.current = true;
      void submit({ kind: "choice", choiceId: choice.id }, `${choice.icon} ${choice.label}`, "tap");
    },
    [submit],
  );

  /** A tapped answer that the server reads as text (e.g. the name card). */
  const sayByTap = useCallback(
    (text: string, childLine: string) => {
      if (!text || busy.current || micStarting.current || !canAnswer(stateRef.current)) return;
      busy.current = true;
      void submit({ kind: "text", text }, childLine, "tap");
    },
    [submit],
  );

  return { state, status, start, talk, choose, sayByTap, canAnswer: canAnswer(state) };
}
