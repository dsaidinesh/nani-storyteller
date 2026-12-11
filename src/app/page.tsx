"use client";

import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Theme } from "@astryxdesign/core/theme";
import { butterTheme } from "@astryxdesign/theme-butter/built";
import { Captions } from "@/components/Captions";
import { ChoiceRow } from "@/components/ChoiceRow";
import { HoldToExit } from "@/components/HoldToExit";
import { RecapCard } from "@/components/RecapCard";
import { StoryCards } from "@/components/StoryCards";
import { NaniAvatar, type NaniMood } from "@/components/NaniAvatar";
import { ParentFlow } from "@/components/parent/ParentFlow";
import { useNaniLive } from "@/lib/client/useNaniLive";
import {
  clearParentState,
  completeSettings,
  loadParentState,
  saveParentState,
  type ParentState,
} from "@/lib/parent/storage";
import { t } from "@/lib/parent/strings";
import type { ParentSettings } from "@/lib/types";

/** Shown when Nani can't be reached (no LiveKit, network, or the line dropped). */
const RESTING = "Nani is resting, try again";

/** What the child sees under Nani: the mic is always open, so no button to press. */
const HINT = {
  listening: "Nani is listening. Just talk!",
  speaking: "You can talk any time",
  thinking: "Nani is thinking…",
} as const;

const FRESH: ParentState = { v: 1, uiLang: "en", settings: {}, setupComplete: false, lastScreen: 0 };

function Nani({ size, mood = "idle" }: { size: number; mood?: NaniMood }) {
  return <NaniAvatar size={size} mood={mood} />;
}

function Wordmark({ large = false }: { large?: boolean }) {
  return (
    <Text type={large ? "display-1" : "display-3"} as={large ? "h1" : "span"} color="primary">
      Nani
    </Text>
  );
}

/**
 * One page, two worlds: the parent's light setup / home screens, and after "Start"
 * the child's dark night screen. Which one shows is client state (device storage
 * decides the first screen), so it is chosen after mount.
 */
export default function Page() {
  const [parent, setParent] = useState<ParentState | null>(null);
  const [mode, setMode] = useState<"parent" | "child">("parent");

  useEffect(() => {
    // localStorage only exists in the browser: read it once after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- device storage is only readable after mount
    setParent(loadParentState() ?? FRESH);
    // DEV: `?mock=1&child=1` opens the night screen straight away.
    if (process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).get("child")) setMode("child");
  }, []);

  useEffect(() => {
    document.documentElement.dataset.night = mode === "child" ? "1" : "0";
  }, [mode]);

  if (!parent) return <main className="parent min-h-dvh" aria-busy="true" />;

  if (mode === "child") {
    return (
      <Theme theme={butterTheme} mode="dark">
        <div className="night min-h-dvh">
          <ChildScreen
            settings={parent.setupComplete ? completeSettings(parent.settings) : null}
            exitLabel={t(parent.uiLang, "holdLabel")}
            onExit={() => {
              setParent(loadParentState() ?? FRESH);
              setMode("parent");
            }}
          />
        </div>
      </Theme>
    );
  }

  return (
    <ParentFlow
      state={parent}
      onSave={(s) => {
        setParent(s);
        saveParentState(s);
      }}
      onReset={() => {
        clearParentState();
        setParent({ ...FRESH, uiLang: parent.uiLang });
      }}
      onStartChild={() => setMode("child")}
    />
  );
}

/** The child's night screen: a live, full-duplex conversation with Nani. */
function ChildScreen({
  settings,
  onExit,
  exitLabel,
}: {
  settings: ParentSettings | null;
  onExit: () => void;
  exitLabel: string;
}) {
  const live = useNaniLive(settings);
  const { screen, voice } = live;
  // The Stop button asks once ("Stop the story?") so a stray tap doesn't end the night.
  const [confirmStop, setConfirmStop] = useState(false);
  const startLive = () => {
    setConfirmStop(false);
    void live.start();
  };
  const mood: NaniMood =
    voice === "speaking" ? "speaking" : voice === "listening" ? "listening" : voice === "thinking" ? "thinking" : "idle";

  // Press and hold 3 s: back to parent home.
  const exit = (
    <div className="fixed left-2 top-2 z-10">
      <HoldToExit
        label={exitLabel}
        onExit={() => {
          live.stop();
          onExit();
        }}
      />
    </div>
  );

  if (screen === "welcome") {
    return (
      <main className="min-h-dvh text-primary">
        {exit}
        <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-8 px-6 py-10">
          <VStack gap={2} align="center">
            <Nani size={208} />
            <Wordmark large />
            <Text size="xl" color="secondary" justify="center">
              Bedtime stories, told by Nani
            </Text>
          </VStack>
          <Button
            label="Start story"
            variant="primary"
            size="lg"
            elevation="high"
            isDisabled={!settings}
            onClick={startLive}
            className="h-16 rounded-full px-10 text-xl"
          />
        </div>
      </main>
    );
  }

  const stories = live.cards.map((c) => ({ id: c.id, icon: c.emoji, title: c.title }));
  const choices = live.choices.map((c) => ({ id: c.label, icon: c.emoji, label: c.label }));

  return (
    <main className="min-h-dvh text-primary">
      {exit}
      <div
        className={`mx-auto flex w-full max-w-md flex-col px-4 pb-8 pt-3 ${screen === "talk" ? "h-dvh" : "min-h-dvh"}`}
      >
        <header className="flex items-center justify-between pl-14">
          <Wordmark />
        </header>

        {screen === "recap" && live.recap ? (
          <div className="pt-4">
            <RecapCard recap={live.recap} onRestart={startLive} />
          </div>
        ) : screen === "resting" || screen === "recap" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
            <Nani size={160} mood="idle" />
            <Text size="xl" justify="center">
              {RESTING}
            </Text>
            <Button
              label="Try again"
              variant="primary"
              size="lg"
              onClick={startLive}
              className="h-14 rounded-full px-8 text-lg"
            />
          </div>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col items-center gap-4 pt-1">
              <div className="shrink-0">
                <Nani size={stories.length > 0 || choices.length > 0 ? 72 : 112} mood={mood} />
              </div>
              <Captions naniLine={live.caption || null} speaking={voice === "speaking"} />
            </div>

            <div className="flex flex-col items-center gap-3 pt-4">
              {choices.length > 0 ? (
                <ChoiceRow
                  choices={choices}
                  isDisabled={false}
                  isEmphasized={false}
                  onPick={(c) => live.tap({ type: "choice", label: c.label })}
                />
              ) : null}
              {stories.length > 0 ? (
                <StoryCards
                  stories={stories}
                  isDisabled={false}
                  isEmphasized={false}
                  onPick={(s) => live.tap({ type: "pick", storyId: s.id })}
                />
              ) : null}
            </div>

            <div className="mt-auto flex flex-col items-center gap-3 pt-4">
              {live.needsTap ? (
                <Button
                  label="Tap to hear Nani"
                  variant="primary"
                  size="lg"
                  onClick={live.unlockAudio}
                  className="h-14 rounded-full px-8 text-lg"
                />
              ) : (
                <Text size="lg" color="secondary" justify="center" aria-live="polite">
                  {voice === "listening" ? HINT.listening : voice === "speaking" ? HINT.speaking : HINT.thinking}
                </Text>
              )}
              {confirmStop ? (
                <div className="flex flex-col items-center gap-2">
                  <Text size="lg" justify="center">
                    Stop the story?
                  </Text>
                  <div className="flex gap-3">
                    <Button
                      label="Yes, stop"
                      variant="primary"
                      size="lg"
                      onClick={() => {
                        setConfirmStop(false);
                        live.endStory();
                      }}
                      className="h-12 rounded-full px-6"
                    />
                    <Button
                      label="No, keep going"
                      size="lg"
                      onClick={() => setConfirmStop(false)}
                      className="h-12 rounded-full px-6"
                    />
                  </div>
                </div>
              ) : (
                <Button label="Stop" size="lg" onClick={() => setConfirmStop(true)} className="h-12 rounded-full px-8" />
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
