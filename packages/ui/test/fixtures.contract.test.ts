import { describe, expect, it } from "vitest";
import {
  campaignDetailSchema,
  campaignOverviewSchema,
  campaignShellSchema,
  characterDetailSchema,
  eventSchema,
  factionDetailSchema,
  itemViewSchema,
  skillViewSchema,
  worldSectionSchema,
} from "@roleplay/contracts";
import type { z } from "zod";
import {
  campaignDetail,
  campaignOverview,
  campaignShell,
  characterDetail,
  event,
  factionDetail,
  item,
  skill,
  worldSection,
} from "./fixtures";

function expectSchema<T>(schema: z.ZodType<T>, value: unknown, label: string): void {
  const parsed = schema.safeParse(value);
  expect(parsed.success, `${label}: ${parsed.success ? "" : parsed.error.message}`).toBe(true);
}

describe("UI test fixtures", () => {
  it("satisfy the same runtime contracts used by the API client", () => {
    expectSchema(campaignDetailSchema, campaignDetail, "campaignDetail");
    expectSchema(campaignShellSchema, campaignShell, "campaignShell");
    expectSchema(campaignOverviewSchema, campaignOverview, "campaignOverview");
    expectSchema(characterDetailSchema, characterDetail, "characterDetail");
    expectSchema(factionDetailSchema, factionDetail, "factionDetail");
    expectSchema(eventSchema, event, "event");
    expectSchema(itemViewSchema, item, "item");
    expectSchema(skillViewSchema, skill, "skill");
    expectSchema(worldSectionSchema, worldSection, "worldSection");
  });
});
