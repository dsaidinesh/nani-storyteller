import { connection } from "next/server";
import { serviceStatus } from "@/lib/services/status";

export async function GET() {
  // Without this, Cache Components would prerender the key status at build time.
  await connection();
  return Response.json(serviceStatus());
}
