"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { onNaniProgress, type NaniProgress } from "@/lib/client/playback";

/** At most this often does a progress update re-render the caller (~7 Hz). */
const THROTTLE_MS = 140;

/**
 * Nani's speech progress for the line `key`, throttled so only the component
 * using it re-renders, a few times a second. Null until the first update for
 * this line (a new line never shows the last one's progress).
 */
export function useNaniProgress(key: string | null, enabled = true): NaniProgress | null {
  const [state, setState] = useState<{ key: string | null; p: NaniProgress } | null>(null);
  const keyRef = useRef(key);
  useLayoutEffect(() => {
    keyRef.current = key;
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    let latest: NaniProgress | null = null;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      last = performance.now();
      if (latest) setState({ key: keyRef.current, p: latest });
    };
    const off = onNaniProgress((p) => {
      latest = p;
      const wait = THROTTLE_MS - (performance.now() - last);
      // Start and end of a line land at once; ticks in between are coalesced.
      const edge = "fraction" in p && (p.fraction === 0 || p.fraction === 1);
      if (edge || wait <= 0) {
        clearTimeout(timer);
        flush();
      } else if (timer === undefined) {
        timer = setTimeout(flush, wait);
      }
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [enabled]);

  return state && state.key === key ? state.p : null;
}
