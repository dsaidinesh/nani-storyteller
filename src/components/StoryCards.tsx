"use client";

import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
/** One story card: its id, emoji and title. */
export type StoryOption = { id: string; icon: string; title: string };

/** Picture cards for choosing a story (English titles). Tapping one answers for the child. */
export function StoryCards({
  stories,
  isDisabled,
  isEmphasized,
  onPick,
}: {
  stories: StoryOption[];
  isDisabled: boolean;
  isEmphasized: boolean;
  onPick: (story: StoryOption) => void;
}) {
  return (
    <div role="group" aria-label="Pick a story" className="flex w-full flex-wrap justify-center gap-3">
      {stories.map((t) => (
        <ClickableCard
          key={t.id}
          label={t.title}
          onClick={() => onPick(t)}
          isDisabled={isDisabled}
          padding={2}
          elevation={isEmphasized ? "med" : "low"}
          variant={isEmphasized ? "yellow" : "default"}
          className="min-h-24 basis-[calc(33.333%-0.5rem)] min-w-24"
        >
          <VStack gap={1.5} align="center" justify="center" height="100%">
            <span aria-hidden="true" className="text-4xl leading-none">
              {t.icon}
            </span>
            <Text size="base" weight="semibold" justify="center">
              {t.title}
            </Text>
          </VStack>
        </ClickableCard>
      ))}
    </div>
  );
}
