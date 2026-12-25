import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { getCookie } from "hono/cookie";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import type { AppConfig } from "@roleplay/core";
import type { TokenFailureLimiter } from "./auth-limit.js";

export function safeEqual(left: string, right: string): boolean {
  // Compare fixed-size digests so the comparison time does not reveal the
  // configured token length.
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export type TokenVerification =
  { ok: true } | { ok: false; limited: boolean; retryAfterSeconds: number };

export function verifyToken(
  c: Context,
  config: AppConfig,
  failures: TokenFailureLimiter,
): TokenVerification {
  if (!config.apiToken) return { ok: true };
  const header = c.req.header("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const bearer = match?.[1]?.trim() ?? "";
  const cookie = getCookie(c, "roleplay_session") ?? "";
  if (
    (bearer && safeEqual(bearer, config.apiToken)) ||
    (cookie && safeEqual(cookie, config.apiToken))
  ) {
    failures.reset(clientAddress(c, config));
    return { ok: true };
  }
  const failure = failures.recordFailure(clientAddress(c, config));
  return {
    ok: false,
    limited: failure.limited,
    retryAfterSeconds: failure.retryAfterSeconds,
  };
}

function hostnameFromHeader(host: string): string {
  try {
    return new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return "";
  }
}

function allowedHostnames(config: AppConfig): Set<string> {
  const allowed = new Set(["localhost", "127.0.0.1", "::1"]);
  if (config.webHost !== "0.0.0.0" && config.webHost !== "::") {
    allowed.add(config.webHost.toLowerCase());
  }
  for (const extra of config.allowedHosts ?? []) allowed.add(extra);
  return allowed;
}

export function isAllowedHost(host: string | undefined, config: AppConfig): boolean {
  // Browsers always send Host. Test clients using app.request may omit it.
  if (!host) return process.env.NODE_ENV === "test";
  const hostname = hostnameFromHeader(host);
  if (!hostname) return false;
  return allowedHostnames(config).has(hostname);
}

/**
 * Browser mutations must come from an allowlisted hostname. When explicit
 * `ROLEPLAY_ALLOWED_ORIGINS` entries exist they are matched exactly, including
 * scheme and port. Otherwise the origin port must match the request Host port
 * (or the protocol default), so a page on another local port cannot mutate.
 */
const TAURI_ORIGINS = new Set([
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

export function isTauriOrigin(origin: string): boolean {
  return TAURI_ORIGINS.has(origin.trim().toLowerCase().replace(/\/+$/, ""));
}

export function isAllowedOrigin(c: Context, config: AppConfig, desktop = false): boolean {
  const origin = c.req.header("origin");
  if (!origin) return true;
  if (desktop && isTauriOrigin(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (config.allowedOrigins && config.allowedOrigins.length > 0) {
      return config.allowedOrigins.includes(url.origin.toLowerCase());
    }
    const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!allowedHostnames(config).has(hostname)) return false;

    const host = c.req.header("host");
    if (!host) return process.env.NODE_ENV === "test";
    const hostPort = new URL(`http://${host}`).port;
    const defaultPort = url.protocol === "https:" ? "443" : "80";
    return (url.port || defaultPort) === (hostPort || defaultPort);
  } catch {
    return false;
  }
}

export function clientAddress(c: Context, config: AppConfig): string {
  if (config.trustProxy === true) {
    // The trusted proxy appends the peer address to any client-supplied
    // X-Forwarded-For. With one trusted hop the right-most entry is the real
    // client; a configurable hop count supports chained proxies.
    const forwarded = c.req.header("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded
        .split(",")
        .map((part) => part.trim().replace(/^\[|\]$/g, ""))
        .filter(Boolean);
      const hops = config.trustProxyHops ?? 1;
      const candidate = parts.at(-hops) ?? "";
      if (candidate.length <= 64 && isIP(candidate)) return candidate;
    }
    const real = (c.req.header("x-real-ip") ?? "").replace(/^\[|\]$/g, "");
    if (real.length <= 64 && isIP(real)) return real;
  }
  try {
    return getConnInfo(c).remote.address ?? "local";
  } catch {
    return "local";
  }
}

export function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map((value) => value.trim().replace(/^W\//, ""))
    .some((value) => value === etag);
}
