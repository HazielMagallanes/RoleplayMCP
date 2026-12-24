interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window, in-memory rate limiter. Buckets are swept periodically and
 * trimmed in batches at the memory cap, so a new client cannot force a full
 * map scan on every request.
 */
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private lastSweep = 0;

  constructor(
    private readonly options: {
      maxBuckets?: number;
      sweepIntervalMs?: number;
      trimRatio?: number;
      now?: () => number;
    } = {},
  ) {}

  get size(): number {
    return this.buckets.size;
  }

  allow(key: string, limit: number, windowMs: number): boolean {
    const now = this.now();
    const current = this.buckets.get(key);
    if (!current || current.resetAt <= now) {
      this.makeRoom(now);
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (current.count >= limit) return false;
    current.count += 1;
    return true;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private makeRoom(now: number): void {
    const maxBuckets = this.options.maxBuckets ?? 10_000;
    const sweepIntervalMs = this.options.sweepIntervalMs ?? 60_000;
    if (this.buckets.size < maxBuckets && now - this.lastSweep < sweepIntervalMs) return;

    this.lastSweep = now;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }

    if (this.buckets.size < maxBuckets) return;
    const trimRatio = this.options.trimRatio ?? 0.1;
    const target = Math.max(0, maxBuckets - Math.ceil(maxBuckets * trimRatio));
    const excess = this.buckets.size - target;
    let removed = 0;
    for (const key of this.buckets.keys()) {
      if (removed >= excess) break;
      this.buckets.delete(key);
      removed += 1;
    }
  }
}
