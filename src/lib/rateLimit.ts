/**
 * A sliding-window rate limiter kept in memory. It counts per server instance: right for one Node server or
 * container; on a serverless host each instance keeps its own count, so put a shared store in front there.
 */
export type Take = { ok: true } | { ok: false; retryAfterS: number };

export function createLimiter(o: { limit: number; windowMs: number; maxKeys?: number; now?: () => number }) {
  const now = o.now ?? Date.now;
  const maxKeys = o.maxKeys ?? 10_000;
  const hits = new Map<string, number[]>();

  return {
    /** Records a hit for `key` if it is under the limit. A refused hit is not recorded. */
    take(key: string): Take {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((h) => t - h < o.windowMs);
      if (recent.length >= o.limit) {
        hits.set(key, recent);
        return { ok: false, retryAfterS: Math.max(1, Math.ceil((recent[0] + o.windowMs - t) / 1000)) };
      }
      recent.push(t);
      hits.delete(key); // re-insert so the Map's order stays oldest-used first
      hits.set(key, recent);
      while (hits.size > maxKeys) hits.delete(hits.keys().next().value!);
      return { ok: true };
    },
    size: () => hits.size,
  };
}
