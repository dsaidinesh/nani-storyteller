"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Card } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { lineAtChar, lineAtFraction, splitLyrics } from "@/lib/client/lyrics";
import { useNaniProgress } from "./useNaniProgress";

/** Where the line being said sits in the lyrics area, from the top. */
const ACTIVE_AT = 1 / 3;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Nani's line as lyrics: one sentence per line. While she speaks, the sentence
 * she is on is lit and scrolls to a third from the top; once she stops, every
 * line is readable and her question (the last line) is in view. The child's
 * line stays a small bubble underneath.
 */
export function Captions({
  naniLine,
  childLine,
  speaking = false,
}: {
  naniLine: string | null;
  childLine: string | null;
  speaking?: boolean;
}) {
  const lines = useMemo(() => splitLyrics(naniLine), [naniLine]);
  const progress = useNaniProgress(naniLine, speaking);
  const active = !speaking
    ? -1
    : !progress
      ? 0
      : "charIndex" in progress
        ? lineAtChar(lines, progress.charIndex)
        : lineAtFraction(lines, progress.fraction);

  const boxRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLElement | null)[]>([]);

  // Fade an edge only when there is more text past it.
  const updateEdges = useCallback(() => {
    const box = boxRef.current;
    if (!box) return;
    const above = box.scrollTop > 2;
    const below = box.scrollTop + box.clientHeight < box.scrollHeight - 2;
    box.toggleAttribute("data-more-above", above);
    box.toggleAttribute("data-more-below", below);
  }, []);

  // A new line starts from the top.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box) box.scrollTop = 0;
    updateEdges();
  }, [naniLine, updateEdges]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const behavior: ScrollBehavior = reducedMotion() ? "auto" : "smooth";
    if (active >= 0) {
      const el = lineRefs.current[active];
      if (el) box.scrollTo({ top: Math.max(0, el.offsetTop - box.clientHeight * ACTIVE_AT), behavior });
    } else {
      // Done speaking: bring her question into view.
      box.scrollTo({ top: box.scrollHeight, behavior });
    }
  }, [active, lines]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateEdges);
    ro.observe(box);
    return () => ro.disconnect();
  }, [updateEdges]);

  const last = lines.length - 1;
  return (
    <VStack gap={3} align="stretch" width="100%" className="min-h-0">
      {/* Screen readers get the whole line once, not every highlight change. */}
      <p className="sr-only" aria-live="polite">
        {naniLine ?? ""}
      </p>
      <div
        ref={boxRef}
        className="nani-lyrics"
        data-mode={speaking ? "speaking" : "resting"}
        onScroll={updateEdges}
        aria-hidden="true"
      >
        {lines.map((line, i) => (
          <Text
            key={`${i}:${line}`}
            ref={(el) => {
              lineRefs.current[i] = el;
            }}
            as="p"
            size="2xl"
            weight="bold"
            textWrap="pretty"
            display="block"
            className="nani-lyric"
            data-state={active < 0 ? (i === last ? "ask" : "said") : i < active ? "past" : i === active ? "now" : "next"}
          >
            {line}
          </Text>
        ))}
      </div>
      {childLine ? (
        <Card padding={3} variant="yellow" className="max-w-[85%] shrink-0 self-end">
          <Text as="p" size="lg" justify="end" textWrap="pretty" display="block">
            {childLine}
          </Text>
        </Card>
      ) : null}
    </VStack>
  );
}
