import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://roleplay:roleplay@127.0.0.1:55432/roleplay"),
  ROLEPLAY_MEDIA_DIR: z.string().min(1).default("./data/media"),
  ROLEPLAY_IMPORT_DIR: z.string().min(1).default("./data/imports"),
  ROLEPLAY_DEFAULT_CAMPAIGN: z.string().trim().optional(),
  ROLEPLAY_WEB_HOST: z.string().min(1).default("127.0.0.1"),
  ROLEPLAY_WEB_PORT: z.coerce.number().int().min(1).max(65535).default(4317),
  ROLEPLAY_API_TOKEN: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || undefined),
  ROLEPLAY_ALLOW_INSECURE_WILDCARD: z.enum(["true", "false"]).default("false"),
  ROLEPLAY_ALLOWED_HOSTS: z.string().optional(),
  ROLEPLAY_ALLOWED_ORIGINS: z.string().optional(),
  ROLEPLAY_IMAGE_ALLOWED_HOSTS: z.string().optional(),
  ROLEPLAY_TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  ROLEPLAY_TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(10).default(1),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type AppConfig = {
  databaseUrl: string;
  mediaDir: string;
  importDir: string;
  defaultCampaign?: string;
  webHost: string;
  webPort: number;
  apiToken?: string;
  allowInsecureWildcard?: boolean;
  allowedHosts?: string[];
  allowedOrigins?: string[];
  imageAllowedHosts?: string[];
  trustProxy?: boolean;
  trustProxyHops?: number;
  logLevel: string;
};

function findProjectRoot(start: string): string {
  let current = resolve(start);
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(resolve(current, "pnpm-workspace.yaml"))) return current;
    const parent = resolve(current, "..");
    if (parent === current) break;
    current = parent;
  }
  return resolve(start);
}

export function loadEnvFiles(cwd = process.cwd()): void {
  const root = findProjectRoot(cwd);
  const candidates = [
    resolve(cwd, ".env"),
    resolve(root, ".env"),
    resolve(cwd, "../../.env"),
    resolve(cwd, "../../../.env"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
  }
}

function normalizeAllowedHost(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    return new URL(`http://${trimmed}`).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    throw new Error(`Invalid ROLEPLAY_ALLOWED_HOSTS entry: ${value}`);
  }
}

function normalizeAllowedOrigin(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("only http/https origins are allowed");
    }
    return url.origin.toLowerCase();
  } catch (error) {
    throw new Error(`Invalid ROLEPLAY_ALLOWED_ORIGINS entry "${value}": ${String(error)}`, {
      cause: error,
    });
  }
}

function normalizeImageAllowedHost(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return "";
  if (!/^(?:\*\.)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(trimmed)) {
    throw new Error(`Invalid ROLEPLAY_IMAGE_ALLOWED_HOSTS entry: ${value}`);
  }
  // Reject bare wildcard and malformed dotted labels early.
  const hostPart = trimmed.startsWith("*.") ? trimmed.slice(2) : trimmed;
  if (!hostPart || hostPart.startsWith(".") || hostPart.endsWith(".") || hostPart.includes("..")) {
    throw new Error(`Invalid ROLEPLAY_IMAGE_ALLOWED_HOSTS entry: ${value}`);
  }
  return trimmed;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const WILDCARD_HOSTS = new Set(["0.0.0.0", "::"]);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(env);
  const projectRoot = findProjectRoot(process.cwd());
  const config: AppConfig = {
    databaseUrl: parsed.DATABASE_URL,
    mediaDir: resolve(projectRoot, parsed.ROLEPLAY_MEDIA_DIR),
    importDir: resolve(projectRoot, parsed.ROLEPLAY_IMPORT_DIR),
    webHost: parsed.ROLEPLAY_WEB_HOST,
    webPort: parsed.ROLEPLAY_WEB_PORT,
    imageAllowedHosts: [],
    trustProxyHops: parsed.ROLEPLAY_TRUST_PROXY_HOPS,
    logLevel: parsed.LOG_LEVEL,
  };
  if (parsed.ROLEPLAY_DEFAULT_CAMPAIGN) config.defaultCampaign = parsed.ROLEPLAY_DEFAULT_CAMPAIGN;
  if (parsed.ROLEPLAY_API_TOKEN) {
    if (parsed.ROLEPLAY_API_TOKEN.length < 32) {
      throw new Error(
        "ROLEPLAY_API_TOKEN must be at least 32 characters. Use a generated 128-bit (or stronger) random token.",
      );
    }
    config.apiToken = parsed.ROLEPLAY_API_TOKEN;
  }
  if (parsed.ROLEPLAY_ALLOW_INSECURE_WILDCARD === "true") config.allowInsecureWildcard = true;
  if (parsed.ROLEPLAY_ALLOWED_HOSTS) {
    config.allowedHosts = parsed.ROLEPLAY_ALLOWED_HOSTS.split(",")
      .map(normalizeAllowedHost)
      .filter(Boolean);
  }
  if (parsed.ROLEPLAY_ALLOWED_ORIGINS) {
    config.allowedOrigins = parsed.ROLEPLAY_ALLOWED_ORIGINS.split(",")
      .map(normalizeAllowedOrigin)
      .filter(Boolean);
  }
  if (parsed.ROLEPLAY_IMAGE_ALLOWED_HOSTS) {
    config.imageAllowedHosts = parsed.ROLEPLAY_IMAGE_ALLOWED_HOSTS.split(",")
      .map(normalizeImageAllowedHost)
      .filter(Boolean);
  }
  const normalizedHost = config.webHost.replace(/^\[|\]$/g, "").toLowerCase();
  const isWildcard = WILDCARD_HOSTS.has(normalizedHost);
  const isLoopback = LOOPBACK_HOSTS.has(normalizedHost);
  if (!config.apiToken && isWildcard && !config.allowInsecureWildcard) {
    throw new Error(
      "ROLEPLAY_API_TOKEN is required when binding a wildcard address; set ROLEPLAY_ALLOW_INSECURE_WILDCARD=true only when the port is published on loopback (for example by Compose).",
    );
  }
  if (!config.apiToken && !isWildcard && !isLoopback) {
    throw new Error(
      "ROLEPLAY_API_TOKEN is required when ROLEPLAY_WEB_HOST is a specific non-loopback address.",
    );
  }
  if (parsed.ROLEPLAY_TRUST_PROXY === "true") config.trustProxy = true;
  return config;
}
