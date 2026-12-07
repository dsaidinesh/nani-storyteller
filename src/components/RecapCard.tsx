"use client";

import { Blockquote } from "@astryxdesign/core/Blockquote";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import {
  MetadataList,
  MetadataListItem,
} from "@astryxdesign/core/MetadataList";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import { skillLabel, skillStatus } from "@/lib/client/liveRecap";
import { formatSpokenTime, quizLine } from "@/lib/client/naniState";
import type { Recap } from "@/lib/types";

export const RESTART_LABEL = "Start a new story";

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
          Find a quiet moment to ask {name} about it, and listen without worry
          or blame. If you think {name} may not be safe, talk to their teacher
          or call CHILDLINE on 1098.
        </Text>
      </VStack>
    </Card>
  );
}

export function RecapCard({
  recap,
  onRestart,
}: {
  recap: Recap;
  onRestart: () => void;
}) {
  const name = recap.childName?.trim() || "your child";
  const hits = new Set(recap.targetHits.map((w) => w.toLowerCase()));
  // A plural the child said ("stones") is green for its story word ("stone").
  const isHit = (w: string) =>
    [w, w.replace(/s$/, ""), w.replace(/es$/, "")].some((x) =>
      hits.has(x.toLowerCase()),
    );
  const flagged = recap.flags.filter((f) => f.kind === "disclosure");
  // Several stories told: the heading counts them and lists them in order.
  const titles = recap.storyTitles?.length
    ? recap.storyTitles
    : [recap.storyTitle];
  const several = titles.length > 1;

  return (
    <VStack gap={5} width="100%">
      {flagged.length > 0 ? (
        <DisclosureNote name={name} words={flagged.map((f) => f.words)} />
      ) : null}

      <Card padding={6} elevation="low">
        <VStack gap={1} align="center">
          <span aria-hidden="true" className="text-5xl leading-none">
            {several ? "📚" : (recap.storyIcon ?? "📖")}
          </span>
          <Heading
            level={1}
            justify="center"
            textWrap="balance"
            className="mt-3"
          >
            {several ? `${titles.length} stories tonight` : recap.storyTitle}
          </Heading>
          {recap.childName ? (
            <Text color="secondary" size="lg" justify="center">
              Told to {recap.childName} by Nani
            </Text>
          ) : null}
          {several ? (
            <ol
              aria-label="Stories told tonight"
              className="mt-3 flex flex-col items-center gap-1"
            >
              {titles.map((t, i) => (
                <li key={i}>
                  <Text size="lg" weight="semibold" justify="center">
                    {i + 1}. {t}
                  </Text>
                </li>
              ))}
            </ol>
          ) : null}
          {recap.moral ? (
            <VStack gap={1} align="center" className="mt-3">
              {several ? (
                <Text type="supporting" color="secondary" justify="center">
                  The last story&apos;s lesson
                </Text>
              ) : null}
              <Text as="p" size="lg" justify="center" textWrap="pretty">
                {recap.moral}
              </Text>
            </VStack>
          ) : null}
        </VStack>
      </Card>

      <Card padding={5}>
        <VStack gap={4}>
          <Heading level={2}>For parents</Heading>
          <MetadataList columns="single">
            <MetadataListItem label="Questions answered">
              <Text>
                {recap.questionsAsked === 0
                  ? "No questions this time"
                  : `${recap.questionsAnswered} of ${recap.questionsAsked}`}
              </Text>
            </MetadataListItem>
            {recap.quiz && recap.quiz.asked > 0 ? (
              <MetadataListItem label="Quiz">
                <Text>{quizLine(recap.quiz)}</Text>
              </MetadataListItem>
            ) : null}
            {recap.skills && recap.skills.length > 0 ? (
              <MetadataListItem label="How the thinking went">
                <VStack gap={1}>
                  {recap.skills.map((s) => (
                    <Text key={s.skill}>
                      <strong>{skillLabel(s.skill)}</strong>: {skillStatus(s)}
                    </Text>
                  ))}
                </VStack>
              </MetadataListItem>
            ) : null}
            {recap.progress ? null : (
              <MetadataListItem label={`Questions ${name} asked Nani`}>
                <Text>{recap.childQuestions}</Text>
              </MetadataListItem>
            )}
            {recap.childWords.length > 0 ? (
              <MetadataListItem label={`In ${name}'s own words`}>
                <VStack gap={2}>
                  {recap.childWords.map((w, i) => (
                    <Blockquote key={i}>
                      <Text as="p">{w}</Text>
                    </Blockquote>
                  ))}
                </VStack>
              </MetadataListItem>
            ) : null}
            <MetadataListItem label="English words used">
              <VStack gap={2}>
                <Text>
                  {recap.englishWords.length === 0
                    ? "None this time"
                    : recap.englishWords.length}
                </Text>
                {recap.englishWords.length > 0 ? (
                  <HStack gap={1.5} wrap="wrap">
                    {recap.englishWords.map((w) => (
                      <Token
                        key={w}
                        label={w}
                        size="md"
                        color={isHit(w) ? "green" : "default"}
                      />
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
            {recap.targetWords.length > 0 ? (
              <MetadataListItem label="Story words">
                <VStack gap={2}>
                  <Text>
                    {recap.targetHits.length} of {recap.targetWords.length} said
                  </Text>
                  {recap.targetWords.length > 0 ? (
                    <HStack gap={1.5} wrap="wrap">
                      {recap.targetWords.map((w) => (
                        <Token
                          key={w}
                          label={w}
                          size="md"
                          color={
                            hits.has(w.toLowerCase()) ? "green" : "default"
                          }
                        />
                      ))}
                    </HStack>
                  ) : null}
                </VStack>
              </MetadataListItem>
            ) : null}
            {recap.spokenSeconds > 0 ? (
              <MetadataListItem label="Spoke for">
                <Text>{formatSpokenTime(recap.spokenSeconds)}</Text>
              </MetadataListItem>
            ) : null}
            <MetadataListItem label="Safety">
              <Text>
                {flagged.length > 0 ? "See the note above" : "Nothing to flag"}
              </Text>
            </MetadataListItem>
          </MetadataList>
          <Divider />
          <Text type="supporting" color="secondary">
            No audio is saved and there are no accounts. What {name} said is
            kept only for this story.
          </Text>
        </VStack>
      </Card>

      <HStack justify="center">
        <Button
          label={RESTART_LABEL}
          variant="primary"
          size="lg"
          onClick={onRestart}
          className="h-14 rounded-full px-8 text-lg"
        />
      </HStack>
    </VStack>
  );
}
