import { describe, expect, it } from "vitest";
import { slugify } from "@roleplay/contracts";
import {
  assertNever,
  containsPattern,
  decodeKeysetCursor,
  decodeTimestampCursor,
  deriveTitleFromSummary,
  encodeKeysetCursor,
  normalizeKey,
  previewText,
  slugForCampaign,
  toIso,
} from "../src/utils.js";

describe("normalizeKey", () => {
  it("matches the shared slug rules", () => {
    for (const input of [
      "  --Héllo, Wörld!!  ",
      "The Ashen Crown",
      "a".repeat(200),
      "a".repeat(79) + "-b",
      "-" + "a".repeat(100),
    ]) {
      expect(normalizeKey(input)).toBe(slugify(input));
    }
  });

  it("does not leave a trailing hyphen when truncating", () => {
    expect(normalizeKey("a".repeat(79) + "-b")).toBe("a".repeat(79));
  });

  it("handles long separator runs", () => {
    expect(normalizeKey("-".repeat(100_000))).toBe("");
  });
});

describe("containsPattern", () => {
  it("escapes LIKE metacharacters", () => {
    expect(containsPattern("50%_off\\sale")).toBe("%50\\%\\_off\\\\sale%");
  });
});

describe("previewText", () => {
  it("leaves short and null text alone and marks long text", () => {
    expect(previewText(null, 10)).toBeNull();
    expect(previewText("short", 10)).toBe("short");
    expect(previewText("a".repeat(20), 10)).toBe(`${"a".repeat(9)}…`);
  });
});

describe("utility edge validation", () => {
  it("handles string timestamps and title fallbacks", () => {
    expect(toIso("2026-01-02T03:04:05.000Z")).toBe("2026-01-02T03:04:05.000Z");
    expect(toIso(new Date("2026-01-02T03:04:05.000Z"))).toBe("2026-01-02T03:04:05.000Z");
    expect(toIso(null)).toBeNull();
    expect(toIso(undefined)).toBeNull();
    expect(deriveTitleFromSummary("")).toBe("Turn");
    expect(deriveTitleFromSummary("A".repeat(200)).length).toBe(120);
  });

  it("rejects malformed cursor payloads with invalid ids, names or dates", () => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const id = "00000000-0000-4000-8000-000000000001";
    expect(decodeKeysetCursor(encode({ name: "a".repeat(201), id }))).toBeNull();
    expect(decodeKeysetCursor(encode({ name: "Kael", id: "not-a-uuid" }))).toBeNull();
    expect(decodeKeysetCursor(encode({ name: "Kael", id }))).toEqual({ name: "Kael", id });
    expect(
      decodeTimestampCursor(encode({ createdAt: "2026-01-01T00:00:00.000Z", id: "bad" })),
    ).toBeNull();
    expect(decodeTimestampCursor(encode({ createdAt: "not-a-date", id }))).toBeNull();
    expect(decodeTimestampCursor(encode({ createdAt: "2026-01-01T00:00:00.000Z", id }))).toEqual({
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      id,
    });
    expect(decodeKeysetCursor(encodeKeysetCursor({ name: "Kael", id }))).toEqual({
      name: "Kael",
      id,
    });
  });

  it("throws from the exhaustiveness guard and falls back for empty slugs", () => {
    expect(() => assertNever("unexpected" as never)).toThrow(/Unhandled discriminated union/);
    expect(slugForCampaign("!!!")).toBe("campaign");
    expect(slugForCampaign("The Ashen Crown")).toBe("the-ashen-crown");
  });
});
