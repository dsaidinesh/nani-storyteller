"use client";

import { Card } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

/** Nani's last line, large; the child's line, quieter, under it. */
export function Captions({ naniLine, childLine }: { naniLine: string | null; childLine: string | null }) {
  // Story chunks can run to a few hundred characters: shrink them and keep the card scrollable.
  const long = (naniLine?.length ?? 0) > 140;
  return (
    <VStack gap={3} align="stretch" width="100%">
      <Card padding={5} elevation="low" aria-live="polite" className="max-h-[42vh] overflow-y-auto">
        <Text
          as="p"
          size={long ? "lg" : "2xl"}
          weight="medium"
          justify={long ? "start" : "center"}
          textWrap="pretty"
          display="block"
          className="leading-[1.6]"
        >
          {naniLine ?? " "}
        </Text>
      </Card>
      {childLine ? (
        <Card padding={3} variant="yellow" className="max-w-[85%] self-end">
          <Text as="p" size="lg" justify="end" textWrap="pretty" display="block">
            {childLine}
          </Text>
        </Card>
      ) : null}
    </VStack>
  );
}
