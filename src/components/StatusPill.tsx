"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { summarizeStatus } from "@/lib/client/naniState";
import type { ServiceStatus, TurnResult } from "@/lib/types";

const LOOK = {
  live: { badge: "success", dot: "success" },
  fallback: { badge: "warning", dot: "warning" },
  "key not set": { badge: "neutral", dot: "neutral" },
} as const;

/** Small, quiet service indicator for judges: live / fallback / key not set. */
export function StatusPill({ status, sources }: { status: ServiceStatus | null; sources?: TurnResult["sources"] }) {
  const summary = summarizeStatus(status, sources);
  if (!status || !summary) return null;
  const detail = `Speech-to-text ${status.stt}, story ${status.llm}, voice ${status.tts}`;
  const look = LOOK[summary];
  return (
    <Tooltip content={detail}>
      <Badge
        variant={look.badge}
        label={summary}
        aria-label={`Services: ${summary}. ${detail}`}
        icon={<StatusDot variant={look.dot} label={summary} />}
      />
    </Tooltip>
  );
}
