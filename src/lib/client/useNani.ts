"use client";

// Wires the pure reducer to the browser: mic, speech, playback and the API.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { Choice, ServiceStatus } from "@/lib/types";
import { getRecap, getStatus, SessionLostError, sendTurn, startSession, type TurnInput } from "./api";
import { canAnswer, initialNaniState, isEndPhase, naniReducer, type InputMode } from "./naniState";
import { speakNani, stopNani } from "./playback";
import * as recorder from "./recorder";
import { browserListen, canBrowserListen, stopBrowserListen } from "./speech";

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

  useEffect(() => {
    getStatus().then(setStatus);
    const mode: InputMode = recorder.supported() ? "record" : canBrowserListen() ? "browser" : "tap";
    dispatch({ type: "inputMode", mode });
    return () => {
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
    async (turn: Awaited<ReturnType<typeof startSession>>) => {
      sessionId.current = turn.sessionId;
      dispatch({ type: "turn", turn });
      await speakNani(turn.naniLine, turn.ttsUrl);
      if (isEndPhase(turn.phase)) await finish(turn.sessionId);
      else dispatch({ type: "spoken" });
    },
    [finish],
  );

  const submit = useCallback(
    async (input: TurnInput, childLine?: string) => {
      const id = sessionId.current;
      if (!id) {
        busy.current = false;
        dispatch({ type: "lost" });
        return;
      }
      dispatch({ type: "submit", childLine });
      try {
        await play(await sendTurn(id, input));
      } catch (err) {
        dispatch({ type: err instanceof SessionLostError ? "lost" : "failed" });
      } finally {
        busy.current = false;
      }
    },
    [play],
  );

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    stopNani();
    recorder.cancel();
    sessionId.current = null;
    dispatch({ type: "start" });
    try {
      await play(await startSession());
    } catch {
      dispatch({ type: "lost" });
    } finally {
      busy.current = false;
    }
  }, [play]);

  const listenInBrowser = useCallback(async () => {
    dispatch({ type: "inputMode", mode: "browser" });
    dispatch({ type: "listen" });
    const text = await browserListen("hi-IN");
    busy.current = true;
    if (text) await submit({ kind: "text", text }, text);
    else {
      busy.current = false;
      dispatch({ type: "failed" });
    }
  }, [submit]);

  const stopRecording = useCallback(async () => {
    window.clearTimeout(recordTimer.current);
    if (!recorder.isRecording()) {
      recorder.cancel();
      if (stateRef.current.voice === "listening") dispatch({ type: "failed" });
      return;
    }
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
    if (s.voice === "listening") {
      if (s.inputMode === "browser") stopBrowserListen();
      else await stopRecording();
      return;
    }
    if (busy.current || !canAnswer(s)) return;

    // "tap" mode retries the mic too: the parent may have allowed it since.
    if (s.inputMode !== "browser" && recorder.supported()) {
      try {
        await recorder.start();
        if (s.inputMode !== "record") dispatch({ type: "inputMode", mode: "record" });
        dispatch({ type: "listen" });
        recordTimer.current = window.setTimeout(() => void stopRecording(), MAX_RECORD_MS);
        return;
      } catch {
        // Mic denied or unavailable: fall through to browser listening or taps.
        recorder.cancel();
      }
    }
    if (canBrowserListen()) await listenInBrowser();
    else dispatch({ type: "inputMode", mode: "tap" });
  }, [listenInBrowser, stopRecording]);

  const choose = useCallback(
    (choice: Pick<Choice, "id" | "icon" | "label">) => {
      if (busy.current || !canAnswer(stateRef.current)) return;
      busy.current = true;
      void submit({ kind: "choice", choiceId: choice.id }, `${choice.icon} ${choice.label}`);
    },
    [submit],
  );

  return { state, status, start, talk, choose, canAnswer: canAnswer(state) };
}
