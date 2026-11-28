"use client";

import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { Choice } from "@/lib/types";

/** Big picture answers for the current pause (plus "Tell me more"). */
export function ChoiceRow({
  choices,
  isDisabled,
  isEmphasized,
  onPick,
}: {
  choices: Choice[];
  isDisabled: boolean;
  isEmphasized: boolean;
  onPick: (choice: Choice) => void;
}) {
  return (
    <div role="group" aria-label="Pick an answer" className="flex w-full justify-center gap-3">
      {choices.map((c) => (
        <ClickableCard
          key={c.id}
          label={c.label}
          onClick={() => onPick(c)}
          isDisabled={isDisabled}
          padding={3}
          elevation={isEmphasized ? "med" : "low"}
          variant={isEmphasized ? "yellow" : "default"}
          className="min-h-32 max-w-40 flex-1 basis-0"
        >
          <VStack gap={2} align="center" justify="center" height="100%">
            <span aria-hidden="true" className="text-6xl leading-none">
              {c.icon}
            </span>
            <Text size="lg" weight="semibold" justify="center">
              {c.label}
            </Text>
          </VStack>
        </ClickableCard>
      ))}
    </div>
  );
}
