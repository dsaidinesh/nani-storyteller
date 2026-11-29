"use client";

// One-answer listening for the parent screens, on the browser's SpeechRecognition.
import { useCallback, useEffect, useRef, useState } from "react";
import { abortBrowserListen, browserListenDetailed, canBrowserListen, isMicBlocked, stopBrowserListen } from "@/lib/client/speech";
import { speechTag } from "@/lib/parent/strings";
import type { StoryLang } from "@/lib/types";

/** Why listening gave no text. */
export type MicProblem = "silence" | "denied" | "unsupported" | "lang" | "error";

export type MicOutcome = { text: string } | { problem: MicProblem };

/** Seconds without any speech before we stop and show the chips. */
const SILENCE_MS = 6000;

export function useParentMic(uiLang: StoryLang) {
  const [listening, setListening] = useState(false);
  const [speechLang, setSpeechLang] = useState<StoryLang>(uiLang);
  const [denied, setDenied] = useState(false);
  const [supported, setSupported] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser capability is only known after mount
    setSupported(canBrowserListen());
    return () => {
      mounted.current = false;
      abortBrowserListen();
    };
  }, []);

  const listen = useCallback(async (): Promise<MicOutcome> => {
    if (!canBrowserListen()) {
      setSupported(false);
      return { problem: "unsupported" };
    }
    setListening(true);
    let heard = false;
    const timer = window.setTimeout(() => {
      if (!heard) stopBrowserListen();
    }, SILENCE_MS);
    const res = await browserListenDetailed(speechTag(speechLang), {
      onSpeechStart: () => {
        heard = true;
      },
    });
    window.clearTimeout(timer);
    if (!mounted.current) return { problem: "error" };
    setListening(false);
    if (res.text) return { text: res.text };
    if (isMicBlocked(res.error)) {
      setDenied(true);
      return { problem: "denied" };
    }
    if (res.error === "language-not-supported") return { problem: "lang" };
    if (res.error === "unsupported") {
      setSupported(false);
      return { problem: "unsupported" };
    }
    if (res.error && res.error !== "no-speech" && res.error !== "aborted") return { problem: "error" };
    return { problem: "silence" };
  }, [speechLang]);

  const stop = useCallback(() => stopBrowserListen(), []);

  return { listen, stop, listening, speechLang, setSpeechLang, denied, supported };
}
