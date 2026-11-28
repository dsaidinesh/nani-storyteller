"use client";

import { Button } from "@astryxdesign/core/Button";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { Ref } from "react";
import type { Voice } from "@/lib/client/naniState";

// Child-facing words stay short (the UI is English only); the aria label carries the action.
const COPY: Record<Voice, { caption: string; aria: string }> = {
  idle: { caption: "Talk", aria: "Start talking" },
  listening: { caption: "Listening… Done? Tap again", aria: "Stop talking" },
  thinking: { caption: "Thinking…", aria: "Nani is thinking" },
  speaking: { caption: "Nani is speaking…", aria: "Nani is speaking" },
};

// Hands-free: the mic opens by itself, so the button only pauses ("Pause") or resumes ("Go on").
const HANDS_FREE: Record<Voice, string> = {
  idle: "One moment…",
  listening: "Listening… go ahead",
  thinking: "Thinking…",
  speaking: "Nani is speaking…",
};

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-14 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-11 shrink-0">
      <rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-11 shrink-0" fill="currentColor">
      <rect x="6" y="5" width="4.2" height="14" rx="1.6" />
      <rect x="13.8" y="5" width="4.2" height="14" rx="1.6" />
    </svg>
  );
}

function SpeakingIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-14 shrink-0" fill="currentColor">
      {[4, 8.5, 13, 17.5].map((x, i) => (
        <rect key={x} className="nani-bar" style={{ animationDelay: `${i * 120}ms` }} x={x} y="5" width="2.6" height="14" rx="1.3" />
      ))}
    </svg>
  );
}

export function TalkButton({
  voice,
  canTalk,
  isStarting = false,
  handsFree = false,
  paused = false,
  ringRef,
  onPress,
}: {
  voice: Voice;
  canTalk: boolean;
  /** Mic permission prompt open: the button stays tappable so a tap can cancel. */
  isStarting?: boolean;
  /** The mic opens by itself; the button pauses and resumes it. */
  handsFree?: boolean;
  paused?: boolean;
  /** The ring scales with the child's voice level (--nani-level, 0..1). */
  ringRef?: Ref<HTMLSpanElement>;
  onPress: () => void;
}) {
  if (handsFree) {
    return <HandsFreeButton voice={voice} isStarting={isStarting} paused={paused} ringRef={ringRef} onPress={onPress} />;
  }
  const busy = voice === "thinking" || voice === "speaking";
  const enabled = voice === "listening" || (voice === "idle" && (canTalk || isStarting));
  const icon =
    voice === "listening" ? <StopIcon /> :
    // Button's isLoading spinner is fixed at 10px, lost in a 128px button, so the
    // thinking state carries its own xl Spinner and sets aria-busy itself.
    voice === "thinking" ? <Spinner size="xl" shade="inherit" aria-label="Nani is thinking" /> :
    voice === "speaking" ? <SpeakingIcon /> :
    <MicIcon />;

  return (
    <VStack gap={3} align="center">
      <div className="nani-talk relative grid place-items-center" data-voice={voice}>
        <span aria-hidden="true" className="nani-ring" />
        <Button
          label={COPY[voice].aria}
          isIconOnly
          icon={icon}
          variant="primary"
          elevation="high"
          isDisabled={!enabled}
          aria-busy={voice === "thinking"}
          aria-pressed={voice === "listening"}
          onClick={onPress}
          className={`relative size-32 rounded-full ${busy ? "aria-disabled:opacity-100" : ""}`}
        />
      </div>
      <Text type="large" color="secondary" justify="center" aria-live="polite">
        {isStarting ? "Mic is starting…" : voice === "idle" && !canTalk ? " " : COPY[voice].caption}
      </Text>
    </VStack>
  );
}

function HandsFreeButton({
  voice,
  isStarting,
  paused,
  ringRef,
  onPress,
}: {
  voice: Voice;
  isStarting: boolean;
  paused: boolean;
  ringRef?: Ref<HTMLSpanElement>;
  onPress: () => void;
}) {
  const icon = paused ? (
    <MicIcon />
  ) : voice === "thinking" ? (
    <Spinner size="xl" shade="inherit" aria-label="Nani is thinking" />
  ) : voice === "speaking" ? (
    <SpeakingIcon />
  ) : (
    <PauseIcon />
  );
  const caption = paused ? "Paused. Tap when you want to talk" : isStarting ? "Mic is starting…" : HANDS_FREE[voice];

  return (
    <VStack gap={2} align="center">
      <div className="nani-talk relative grid place-items-center" data-voice={paused ? "paused" : voice} data-hands-free="">
        <span aria-hidden="true" className="nani-ring" ref={ringRef} />
        <Button
          label={paused ? "Go on, listen again" : "Pause, stop listening"}
          isIconOnly
          icon={icon}
          variant={paused ? "secondary" : "primary"}
          elevation="high"
          aria-busy={voice === "thinking"}
          onClick={onPress}
          className="relative size-32 rounded-full"
        />
      </div>
      <Text type="large" weight="semibold" color="primary" justify="center">
        {paused ? "Go on" : "Pause"}
      </Text>
      <Text type="large" color="secondary" justify="center" aria-live="polite">
        {caption}
      </Text>
    </VStack>
  );
}
