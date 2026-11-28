"use client";

import { HStack } from "@astryxdesign/core/HStack";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { summarizeStatus } from "@/lib/client/naniState";
import type { ServiceStatus, TurnResult } from "@/lib/types";

const DOT = { live: "success", fallback: "warning", "key not set": "neutral" } as const;

/** Small, quiet service indicator for judges: live / fallback / key not set. */
export function StatusPill({ status, sources }: { status: ServiceStatus | null; sources?: TurnResult["sources"] }) {
  const summary = summarizeStatus(status, sources);
  if (!status || !summary) return null;
  const detail = `Speech-to-text ${status.stt}, story ${status.llm}, voice ${status.tts}`;
  return (
    <HStack gap={1.5} align="center" className="rounded-full bg-card px-2.5 py-1 shadow-sm">
      <StatusDot variant={DOT[summary]} label={detail} tooltip={detail} />
      <Text type="supporting" color="secondary">
        {summary}
      </Text>
    </HStack>
  );
}
