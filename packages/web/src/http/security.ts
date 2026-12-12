import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { getCookie } from "hono/cookie";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import type { AppConfig } from "@roleplay/core";

export function safeEqual(left: string, right: string): boolean {
  // Compare fixed-size digests so the comparison time does not reveal the
  // configured token length.
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export function checkToken(c: Context, config: AppConfig): boolean {
  if (!config.apiToken) return true;
  const header = c.req.header("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const bearer = match?.[1]?.trim() ?? "";
  if (bearer && safeEqual(bearer, config.apiToken)) return true;
  const cookie = getCookie(c, "roleplay_session") ?? "";
  return cookie.length > 0 && safeEqual(cookie, config.apiToken);
}

function hostnameFromHeader(host: string | undefined): string {
  if (!host) return "";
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
export function isAllowedOrigin(c: Context, config: AppConfig): boolean {
  const origin = c.req.header("origin");
  if (!origin) return true;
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
    const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
    const candidate = (forwarded || c.req.header("x-real-ip") || "").replace(/^\[|\]$/g, "");
    if (candidate.length <= 64 && isIP(candidate)) return candidate;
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
