import { describe, expect, it } from "vitest";
import { extractOgImageFromHtml } from "../src/media/download.js";

describe("Open Graph image extraction", () => {
  it("finds a standard og:image tag", () => {
    const html = `<html><head><meta property="og:image" content="https://cdn.example/a.png"></head></html>`;
    expect(extractOgImageFromHtml(html)).toBe("https://cdn.example/a.png");
  });

  it("finds content before property", () => {
    const html = `<meta content="https://cdn.example/a.png" property="og:image">`;
    expect(extractOgImageFromHtml(html)).toBe("https://cdn.example/a.png");
  });

  it("supports name, twitter:image and single quotes", () => {
    const html = `<meta name='twitter:image' content='https://cdn.example/b.png'>`;
    expect(extractOgImageFromHtml(html)).toBe("https://cdn.example/b.png");
  });

  it("is case-insensitive for tags and attribute values", () => {
    const html = `<META PROPERTY="OG:IMAGE" CONTENT="https://cdn.example/c.png">`;
    expect(extractOgImageFromHtml(html)).toBe("https://cdn.example/c.png");
  });

  it("ignores non-image metadata and returns the first image", () => {
    const html = [
      `<meta property="og:title" content="not an image">`,
      `<meta property="og:image" content="https://cdn.example/one.png">`,
      `<meta property="og:image" content="https://cdn.example/two.png">`,
    ].join("");
    expect(extractOgImageFromHtml(html)).toBe("https://cdn.example/one.png");
  });

  it("returns undefined when no image metadata exists", () => {
    expect(extractOgImageFromHtml("<html><body>no metadata</body></html>")).toBeUndefined();
    expect(extractOgImageFromHtml("")).toBeUndefined();
  });

  it("does not backtrack quadratically on a hostile 1 MB body", () => {
    const hostile = "<meta".repeat(200_000);
    const started = performance.now();
    expect(extractOgImageFromHtml(hostile)).toBeUndefined();
    // The old whole-document regexes take ~190 seconds at this size. A linear
    // scanner is well under this bound even on a slow CI runner.
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("bounds tag length and meta-tag count", () => {
    const oversizedTag = `<meta property="og:image" content="${"a".repeat(10_000)}">`;
    expect(extractOgImageFromHtml(oversizedTag)).toBeUndefined();
    const manyTags =
      "<meta>".repeat(600) + `<meta property="og:image" content="https://cdn.example/x.png">`;
    expect(extractOgImageFromHtml(manyTags)).toBeUndefined();
  });
});
