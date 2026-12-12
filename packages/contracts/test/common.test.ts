import { describe, expect, it } from "vitest";
import { slugSchema, slugify, textSchema } from "../src/index.js";

describe("slugify", () => {
  it("normalizes unicode, separators and case", () => {
    expect(slugify("  --Héllo, Wörld!!  ")).toBe("hello-world");
  });

  it("returns an empty string when no usable characters remain", () => {
    expect(slugify("---")).toBe("");
    expect(slugify("!!!")).toBe("");
  });

  it("caps the result at 80 characters", () => {
    expect(slugify("a".repeat(200))).toBe("a".repeat(80));
  });

  it("does not leave a trailing hyphen when truncating", () => {
    expect(slugify("a".repeat(79) + "-b")).toBe("a".repeat(79));
  });

  it("handles long separator runs without excessive work", () => {
    expect(slugify("-".repeat(100_000))).toBe("");
    expect(slugify("!".repeat(100_000))).toBe("");
  }, 2_000);

  it("always produces a schema-valid slug when non-empty", () => {
    const inputs = [
      "The Ashen Crown",
      "  --Héllo, Wörld!!  ",
      "a".repeat(200),
      "a".repeat(79) + "-b",
      "-" + "a".repeat(100),
      "a-".repeat(100),
      "東京",
      "",
    ];
    for (const input of inputs) {
      const slug = slugify(input);
      if (slug.length > 0) expect(slugSchema.safeParse(slug).success).toBe(true);
    }
  });
});

describe("text updates", () => {
  it("accepts null so update payloads can clear long text", () => {
    expect(textSchema.safeParse(null).success).toBe(true);
    expect(textSchema.safeParse(undefined).success).toBe(true);
    expect(textSchema.safeParse("Azotea").success).toBe(true);
  });
});
