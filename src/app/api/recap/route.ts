import { getRecap } from "@/lib/story/engine";

// Reading request.url makes this GET request-time under Cache Components.
export async function GET(request: Request) {
  const sessionId = new URL(request.url).searchParams.get("sessionId") ?? "";
  const recap = getRecap(sessionId);
  if (recap === "not_found") return Response.json({ error: "session_not_found" }, { status: 404 });
  return Response.json(recap);
}
