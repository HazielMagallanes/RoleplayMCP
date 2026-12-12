import { describe, expect, it } from "vitest";
import { slugify } from "@roleplay/contracts";
import { normalizeKey } from "../src/utils.js";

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
