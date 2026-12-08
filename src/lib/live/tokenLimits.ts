/**
 * Limits on /api/livekit-token. Each token dispatches a paid agent job (speech, model and voice for a whole
 * session), so the route checks the caller's origin and caps sessions per IP and in total.
 */
import { createLimiter } from "@/lib/rateLimit";

const TEN_MIN = 10 * 60_000;
/** One family retrying a few times is fine; a script is not. */
export const PER_IP_SESSIONS = 10;
/** Across everyone, per server instance: a ceiling on spend if many IPs are used. */
export const ALL_SESSIONS = 100;

let perIp = createLimiter({ limit: PER_IP_SESSIONS, windowMs: TEN_MIN });
let all = createLimiter({ limit: ALL_SESSIONS, windowMs: TEN_MIN });

/** The caller's IP as the host's proxy reports it (first x-forwarded-for entry), or "unknown". */
export function clientIp(h: Headers): string {
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
}

/**
 * True when the request comes from this app's own page: its Origin matches the host it was sent to, or is listed
 * in NANI_ALLOWED_ORIGINS (comma-separated). Browsers always send Origin on a POST, so no Origin means no page.
 */
export function sameOrigin(h: Headers): boolean {
  const origin = h.get("origin");
  if (!origin) return false;
  const allowed = (process.env.NANI_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** One session for this IP, if both the IP's and the overall limits allow it. */
export function takeSession(ip: string) {
  const mine = perIp.take(ip);
  if (!mine.ok) return mine;
  return all.take("all");
}

/** Tests only: fresh counters. */
export function resetTokenLimits() {
  perIp = createLimiter({ limit: PER_IP_SESSIONS, windowMs: TEN_MIN });
  all = createLimiter({ limit: ALL_SESSIONS, windowMs: TEN_MIN });
}
