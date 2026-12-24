import { describe, expect, it } from "vitest";
import { RateLimiter } from "../src/http/rate-limit.js";

describe("rate limiter", () => {
  it("limits each key independently and resets after the window", () => {
    let now = 0;
    const limiter = new RateLimiter({ now: () => now });
    expect(limiter.allow("a", 2, 1_000)).toBe(true);
    expect(limiter.allow("a", 2, 1_000)).toBe(true);
    expect(limiter.allow("a", 2, 1_000)).toBe(false);
    expect(limiter.allow("b", 2, 1_000)).toBe(true);

    now = 1_001;
    expect(limiter.allow("a", 2, 1_000)).toBe(true);
  });

  it("trims in batches when the bucket cap is reached", () => {
    let now = 0;
    const limiter = new RateLimiter({
      maxBuckets: 3,
      trimRatio: 1 / 3,
      sweepIntervalMs: 60_000,
      now: () => now,
    });
    expect(limiter.allow("a", 1, 1_000)).toBe(true);
    expect(limiter.allow("b", 1, 1_000)).toBe(true);
    expect(limiter.allow("c", 1, 1_000)).toBe(true);
    expect(limiter.size).toBe(3);

    now = 1;
    expect(limiter.allow("d", 1, 1_000)).toBe(true);
    expect(limiter.size).toBeLessThanOrEqual(3);
    expect(limiter.allow("d", 1, 1_000)).toBe(false);
  });

  it("uses the default trim ratio when the bucket cap is reached", () => {
    const now = 0;
    const limiter = new RateLimiter({ maxBuckets: 3, sweepIntervalMs: 0, now: () => now });
    expect(limiter.allow("a", 2, 1_000)).toBe(true);
    expect(limiter.allow("b", 2, 1_000)).toBe(true);
    expect(limiter.allow("c", 2, 1_000)).toBe(true);
    expect(limiter.allow("d", 2, 1_000)).toBe(true);
    expect(limiter.size).toBe(3);
    expect(limiter.allow("d", 2, 1_000)).toBe(true);
    expect(limiter.allow("d", 2, 1_000)).toBe(false);
  });

  it("sweeps expired buckets periodically", () => {
    let now = 0;
    const limiter = new RateLimiter({
      maxBuckets: 10,
      sweepIntervalMs: 100,
      now: () => now,
    });
    for (let index = 0; index < 5; index += 1) {
      expect(limiter.allow(`key-${index}`, 1, 10)).toBe(true);
    }
    expect(limiter.size).toBe(5);

    now = 101;
    expect(limiter.allow("new-key", 1, 10)).toBe(true);
    expect(limiter.size).toBe(1);
  });
});
