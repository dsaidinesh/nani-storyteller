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

/**
 * The caller's IP, as added by the proxy in front of the app. Entries are appended left to right, and anything
 * the caller sends comes first, so only the right-most entries can be trusted: with N trusted proxies
 * (NANI_TRUSTED_PROXIES, default 1: the host's own load balancer), the caller is the Nth entry from the right.
 * Without x-forwarded-for, x-real-ip (set by the proxy), else "unknown" (all such callers share one count).
 */
export function clientIp(h: Headers): string {
  const hops = Math.max(1, Number(process.env.NANI_TRUSTED_PROXIES) || 1);
  const xff = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (xff.length) return xff[Math.max(0, xff.length - hops)];
  return h.get("x-real-ip")?.trim() || "unknown";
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
  // Host only: x-forwarded-host can be written by the caller unless a known proxy overwrites it.
  const host = h.get("host");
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
