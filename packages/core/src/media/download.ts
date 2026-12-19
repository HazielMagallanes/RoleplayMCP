import { lookup } from "node:dns/promises";
import type { IncomingHttpHeaders } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 12_000;
const DEFAULT_TOTAL_TIMEOUT_MS = 20_000;

function remainingMs(deadlineAt: number): number {
  return deadlineAt - Date.now();
}

function withDeadline<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  if (timeoutMs <= 0) return Promise.reject(new Error(message));
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function isPublicAddress(address: string): boolean {
  try {
    let parsed: ipaddr.IPv4 | ipaddr.IPv6 = ipaddr.parse(address);
    if (parsed.kind() === "ipv6") {
      const ipv6 = parsed as ipaddr.IPv6;
      if (ipv6.isIPv4MappedAddress()) parsed = ipv6.toIPv4Address();
    }
    // Allowlist rather than blacklist: only globally routable unicast
    // addresses may be fetched. New special-purpose ranges fail closed.
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

interface ResolvedTarget {
  url: URL;
  address: string;
  family: 4 | 6;
}

function parseImageUrl(value: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new Error("Image URL is not a valid URL.");
  }
}

async function resolvePublicHttpsUrl(value: string, deadlineAt?: number): Promise<ResolvedTarget> {
  const url = parseImageUrl(value);
  if (url.protocol !== "https:") throw new Error("Only https image URLs are allowed.");
  if (url.username || url.password) throw new Error("Image URL must not contain credentials.");

  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new Error("Image URL points to a private host.");
  }

  if (isIP(hostname)) {
    if (!isPublicAddress(hostname)) {
      throw new Error("Image URL points to a private address.");
    }
    return { url, address: hostname, family: isIP(hostname) === 6 ? 6 : 4 };
  }

  const remaining = deadlineAt === undefined ? Infinity : remainingMs(deadlineAt);
  if (remaining <= 0) throw new Error("Image request timed out.");
  const addresses = await withDeadline(
    lookup(hostname, { all: true, verbatim: true }),
    remaining,
    "Image request timed out.",
  );
  if (addresses.length === 0) throw new Error("Image host could not be resolved.");
  const publicAddresses = addresses.filter((entry) => isPublicAddress(entry.address));
  if (publicAddresses.length === 0) {
    throw new Error("Image host resolves only to private addresses.");
  }
  const chosen = publicAddresses[0]!;
  return {
    url,
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

function isHostAllowed(hostname: string, allowed: string[] | undefined): boolean {
  if (!allowed || allowed.length === 0) return false;
  const host = hostname.toLowerCase();
  return allowed.some((entry) =>
    entry.startsWith("*.")
      ? host === entry.slice(2) || host.endsWith(entry.slice(1))
      : host === entry,
  );
}

function assertAllowedHost(url: URL, allowed: string[] | undefined): void {
  if (!allowed) return;
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!isHostAllowed(hostname, allowed)) {
    throw new Error(`Image host "${hostname}" is not allowed.`);
  }
}

interface RawResponse {
  statusCode: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

function requestTarget(
  target: ResolvedTarget,
  maxBytes: number,
  contentTypePrefix: string | undefined,
  deadlineAt: number,
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const timeoutMs = remainingMs(deadlineAt);
    if (timeoutMs <= 0) {
      reject(new Error("Image request timed out."));
      return;
    }
    let settled = false;
    const deadlineRef: { timer?: NodeJS.Timeout } = {};
    const rejectOnce = (error: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineRef.timer);
      reject(error);
    };
    const resolveOnce = (response: RawResponse): void => {
      if (settled) return;
      settled = true;
      clearTimeout(deadlineRef.timer);
      resolve(response);
    };

    const pinnedLookup: NonNullable<RequestOptions["lookup"]> = (_hostname, options, callback) => {
      if (options.all) {
        callback(null, [{ address: target.address, family: target.family }]);
      } else {
        callback(null, target.address, target.family);
      }
    };

    const request = httpsRequest(
      target.url,
      {
        method: "GET",
        lookup: pinnedLookup,
        servername: target.url.hostname.replace(/^\[|\]$/g, ""),
        timeout: Math.min(TIMEOUT_MS, timeoutMs),
        headers: {
          "user-agent": "RoleplayMCP/0.1 (+local campaign art fetch)",
          accept: contentTypePrefix ?? "image/*,*/*;q=0.8",
          "accept-encoding": "identity",
        },
      },
      (response) => {
        const statusCode = response.statusCode ?? 0;
        if (remainingMs(deadlineAt) <= 0) {
          response.resume();
          rejectOnce(new Error("Image request timed out."));
          return;
        }
        if (statusCode >= 300 && statusCode < 400) {
          response.resume();
          resolveOnce({ statusCode, headers: response.headers, body: Buffer.alloc(0) });
          return;
        }
        if (statusCode < 200 || statusCode >= 300) {
          response.resume();
          rejectOnce(new Error(`Image request failed with HTTP ${statusCode}.`));
          return;
        }
        if (contentTypePrefix) {
          const contentType = String(response.headers["content-type"] ?? "");
          if (!contentType.toLowerCase().startsWith(contentTypePrefix)) {
            response.resume();
            rejectOnce(
              new Error(
                `Expected ${contentTypePrefix} content, received ${contentType || "unknown"}.`,
              ),
            );
            return;
          }
        }
        const declaredLength = Number(response.headers["content-length"] ?? 0);
        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
          response.resume();
          rejectOnce(new Error("Image is too large."));
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        response.on("data", (chunk: Buffer) => {
          if (remainingMs(deadlineAt) <= 0) {
            response.destroy(new Error("Image request timed out."));
            rejectOnce(new Error("Image request timed out."));
            return;
          }
          total += chunk.byteLength;
          if (total > maxBytes) {
            response.destroy(new Error("Image is too large."));
            rejectOnce(new Error("Image is too large."));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (remainingMs(deadlineAt) <= 0) {
            rejectOnce(new Error("Image request timed out."));
            return;
          }
          resolveOnce({ statusCode, headers: response.headers, body: Buffer.concat(chunks) });
        });
        response.on("error", (error) => rejectOnce(error));
      },
    );
    deadlineRef.timer = setTimeout(() => {
      if (settled) return;
      request.destroy(new Error("Image request timed out."));
      rejectOnce(new Error("Image request timed out."));
    }, timeoutMs);
    deadlineRef.timer.unref?.();
    request.on("timeout", () => {
      request.destroy(new Error("Image request timed out."));
    });
    request.on("error", (error) => rejectOnce(error));
    request.end();
  });
}

async function fetchBuffer(
  initialUrl: string,
  maxBytes: number,
  contentTypePrefix: string | undefined,
  totalTimeoutMs: number,
  allowedHosts?: string[],
): Promise<Buffer> {
  const deadlineAt = Date.now() + totalTimeoutMs;
  let current = initialUrl;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    if (remainingMs(deadlineAt) <= 0) throw new Error("Image request timed out.");
    assertAllowedHost(parseImageUrl(current), allowedHosts);
    const target = await resolvePublicHttpsUrl(current, deadlineAt);
    const response = await requestTarget(target, maxBytes, contentTypePrefix, deadlineAt);
    if (response.statusCode >= 300 && response.statusCode < 400) {
      const location = response.headers.location;
      if (!location) throw new Error("Image redirect did not include a location.");
      try {
        current = new URL(location, current).toString();
      } catch {
        throw new Error("Image redirect location is not a valid URL.");
      }
      continue;
    }
    return response.body;
  }
  throw new Error("Too many image redirects.");
}

export interface ImageDownloadOptions {
  /** Total wall-clock budget for DNS, redirects and body transfer. */
  totalTimeoutMs?: number;
  /**
   * Exact hostnames (or `*.example.com`) allowed for this fetch and redirects.
   * Undefined skips the hostname allowlist (only for an explicit campaign
   * opt-out); the public-HTTPS, credential and private-address guards still apply.
   */
  allowedHosts?: string[];
}

export async function downloadImage(
  imageUrl: string,
  options: ImageDownloadOptions = {},
): Promise<Buffer> {
  const buffer = await fetchBuffer(
    imageUrl,
    MAX_BYTES,
    "image/",
    options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS,
    options.allowedHosts,
  );
  if (buffer.byteLength === 0) throw new Error("Image response was empty.");
  return buffer;
}

const MAX_META_TAGS = 512;
const MAX_META_TAG_LENGTH = 8_192;
const MAX_OG_IMAGE_URL_LENGTH = 4_096;

const PROPERTY_ATTRIBUTE = /(?:^|\s)property\s*=\s*(["'])([^"']*)\1/i;
const NAME_ATTRIBUTE = /(?:^|\s)name\s*=\s*(["'])([^"']*)\1/i;
const CONTENT_ATTRIBUTE = /(?:^|\s)content\s*=\s*(["'])([^"']*)\1/i;
const OG_IMAGE_KEY = /^(?:og:image|twitter:image)$/i;

function asciiLower(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

function indexOfAsciiIgnoreCase(haystack: string, needle: string, from: number): number {
  const last = haystack.length - needle.length;
  for (let index = from; index <= last; index += 1) {
    let matched = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (asciiLower(haystack.charCodeAt(index + offset)) !== needle.charCodeAt(offset)) {
        matched = false;
        break;
      }
    }
    if (matched) return index;
  }
  return -1;
}

function readAttribute(pattern: RegExp, tag: string): string | undefined {
  return pattern.exec(tag)?.[2];
}

/**
 * Extract the first Open Graph / Twitter image URL with a single linear pass
 * over the bounded page body. Do not replace this with a whole-document regex:
 * nested greedy attribute matching is quadratic on hostile input.
 */
export function extractOgImageFromHtml(html: string): string | undefined {
  let cursor = 0;
  for (let seen = 0; seen < MAX_META_TAGS; seen += 1) {
    const start = indexOfAsciiIgnoreCase(html, "<meta", cursor);
    if (start === -1) return undefined;
    const end = html.indexOf(">", start + 5);
    if (end === -1) return undefined;
    const tag = html.slice(start, Math.min(end + 1, start + MAX_META_TAG_LENGTH));
    cursor = end + 1;

    const property = readAttribute(PROPERTY_ATTRIBUTE, tag);
    const name = readAttribute(NAME_ATTRIBUTE, tag);
    const key = [property, name].find((value) => value !== undefined && OG_IMAGE_KEY.test(value));
    if (!key) continue;
    const content = readAttribute(CONTENT_ATTRIBUTE, tag);
    if (!content || content.length > MAX_OG_IMAGE_URL_LENGTH) continue;
    return content;
  }
  return undefined;
}

export async function extractImageFromPage(
  pageUrl: string,
  options: ImageDownloadOptions = {},
): Promise<string> {
  const totalTimeoutMs = options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
  const target = await resolvePublicHttpsUrl(pageUrl, Date.now() + totalTimeoutMs);
  const html = (
    await fetchBuffer(
      target.url.toString(),
      1_000_000,
      "text/html",
      totalTimeoutMs,
      options.allowedHosts,
    )
  ).toString("utf8");
  const image = extractOgImageFromHtml(html);
  if (!image) throw new Error("The page does not expose an Open Graph or Twitter image.");
  return new URL(image, target.url).toString();
}

export const imageDownloadInternals = {
  isPublicAddress,
  resolvePublicHttpsUrl,
};
