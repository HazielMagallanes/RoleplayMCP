import { describe, expect, it } from "vitest";
import { imageAttachInputSchema } from "../src/index.js";

describe("image attach input", () => {
  it("accepts one https image source with attribution", () => {
    const parsed = imageAttachInputSchema.parse({
      entityType: "character",
      entity: "Mira",
      imageUrl: "https://example.com/mira.png",
      sourceUrl: "https://example.com/mira",
      credit: "Example",
    });
    expect(parsed.imageUrl).toBe("https://example.com/mira.png");
  });

  it("rejects insecure image URLs and javascript attribution", () => {
    expect(() =>
      imageAttachInputSchema.parse({
        entityType: "character",
        entity: "Mira",
        imageUrl: "http://example.com/mira.png",
      }),
    ).toThrow();
    expect(() =>
      imageAttachInputSchema.parse({
        entityType: "character",
        entity: "Mira",
        imagePath: "mira.png",
        sourceUrl: "javascript:alert(1)",
      }),
    ).toThrow();
  });

  it("requires exactly one image source", () => {
    expect(() =>
      imageAttachInputSchema.parse({
        entityType: "faction",
        entity: "Guild",
        imageUrl: "https://example.com/a.png",
        imagePath: "a.png",
      }),
    ).toThrow();
  });
});
