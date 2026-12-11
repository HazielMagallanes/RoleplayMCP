import type {
  CampaignOverview,
  CharacterSummary,
  EventRecord,
  FactionSummary,
  WorldSection,
} from "@roleplay/contracts";
import type { Database } from "../db/client.js";
import { resolveCampaign } from "../resolvers.js";
import {
  campaignCounts,
  getCampaignDetail,
  toCampaignDetail,
  type CampaignDetail,
} from "./campaigns.js";
import {
  getCharacterDetailsByIds,
  listCharacters,
  listKeyNpcs,
  type CharacterDetailView,
} from "./characters.js";
import { getLatestTurn, getRecentEvents } from "./events.js";
import { listFactionPage } from "./factions.js";
import { listWorldSectionsForCampaign } from "./world.js";

export interface CampaignContext {
  campaign: CampaignDetail;
  worldSections: WorldSection[];
  playerCharacters: CharacterDetailView[];
  keyNpcs: CharacterSummary[];
  factions: FactionSummary[];
  recentEvents: EventRecord[];
  latestTurn: EventRecord | null;
  counts: {
    characters: number;
    events: number;
    factions: number;
    items: number;
    skills: number;
  };
  truncated?: string[];
}

export interface ContextOptions {
  recentEvents?: number;
  includeFactions?: boolean;
  includePcs?: boolean;
  includeKeyNpcs?: boolean;
  includeLatestTurn?: boolean;
}

export async function getCampaignContext(
  db: Database,
  campaignRef?: string,
  defaultRef?: string,
  options: ContextOptions = {},
): Promise<CampaignContext> {
  const campaign = toCampaignDetail(await resolveCampaign(db, campaignRef, defaultRef));
  const truncated: string[] = [];
  const [sections, counts, recentEvents, latestTurn] = await Promise.all([
    listWorldSectionsForCampaign(db, campaign.id, 200, truncated),
    campaignCounts(db, campaign.id),
    getRecentEvents(db, campaign.id, options.recentEvents ?? 10, false),
    options.includeLatestTurn === false ? Promise.resolve(null) : getLatestTurn(db, campaign.id),
  ]);

  const pcsPage =
    options.includePcs === false
      ? { items: [] as CharacterSummary[] }
      : await listCharacters(db, { campaignId: campaign.id, role: "pc", limit: 20 }, defaultRef);
  const playerCharacters = await getCharacterDetailsByIds(
    db,
    campaign.id,
    pcsPage.items.map((pc) => pc.id),
    truncated,
  );

  let keyNpcs: CharacterSummary[] = [];
  if (options.includeKeyNpcs !== false) {
    keyNpcs = await listKeyNpcs(db, campaign.id, 10);
  }

  const factions =
    options.includeFactions === false
      ? []
      : (
          await listFactionPage(
            db,
            { campaignId: campaign.id, limit: 10, sort: "importance" },
            defaultRef,
          )
        ).items;

  return {
    campaign,
    worldSections: sections,
    playerCharacters,
    keyNpcs,
    factions,
    recentEvents,
    latestTurn,
    counts,
    ...(truncated.length > 0 ? { truncated } : {}),
  };
}

const OVERVIEW_SECTION_LIMIT = 3;
const OVERVIEW_PC_LIMIT = 20;

export async function getCampaignOverview(
  db: Database,
  campaignRef?: string,
  defaultRef?: string,
): Promise<CampaignOverview> {
  // The overview is a card-based home read model. Do not reuse
  // getCampaignContext here: that path loads full PC sheets and every world
  // section for agents, which is unnecessary payload for the UI.
  const campaign = await getCampaignDetail(db, campaignRef, defaultRef);
  const truncated: string[] = [];
  const [sections, counts, recentEvents, pcsPage] = await Promise.all([
    listWorldSectionsForCampaign(db, campaign.id, OVERVIEW_SECTION_LIMIT, truncated),
    campaignCounts(db, campaign.id),
    getRecentEvents(db, campaign.id, 4, false),
    listCharacters(
      db,
      { campaignId: campaign.id, role: "pc", limit: OVERVIEW_PC_LIMIT },
      defaultRef,
    ),
  ]);
  const [keyNpcs, factionsPage] = await Promise.all([
    listKeyNpcs(db, campaign.id, 10),
    listFactionPage(db, { campaignId: campaign.id, limit: 10, sort: "importance" }, defaultRef),
  ]);
  if (pcsPage.nextCursor) truncated.push("playerCharacters");

  return {
    campaign,
    sections,
    playerCharacters: pcsPage.items,
    keyNpcs,
    factions: factionsPage.items,
    recentEvents,
    counts,
    ...(truncated.length > 0 ? { truncated } : {}),
  };
}
