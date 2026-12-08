import { describe, expect, it } from "vitest";
import { createLimiter } from "@/lib/rateLimit";

describe("createLimiter (sliding window)", () => {
  it("allows `limit` hits per window per key, then says how long to wait", () => {
    let now = 0;
    const lim = createLimiter({ limit: 2, windowMs: 60_000, now: () => now });
    expect(lim.take("a")).toEqual({ ok: true });
    now = 10_000;
    expect(lim.take("a")).toEqual({ ok: true });
    expect(lim.take("a")).toEqual({ ok: false, retryAfterS: 50 });
    expect(lim.take("b")).toEqual({ ok: true });
  });

  it("a refused hit does not count, and old hits slide out of the window", () => {
    let now = 0;
    const lim = createLimiter({ limit: 1, windowMs: 1_000, now: () => now });
    lim.take("a");
    expect(lim.take("a").ok).toBe(false);
    now = 1_000;
    expect(lim.take("a").ok).toBe(true);
  });

  it("keeps a bounded number of keys (a flood of fake IPs can't exhaust memory)", () => {
    const lim = createLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3, now: () => 0 });
    for (const k of ["a", "b", "c", "d"]) lim.take(k);
    expect(lim.size()).toBeLessThanOrEqual(3);
  });
});
