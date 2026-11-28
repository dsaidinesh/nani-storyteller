"use client";

import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { TurnResult } from "@/lib/types";

type ThemeOption = NonNullable<TurnResult["themes"]>[number];

/** Picture cards for choosing a story. Tapping one answers for the child. */
export function ThemeCards({
  themes,
  isDisabled,
  isEmphasized,
  onPick,
}: {
  themes: ThemeOption[];
  isDisabled: boolean;
  isEmphasized: boolean;
  onPick: (theme: ThemeOption) => void;
}) {
  return (
    <div role="group" aria-label="Kahani chuno" className="flex w-full flex-wrap justify-center gap-3">
      {themes.map((t) => (
        <ClickableCard
          key={t.id}
          label={t.title}
          onClick={() => onPick(t)}
          isDisabled={isDisabled}
          padding={3}
          elevation={isEmphasized ? "med" : "low"}
          variant={isEmphasized ? "yellow" : "default"}
          className="min-h-26 basis-[calc(33.333%-0.5rem)] min-w-24"
        >
          <VStack gap={2} align="center" justify="center" height="100%">
            <span aria-hidden="true" className="text-[2.75rem] leading-none">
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
