import { startSession } from "@/lib/story/engine";

// POST handlers are never prerendered or cached (Cache Components), so no segment config is needed.
export async function POST(_request: Request) {
  return Response.json(startSession());
}
