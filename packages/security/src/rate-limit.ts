/** Sliding-window rate limiter, keyed per caller (IP, token, etc.). */

import { randomUUID } from 'node:crypto';

export interface RateLimitOptions {
  /** Max requests allowed within the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterMs: number;
}

interface Bucket {
  count: number;
  windowStart: number;
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly options: RateLimitOptions;

  constructor(options: RateLimitOptions) {
    this.options = options;
  }

  check(key: string): RateLimitResult {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || now - bucket.windowStart >= this.options.windowMs) {
      bucket = { count: 0, windowStart: now };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    const allowed = bucket.count <= this.options.limit;
    const windowEnd = bucket.windowStart + this.options.windowMs;
    return {
      allowed,
      remaining: Math.max(0, this.options.limit - bucket.count),
      resetAt: windowEnd,
      retryAfterMs: allowed ? 0 : Math.max(0, windowEnd - now),
    };
  }

  /** Drop stale buckets so the map does not grow without bound. */
  prune(): void {
    const now = Date.now();
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.windowStart >= this.options.windowMs) {
        this.buckets.delete(key);
      }
    }
  }

  get size(): number {
    return this.buckets.size;
  }
}

/** Deterministic fake-id helper for tests and quotas. */
export function newRequestId(): string {
  return randomUUID();
}