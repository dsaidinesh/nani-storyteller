"use client";

import { Button } from "@astryxdesign/core/Button";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { Voice } from "@/lib/client/naniState";

// Child-facing words stay short and Devanagari; the aria label carries the action.
const COPY: Record<Voice, { caption: string; aria: string }> = {
  idle: { caption: "बोलो", aria: "Bolna shuru karo" },
  listening: { caption: "सुन रही हूँ… बोल लिया? फिर दबाओ", aria: "Bolna band karo" },
  thinking: { caption: "सोच रही हूँ…", aria: "Nani soch rahi hain" },
  speaking: { caption: "नानी बोल रही हैं…", aria: "Nani bol rahi hain" },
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
  onPress,
}: {
  voice: Voice;
  canTalk: boolean;
  /** Mic permission prompt open: the button stays tappable so a tap can cancel. */
  isStarting?: boolean;
  onPress: () => void;
}) {
  const busy = voice === "thinking" || voice === "speaking";
  const enabled = voice === "listening" || (voice === "idle" && (canTalk || isStarting));
  const icon =
    voice === "listening" ? <StopIcon /> :
    // Button's isLoading spinner is fixed at 10px, lost in a 128px button, so the
    // thinking state carries its own xl Spinner and sets aria-busy itself.
    voice === "thinking" ? <Spinner size="xl" shade="inherit" aria-label="Nani soch rahi hain" /> :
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
        {isStarting ? "माइक खुल रहा है…" : voice === "idle" && !canTalk ? " " : COPY[voice].caption}
      </Text>
    </VStack>
  );
}
