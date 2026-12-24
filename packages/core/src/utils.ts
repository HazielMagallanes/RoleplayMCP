import { slugify } from "@roleplay/contracts";

export function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function normalizeKey(value: string): string {
  return slugify(value);
}

/** Build a case-insensitive contains pattern with LIKE metacharacters escaped. */
export function containsPattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

/** Shorten a nullable text field for bounded read models. */
export function previewText(value: string, maxChars: number): string;
export function previewText(value: string | null, maxChars: number): string | null;
export function previewText(value: string | null, maxChars: number): string | null {
  if (value === null || value.length <= maxChars) return value;
  return `${value.slice(0, Math.max(0, maxChars - 1))}…`;
}

export function deriveTitleFromSummary(summary: string): string {
  const firstLine = summary.split(/\r?\n/, 1)[0]!.trim();
  if (firstLine.length <= 120) return firstLine || "Turn";
  return `${firstLine.slice(0, 117)}...`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Compile-time exhaustiveness guard for discriminated unions. */
export function assertNever(value: never): never {
  throw new Error(`Unhandled discriminated union member: ${JSON.stringify(value)}`);
}

export function masteryRank(mastery: number): string {
  if (mastery <= 0) return "Untrained";
  if (mastery <= 25) return "Novice";
  if (mastery <= 50) return "Apprentice";
  if (mastery <= 75) return "Adept";
  if (mastery <= 90) return "Expert";
  return "Master";
}

export interface KeysetCursor {
  name: string;
  id: string;
}

export interface TimestampCursor {
  createdAt: Date;
  id: string;
}

export function encodeKeysetCursor(row: { name: string; id: string }): string {
  return Buffer.from(JSON.stringify({ name: row.name, id: row.id }), "utf8").toString("base64url");
}

export function decodeKeysetCursor(cursor: string): KeysetCursor | null {
  if (cursor.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      name?: unknown;
      id?: unknown;
    };
    if (typeof parsed.name !== "string" || typeof parsed.id !== "string") return null;
    if (parsed.name.length > 200 || !isUuid(parsed.id)) return null;
    return { name: parsed.name, id: parsed.id };
  } catch {
    return null;
  }
}

export function encodeTimestampCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(
    JSON.stringify({ createdAt: row.createdAt.toISOString(), id: row.id }),
    "utf8",
  ).toString("base64url");
}

export function decodeTimestampCursor(cursor: string): TimestampCursor | null {
  if (cursor.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      createdAt?: unknown;
      id?: unknown;
    };
    if (typeof parsed.createdAt !== "string" || typeof parsed.id !== "string") return null;
    if (!isUuid(parsed.id)) return null;
    const createdAt = new Date(parsed.createdAt);
    if (Number.isNaN(createdAt.getTime())) return null;
    return { createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Slice a bounded read and record the collection name when rows were dropped.
 * Callers query with `limit + 1` so truncation is observable.
 */
export function capRows<T>(rows: T[], limit: number, collection: string, truncated: string[]): T[] {
  if (rows.length <= limit) return rows;
  truncated.push(collection);
  return rows.slice(0, limit);
}

/** PostgreSQL unique-violation, including Drizzle's wrapped cause. */
export function isUniqueViolation(error: unknown): boolean {
  const candidates = [error, (error as { cause?: unknown } | undefined)?.cause];
  return candidates.some(
    (candidate) =>
      typeof candidate === "object" &&
      candidate !== null &&
      (candidate as { code?: unknown }).code === "23505",
  );
}

/** PostgreSQL lock timeout (55P03) or statement timeout (57014). */
export function isDatabaseBusy(error: unknown): boolean {
  const candidates = [error, (error as { cause?: unknown } | undefined)?.cause];
  return candidates.some((candidate) => {
    if (typeof candidate !== "object" || candidate === null) return false;
    const code = (candidate as { code?: unknown }).code;
    return code === "55P03" || code === "57014";
  });
}

export function slugForCampaign(name: string, fallback = "campaign"): string {
  return slugify(name) || fallback;
}
