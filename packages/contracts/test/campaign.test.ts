import { describe, expect, it } from "vitest";
import {
  campaignSettingsInputSchema,
  campaignSettingsUpdateSchema,
  campaignSummarySchema,
  isValidImageAllowedHost,
} from "../src/index.js";

describe("campaign image host settings contracts", () => {
  it("accepts partial settings updates and rejects an empty update", () => {
    expect(campaignSettingsUpdateSchema.parse({ allowAnyImageHost: true })).toEqual({
      allowAnyImageHost: true,
    });
    expect(campaignSettingsUpdateSchema.parse({ autoImagesEnabled: false })).toEqual({
      autoImagesEnabled: false,
    });
    expect(
      campaignSettingsUpdateSchema.parse({ autoImagesEnabled: true, allowAnyImageHost: false }),
    ).toEqual({ autoImagesEnabled: true, allowAnyImageHost: false });
    expect(() => campaignSettingsUpdateSchema.parse({})).toThrow(/at least one/i);
  });

  it("requires at least one setting on the service input", () => {
    expect(() => campaignSettingsInputSchema.parse({ campaign: "demo" })).toThrow(/at least one/i);
    expect(
      campaignSettingsInputSchema.parse({ campaign: "demo", allowAnyImageHost: true }),
    ).toEqual({ campaign: "demo", allowAnyImageHost: true });
    expect(campaignSettingsInputSchema.parse({ campaign: "demo", imageAllowedHosts: [] })).toEqual({
      campaign: "demo",
      imageAllowedHosts: [],
    });
  });

  it("validates and bounds per-campaign allowed image hosts", () => {
    expect(() => campaignSettingsUpdateSchema.parse({ imageAllowedHosts: [] })).not.toThrow();
    expect(
      campaignSettingsUpdateSchema.parse({
        imageAllowedHosts: [" CDN.Example.com ", "*.images.example.org"],
      }),
    ).toEqual({ imageAllowedHosts: ["CDN.Example.com", "*.images.example.org"] });

    for (const invalid of [
      "https://evil.example/x.png",
      "*",
      "foo..bar.test",
      ".leading.test",
      "leading.test.",
      "bad host",
      "",
      "a".repeat(254),
    ]) {
      expect(
        campaignSettingsUpdateSchema.safeParse({ imageAllowedHosts: [invalid] }).success,
        invalid,
      ).toBe(false);
      expect(isValidImageAllowedHost(invalid), invalid).toBe(false);
    }
    expect(isValidImageAllowedHost("*.example.com")).toBe(true);
    expect(isValidImageAllowedHost("cdn.example.com")).toBe(true);
    expect(
      campaignSettingsUpdateSchema.safeParse({
        imageAllowedHosts: Array.from({ length: 51 }, (_, index) => `host${index}.example.com`),
      }).success,
    ).toBe(false);
  });

  it("exposes allowAnyImageHost on campaign summaries", () => {
    const parsed = campaignSummarySchema.parse({
      id: "00000000-0000-4000-8000-000000000000",
      slug: "demo",
      name: "Demo",
      system: null,
      genre: null,
      tone: null,
      premise: null,
      worldYear: null,
      worldDateLabel: null,
      worldTimeOfDay: null,
      autoImagesEnabled: true,
      allowAnyImageHost: false,
      imageAllowedHosts: ["cdn.example.com"],
      lastPlayedAt: null,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(parsed.allowAnyImageHost).toBe(false);
    expect(parsed.imageAllowedHosts).toEqual(["cdn.example.com"]);
  });
});
