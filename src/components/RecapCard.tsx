"use client";

import { Blockquote } from "@astryxdesign/core/Blockquote";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import { formatSpokenTime } from "@/lib/client/naniState";
import type { Recap } from "@/lib/types";

export const RESTART_LABEL = "Nayi kahani shuru karein";

function DisclosureNote({ name, words }: { name: string; words: string[] }) {
  return (
    <Card padding={5} variant="blue">
      <VStack gap={3}>
        <Heading level={2}>{name} shared something that may matter</Heading>
        <Text as="p">Nani gently paused the story when {name} said:</Text>
        {words.map((w, i) => (
          <Blockquote key={i}>
            <Text as="p" size="lg">
              {w}
            </Text>
          </Blockquote>
        ))}
        <Text as="p">
          Find a quiet moment to ask {name} about it, and listen without worry or blame. If you think {name} may
          not be safe, talk to their teacher or call CHILDLINE on 1098.
        </Text>
      </VStack>
    </Card>
  );
}

export function RecapCard({ recap, onRestart }: { recap: Recap; onRestart: () => void }) {
  const name = recap.childName?.trim() || "your child";
  const hits = new Set(recap.targetHits.map((w) => w.toLowerCase()));
  const flagged = recap.flags.filter((f) => f.kind === "disclosure");

  return (
    <VStack gap={5} width="100%">
      {flagged.length > 0 ? <DisclosureNote name={name} words={flagged.map((f) => f.words)} /> : null}

      <Card padding={6} elevation="low">
        <VStack gap={1} align="center">
          <span aria-hidden="true" className="text-5xl leading-none">
            📖
          </span>
          <Heading level={1} justify="center" textWrap="balance" className="mt-3">
            {recap.storyTitle}
          </Heading>
          {recap.childName ? (
            <Text color="secondary" size="lg" justify="center">
              {recap.childName} की कहानी
            </Text>
          ) : null}
        </VStack>
      </Card>

      <Card padding={5}>
        <VStack gap={4}>
          <Heading level={2}>For parents</Heading>
          <MetadataList columns="single">
            <MetadataListItem label="English words used">
              <VStack gap={2}>
                <Text>{recap.englishWords.length === 0 ? "None this time" : recap.englishWords.length}</Text>
                {recap.englishWords.length > 0 ? (
                  <HStack gap={1.5} wrap="wrap">
                    {recap.englishWords.map((w) => (
                      <Token key={w} label={w} size="md" color={hits.has(w.toLowerCase()) ? "green" : "default"} />
                    ))}
                  </HStack>
                ) : null}
                {recap.targetHits.length > 0 ? (
                  <Text type="supporting" color="secondary">
                    Green words came from this story.
                  </Text>
                ) : null}
              </VStack>
            </MetadataListItem>
            <MetadataListItem label="Spoke for">
              <Text>{formatSpokenTime(recap.spokenSeconds)}</Text>
            </MetadataListItem>
            <MetadataListItem label="Safety">
              <Text>{flagged.length > 0 ? "See the note above" : "Nothing to flag"}</Text>
            </MetadataListItem>
          </MetadataList>
          <Divider />
          <Text type="supporting" color="secondary">
            No audio is saved and there are no accounts. What {name} said is kept only for this story.
          </Text>
        </VStack>
      </Card>

      <HStack justify="center">
        <Button label={RESTART_LABEL} variant="primary" size="lg" onClick={onRestart} className="h-14 rounded-full px-8 text-lg" />
      </HStack>
    </VStack>
  );
}
