import { describe, expect, it } from "vitest";
import {
  campaignSettingsInputSchema,
  campaignSettingsUpdateSchema,
  campaignSummarySchema,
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
      lastPlayedAt: null,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(parsed.allowAnyImageHost).toBe(false);
  });
});
