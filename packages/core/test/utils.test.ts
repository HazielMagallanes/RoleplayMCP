import { describe, expect, it } from "vitest";
import { slugify } from "@roleplay/contracts";
import { containsPattern, normalizeKey, previewText } from "../src/utils.js";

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
