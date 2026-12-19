import type { CampaignCreateInput, CharacterCreateInput } from "@roleplay/contracts";
import { createCampaign, createCharacter, type Database } from "@roleplay/core";

export async function campaignFixture(db: Database, overrides: Partial<CampaignCreateInput> = {}) {
  return createCampaign(db, {
    name: "Suite Crown",
    genre: "Dark fantasy",
    premise: "A campaign created by the shared test harness.",
    worldDateLabel: "First Frost",
    worldYear: 12,
    ...overrides,
  });
}

export async function campaignWithPlayerFixture(
  db: Database,
  overrides: {
    campaign?: Partial<CampaignCreateInput>;
    player?: Partial<CharacterCreateInput>;
  } = {},
) {
  const campaign = await campaignFixture(db, overrides.campaign);
  const pc = await createCharacter(db, {
    campaign: campaign.id,
    name: "Kael",
    role: "pc",
    summary: "A player character used by the suite.",
    ...overrides.player,
  });
  return { campaign, pc };
}
