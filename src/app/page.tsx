"use client";

import { useEffect } from "react";
import Image from "next/image";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Captions } from "@/components/Captions";
import { ChoiceRow } from "@/components/ChoiceRow";
import { RecapCard, RESTART_LABEL } from "@/components/RecapCard";
import { StatusPill } from "@/components/StatusPill";
import { TalkButton } from "@/components/TalkButton";
import { ThemeCards } from "@/components/ThemeCards";
import { exposeDevRestart, installDevMock } from "@/lib/client/devMock";
import { stopNani } from "@/lib/client/playback";
import { useNani } from "@/lib/client/useNani";

if (process.env.NODE_ENV !== "production") installDevMock();

const NOTICE = {
  tapHint: "Tasveer par tap karke jawab do",
  retry: "Nani sun nahi paayi. Phir se bolo.",
  tapRetry: "Phir se tap karo",
} as const;

// The name step has nothing to tap; once it has gone wrong (no mic, silence,
// STT failure, a re-ask) this card answers it.
// The server takes "दोस्त" as the name ("वाह दोस्त! …"). Never send empty text.
const NAME_CARD = { id: "name-dost", icon: "😊", label: "दोस्त", keywords: [] };

function Nani({ size }: { size: number }) {
  return <Image src="/nani.svg" alt="Nani" width={size} height={size} loading="eager" unoptimized />;
}

function Wordmark({ large = false }: { large?: boolean }) {
  return (
    <Text type={large ? "display-1" : "display-3"} as={large ? "h1" : "span"} color="primary">
      Nani
    </Text>
  );
}

export default function Page() {
  const { state, status, start, talk, choose, sayByTap, ringRef, canAnswer } = useNani();
  const { screen, turn, voice, notice } = state;

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") exposeDevRestart(start, stopNani);
  }, [start]);

  if (screen === "welcome") {
    return (
      <main className="min-h-dvh bg-body text-primary">
        <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-8 px-6 py-10">
          <VStack gap={2} align="center">
            <Nani size={208} />
            <Wordmark large />
            <Text size="xl" color="secondary" justify="center">
              आओ, साथ में कहानी बनाएँ
            </Text>
          </VStack>
          <Button
            label="कहानी शुरू करो"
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

  const themes = turn?.phase === "pickTheme" ? (turn.themes ?? []) : [];
  const choices = turn?.phase === "story" ? turn.choices : [];
  const tapOnly = state.inputMode === "tap";
  const showNameCard = turn?.phase === "name" && (tapOnly || state.nameHelp);
  const emphasize = tapOnly;

  return (
    <main className="min-h-dvh bg-body text-primary">
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-8 pt-3">
        <header className="flex items-center justify-between">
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
              यह कहानी यहीं रुक गई।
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
            <div className="flex flex-col items-center gap-4 pt-1">
              {/* Smaller during theme pick so the talk button stays above the fold at 360×760. */}
              <Nani size={themes.length > 0 ? 72 : 96} />
              <Captions naniLine={turn?.naniLine ?? null} childLine={state.childLine} />
            </div>

            <div className="flex flex-col items-center gap-3 pt-4">
              {themes.length > 0 ? (
                <ThemeCards
                  themes={themes}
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
