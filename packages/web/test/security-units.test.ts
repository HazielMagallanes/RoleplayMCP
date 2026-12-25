import type { Context } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TokenFailureLimiter } from "../src/http/auth-limit.js";
import { apiError, validationMessage } from "../src/http/errors.js";
import { RateLimiter } from "../src/http/rate-limit.js";
import {
  clientAddress,
  etagMatches,
  isAllowedHost,
  isAllowedOrigin,
  isTauriOrigin,
  safeEqual,
} from "../src/http/security.js";
import type { AppConfig } from "@roleplay/core";

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    databaseUrl: "postgres://unused",
    mediaDir: "/tmp",
    importDir: "/tmp",
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
    ...overrides,
  };
}

function context(headers: Record<string, string | undefined>): Context {
  return {
    req: { header: (name: string) => headers[name.toLowerCase()] },
  } as unknown as Context;
}

describe("web security helpers", () => {
  it("compares tokens and parses hosts", () => {
    expect(safeEqual("token", "token")).toBe(true);
    expect(safeEqual("token", "other")).toBe(false);
    expect(isAllowedHost(undefined, config())).toBe(true);
    expect(isAllowedHost("", config())).toBe(true);
    expect(isAllowedHost("bad host", config())).toBe(false);
    expect(isAllowedHost("example.test:4317", config({ allowedHosts: ["example.test"] }))).toBe(
      true,
    );
    expect(isAllowedHost("127.0.0.1:4317", config())).toBe(true);
    expect(isAllowedHost("127.0.0.1:4317", config({ webHost: "0.0.0.0" }))).toBe(true);
  });

  it("evaluates origin allowlists, malformed origins and host-port matching", () => {
    expect(isAllowedOrigin(context({}), config())).toBe(true);
    expect(isAllowedOrigin(context({ origin: "ftp://127.0.0.1" }), config())).toBe(false);
    expect(isAllowedOrigin(context({ origin: "not a url" }), config())).toBe(false);
    expect(
      isAllowedOrigin(
        context({ origin: "https://Example.test" }),
        config({ allowedOrigins: ["https://example.test"] }),
      ),
    ).toBe(true);
    expect(
      isAllowedOrigin(context({ origin: "https://example.test" }), config({ allowedHosts: [] })),
    ).toBe(false);
    expect(
      isAllowedOrigin(
        context({ origin: "http://127.0.0.1:4317", host: "127.0.0.1:4317" }),
        config(),
      ),
    ).toBe(true);
    expect(isAllowedOrigin(context({ origin: "http://127.0.0.1:4317" }), config())).toBe(true);
    expect(
      isAllowedOrigin(
        context({ origin: "http://127.0.0.1:4318", host: "127.0.0.1:4317" }),
        config(),
      ),
    ).toBe(false);
    expect(
      isAllowedOrigin(context({ origin: "https://127.0.0.1", host: "127.0.0.1:4317" }), config()),
    ).toBe(false);
    expect(isTauriOrigin("TAURI://LOCALHOST/")).toBe(true);
    expect(isTauriOrigin("http://tauri.localhost")).toBe(true);
    expect(isTauriOrigin("https://tauri.localhost")).toBe(true);
    expect(isTauriOrigin("https://evil.example")).toBe(false);
    expect(isAllowedOrigin(context({ origin: "tauri://localhost" }), config())).toBe(false);
    expect(isAllowedOrigin(context({ origin: "tauri://localhost" }), config(), true)).toBe(true);
    expect(isAllowedOrigin(context({ origin: "http://tauri.localhost" }), config(), true)).toBe(
      true,
    );
  });

  it("resolves proxied, real and local client addresses", () => {
    const trusted = config({ trustProxy: true, trustProxyHops: 2 });
    expect(
      clientAddress(context({ "x-forwarded-for": "10.0.0.1, 203.0.113.5, 198.51.100.7" }), trusted),
    ).toBe("203.0.113.5");
    expect(
      clientAddress(
        context({ "x-forwarded-for": "not-an-ip, 203.0.113.5" }),
        config({ trustProxy: true, trustProxyHops: 1 }),
      ),
    ).toBe("203.0.113.5");
    expect(clientAddress(context({ "x-real-ip": "[2001:db8::1]" }), trusted)).toBe("2001:db8::1");
    expect(clientAddress(context({ "x-forwarded-for": "bad", "x-real-ip": "bad" }), trusted)).toBe(
      "local",
    );
    expect(clientAddress(context({}), config())).toBe("local");
    expect(clientAddress(context({}), config({ trustProxy: true }))).toBe("local");
    const withSocket = (address: string | undefined): Context =>
      ({
        req: { header: () => undefined },
        env: { incoming: { socket: { remoteAddress: address } } },
      }) as unknown as Context;
    expect(clientAddress(withSocket("192.0.2.4"), config())).toBe("192.0.2.4");
    expect(clientAddress(withSocket(undefined), config())).toBe("local");
  });

  it("matches weak and comma-separated etags", () => {
    expect(etagMatches(undefined, '"abc"')).toBe(false);
    expect(etagMatches('"other", W/"abc"', '"abc"')).toBe(true);
    expect(etagMatches('"other"', '"abc"')).toBe(false);
  });
});

describe("limiter and error helpers", () => {
  it("handles failure windows, reset, expiry and bucket eviction", () => {
    let now = 1_000;
    const limiter = new TokenFailureLimiter({
      limit: 2,
      windowMs: 10_000,
      maxBuckets: 2,
      now: () => now,
    });
    expect(limiter.recordFailure("a")).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(limiter.recordFailure("a")).toMatchObject({ limited: false });
    expect(limiter.recordFailure("a")).toMatchObject({ limited: true });
    expect(limiter.size).toBe(1);
    limiter.recordFailure("b");
    limiter.recordFailure("c");
    expect(limiter.size).toBe(2);
    now += 20_000;
    expect(limiter.recordFailure("a")).toEqual({ limited: false, retryAfterSeconds: 0 });
    limiter.reset("a");
    expect(limiter.size).toBeLessThanOrEqual(2);
    expect(limiter.size).toBeGreaterThanOrEqual(0);

    const zeroBuckets = new TokenFailureLimiter({ maxBuckets: 0 });
    expect(zeroBuckets.recordFailure("a")).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(zeroBuckets.size).toBe(1);
  });

  it("sweeps expired and trims oldest rate-limit buckets", () => {
    let now = 1_000;
    const limiter = new RateLimiter({
      maxBuckets: 3,
      sweepIntervalMs: 100,
      trimRatio: 0.34,
      now: () => now,
    });
    expect(limiter.allow("a", 1, 50)).toBe(true);
    expect(limiter.allow("a", 1, 50)).toBe(false);
    expect(limiter.allow("b", 2, 50)).toBe(true);
    expect(limiter.allow("c", 2, 50)).toBe(true);
    expect(limiter.allow("d", 2, 50)).toBe(true);
    expect(limiter.size).toBe(2);
    now += 100;
    expect(limiter.allow("e", 2, 100)).toBe(true);
    now += 200;
    expect(limiter.allow("f", 2, 100)).toBe(true);
    expect(limiter.size).toBe(1);
  });

  it("formats validation messages and API error envelopes", () => {
    const empty = new z.ZodError([{ code: "custom", message: "bad", path: [] }]);
    expect(validationMessage(empty)).toContain("request: bad");
    expect(validationMessage(new z.ZodError([]))).toBe("Invalid request.");
    const fake = {
      get: () => undefined,
      json: (body: unknown, status: number) => ({ body, status }),
    } as unknown as Context;
    const response = apiError(fake, 400, "BAD_REQUEST", "Nope");
    expect(response).toEqual({
      body: { error: { code: "BAD_REQUEST", message: "Nope", requestId: undefined } },
      status: 400,
    });
  });
});
