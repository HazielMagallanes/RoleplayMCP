interface FailureBucket {
  count: number;
  resetAt: number;
}

/**
 * Failed token comparisons are counted across every token-bearing route, not
 * per route. A correct token always resets the budget and is never blocked.
 */
export class TokenFailureLimiter {
  private readonly buckets = new Map<string, FailureBucket>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;
  private readonly now: () => number;

  constructor(
    options: { limit?: number; windowMs?: number; maxBuckets?: number; now?: () => number } = {},
  ) {
    this.limit = options.limit ?? 10;
    this.windowMs = options.windowMs ?? 60_000;
    this.maxBuckets = options.maxBuckets ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.buckets.size;
  }

  recordFailure(key: string): { limited: boolean; retryAfterSeconds: number } {
    const now = this.now();
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= now) {
      this.makeRoom(now);
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { limited: false, retryAfterSeconds: 0 };
    }
    current.count += 1;
    return {
      limited: current.count > this.limit,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1_000)),
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  private makeRoom(now: number): void {
    if (this.buckets.size < this.maxBuckets) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
    while (this.buckets.size >= this.maxBuckets) {
      const oldest = this.buckets.keys().next().value;
      if (!oldest) break;
      this.buckets.delete(oldest);
    }
  }
}
