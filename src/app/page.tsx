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
import { RecapCard, RESTART_LABEL } from "@/components/RecapCard";
import { StatusPill } from "@/components/StatusPill";
import { TalkButton } from "@/components/TalkButton";
import { StoryCards } from "@/components/StoryCards";
import { NaniAvatar, type NaniMood } from "@/components/NaniAvatar";
import { ParentFlow } from "@/components/parent/ParentFlow";
import { exposeDevRestart, installDevMock } from "@/lib/client/devMock";
import { stopNani } from "@/lib/client/playback";
import { abortBrowserListen } from "@/lib/client/speech";
import { useNani } from "@/lib/client/useNani";
import { clearParentState, loadParentState, saveParentState, type ParentState } from "@/lib/parent/storage";
import { t } from "@/lib/parent/strings";

if (process.env.NODE_ENV !== "production") installDevMock();

const NOTICE = {
  tapHint: "Tap a picture to answer",
  retry: "Nani couldn't hear you. Please say it again.",
  tapRetry: "Please tap again",
} as const;

// The name step has nothing to tap; once it has gone wrong (no mic, silence,
// STT failure, a re-ask) this card answers it.
// The server takes "Friend" as the name ("What a lovely name, Friend! …"). Never send empty text.
const NAME_CARD = { id: "name-friend", icon: "😊", label: "Friend" };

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
            exitLabel={t(parent.uiLang, "holdLabel")}
            onExit={() => {
              stopNani();
              abortBrowserListen();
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

/** The child's night screen (the story UI). */
function ChildScreen({ onExit, exitLabel }: { onExit: () => void; exitLabel: string }) {
  const { state, status, start, talk, choose, sayByTap, ringRef, canAnswer } = useNani();
  const { screen, turn, voice, notice } = state;
  const mood: NaniMood =
    voice === "speaking" ? "speaking" : voice === "listening" ? "listening" : voice === "thinking" ? "thinking" : "idle";

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") exposeDevRestart(start, stopNani);
  }, [start]);

  // Press and hold 3 s: back to parent home.
  const exit = (
    <div className="fixed left-2 top-2 z-10">
      <HoldToExit label={exitLabel} onExit={onExit} />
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
            onClick={() => void start()}
            className="h-16 rounded-full px-10 text-xl"
          />
          <div className="fixed right-4 top-4">
            <StatusPill status={status} />
          </div>
        </div>
      </main>
    );
  }

  const stories = turn?.phase === "pickStory" ? (turn.stories ?? []) : [];
  const choices = turn?.phase === "story" ? turn.choices : [];
  const tapOnly = state.inputMode === "tap";
  const showNameCard = turn?.phase === "name" && (tapOnly || state.nameHelp);
  const emphasize = tapOnly;

  return (
    <main className="min-h-dvh text-primary">
      {exit}
      {/* The talk screen is exactly one viewport: the lyrics give up height so the talk button stays in view. */}
      <div
        className={`mx-auto flex w-full max-w-md flex-col px-4 pb-8 pt-3 ${screen === "talk" ? "h-dvh" : "min-h-dvh"}`}
      >
        <header className="flex items-center justify-between pl-14">
          <Wordmark />
          <StatusPill status={status} sources={turn?.sources} />
        </header>

        {screen === "recap" && state.recap ? (
          <div className="pt-4">
            <RecapCard recap={state.recap} onRestart={() => void start()} />
          </div>
        ) : screen === "lost" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
            <Nani size={160} />
            <Text size="xl" justify="center">
              This story stopped here.
            </Text>
            <Button
              label={RESTART_LABEL}
              variant="primary"
              size="lg"
              onClick={() => void start()}
              className="h-14 rounded-full px-8 text-lg"
            />
          </div>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col items-center gap-4 pt-1">
              {/* Smaller when there are cards to tap, so the lyrics keep room and the talk button stays above the fold at 360×760. */}
              <div className="shrink-0">
                <Nani size={stories.length > 0 || choices.length > 0 ? 72 : 112} mood={turn?.phase === "done" ? "happy" : mood} />
              </div>
              <Captions naniLine={turn?.naniLine ?? null} speaking={voice === "speaking"} />
            </div>

            <div className="flex flex-col items-center gap-3 pt-4">
              {stories.length > 0 ? (
                <StoryCards
                  stories={stories}
                  isDisabled={!canAnswer}
                  isEmphasized={emphasize}
                  onPick={(t) => choose({ id: t.id, icon: t.icon, label: t.title })}
                />
              ) : null}
              {showNameCard ? (
                <ChoiceRow
                  choices={[NAME_CARD]}
                  isDisabled={!canAnswer}
                  isEmphasized
                  onPick={(c) => sayByTap(c.label, `${c.icon} ${c.label}`)}
                />
              ) : null}
              {choices.length > 0 ? (
                <ChoiceRow choices={choices} isDisabled={!canAnswer} isEmphasized={emphasize} onPick={choose} />
              ) : null}
              {notice ? (
                <Text size="lg" weight="medium" justify="center" color={emphasize ? "primary" : "secondary"}>
                  {NOTICE[notice]}
                </Text>
              ) : null}
            </div>

            <div className="mt-auto flex justify-center pt-4">
              <TalkButton
                voice={voice}
                canTalk={canAnswer}
                isStarting={state.micStarting}
                handsFree={state.handsFree}
                paused={state.paused}
                ringRef={ringRef}
                onPress={() => void talk()}
              />
            </div>
          </>
        )}
      </div>
    </main>
  );
}
