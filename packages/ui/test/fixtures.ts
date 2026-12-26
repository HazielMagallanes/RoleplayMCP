import { DEFAULT_THEME } from "@roleplay/contracts";
import type {
  CampaignDetail,
  CampaignOverview,
  CampaignShell,
  CampaignSummary,
  CharacterDetail,
  CharacterSummary,
  EventRecord,
  FactionDetail,
  FactionSummary,
  ItemView,
  SkillView,
  WorldSection,
} from "@/lib/types";

const updatedAt = "2026-12-12T15:00:00.000Z";
const imageAttribution = {
  origin: "agent_search" as const,
  sourceUrl: "https://example.com/source",
  sourcePage: null,
  credit: "Example Artist",
};

export const campaignSummary: CampaignSummary = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "demo",
  name: "Demo Crown",
  system: "D&D",
  genre: "Dark fantasy",
  tone: "Melancholic",
  premise: "A drowned kingdom.",
  worldYear: 342,
  worldDateLabel: "12th of Frostfall",
  worldTimeOfDay: "night",
  autoImagesEnabled: true,
  allowAnyImageHost: false,
  imageAllowedHosts: [],
  lastPlayedAt: updatedAt,
  updatedAt,
};

export const campaignDetail: CampaignDetail = {
  ...campaignSummary,
  theme: DEFAULT_THEME,
  description: "A campaign description.",
  storySoFar: "The story so far.",
};

export const campaignShell: CampaignShell = {
  ...campaignSummary,
  theme: DEFAULT_THEME,
};

export const characterSummary: CharacterSummary = {
  id: "00000000-0000-4000-8000-000000000002",
  campaignId: campaignSummary.id,
  name: "Kael",
  role: "pc",
  status: "alive",
  summary: "A disgraced oathbreaker.",
  aliases: ["The Quiet"],
  tags: ["oathbreaker"],
  importance: 5,
  imageUrl: "/media/00000000-0000-4000-8000-000000000002/card",
  placeholder: "none",
  relationship: null,
  updatedAt,
};

export const npcSummary: CharacterSummary = {
  ...characterSummary,
  id: "00000000-0000-4000-8000-000000000003",
  name: "Mira Voss",
  role: "npc",
  summary: "A smuggler captain.",
  aliases: [],
  tags: ["smuggler"],
  importance: 4,
  imageUrl: null,
  placeholder: "npc_mystery",
  relationship: { kind: "informant", affinity: 25, trust: 40, notes: null },
};

export const worldSection: WorldSection = {
  id: "00000000-0000-4000-8000-000000000004",
  key: "current-situation",
  title: "Current situation",
  icon: "🌫️",
  content: "The lower docks are flooded.",
  sortOrder: 0,
  updatedAt,
};

export const event: EventRecord = {
  id: "00000000-0000-4000-8000-000000000005",
  kind: "scene",
  title: "A favor at the docks",
  summary: "Kael bailed Mira out of a customs hold.",
  details: null,
  worldYear: 342,
  worldDateLabel: "12th of Frostfall",
  worldTimeOfDay: "night",
  location: "East Docks",
  importance: 3,
  tags: ["favor"],
  participants: [{ id: characterSummary.id, name: "Kael", role: "pc" }],
  factions: [],
  createdAt: updatedAt,
};

export const item: ItemView = {
  id: "00000000-0000-4000-8000-000000000006",
  name: "Guild token",
  icon: "🪙",
  type: "trinket",
  rarity: "uncommon",
  description: "A lead coin.",
  lore: "Given for a favor.",
  modifiers: { reputation: 1 },
  imageUrl: null,
  imageAttribution: null,
  holders: [
    { characterId: characterSummary.id, characterName: "Kael", quantity: 2, equipped: false },
  ],
  truncated: ["holders"],
};

export const skill: SkillView = {
  id: "00000000-0000-4000-8000-000000000007",
  name: "Shadowstep",
  icon: "🌒",
  category: "Stealth",
  description: "Move unseen.",
  imageUrl: null,
  imageAttribution,
  holders: [
    { characterId: characterSummary.id, characterName: "Kael", mastery: 42, rank: "Adept" },
  ],
  truncated: ["holders"],
};

export const factionSummary: FactionSummary = {
  id: "00000000-0000-4000-8000-000000000008",
  name: "Harbor Guild",
  status: "active",
  influence: 62,
  icon: "⚓",
  summary: "Smugglers and dockmasters.",
  imageUrl: null,
  standing: -10,
  memberCount: 3,
  updatedAt,
};

export const campaignOverview: CampaignOverview = {
  campaign: campaignDetail,
  sections: [worldSection],
  playerCharacters: [characterSummary],
  keyNpcs: [npcSummary],
  factions: [factionSummary],
  recentEvents: [event],
  counts: { characters: 2, events: 1, factions: 1, items: 1, skills: 1 },
  truncated: ["sections"],
};

export const characterDetail: CharacterDetail = {
  ...characterSummary,
  description: "A long description.",
  personality: "Reserved.",
  backstory: "He broke an oath.",
  appearance: "Grey coat.",
  imageAttribution,
  stats: [
    {
      key: "hp",
      name: "Health",
      value: "16",
      maxValue: "20",
      minValue: "0",
      category: null,
      description: null,
      sortOrder: 0,
    },
  ],
  skills: [
    {
      skillId: skill.id,
      name: skill.name,
      icon: skill.icon,
      category: skill.category,
      description: skill.description,
      mastery: 42,
      rank: "Adept",
      notes: null,
      imageUrl: null,
    },
  ],
  inventory: [
    {
      itemId: item.id,
      name: item.name,
      icon: item.icon,
      type: item.type,
      rarity: item.rarity,
      quantity: 2,
      equipped: false,
      notes: null,
      imageUrl: null,
    },
  ],
  relationships: [
    {
      id: "00000000-0000-4000-8000-00000000000a",
      fromCharacterId: characterSummary.id,
      fromName: "Kael",
      toCharacterId: npcSummary.id,
      toName: "Mira Voss",
      kind: "informant",
      affinity: 25,
      trust: 40,
      notes: null,
      updatedAt,
    },
  ],
  factions: [
    { factionId: factionSummary.id, name: factionSummary.name, rank: "member", status: "active" },
  ],
  events: [event],
  createdAt: updatedAt,
};

export const factionDetail: FactionDetail = {
  ...factionSummary,
  description: "The smugglers who run the port.",
  ideology: "The sea decides.",
  goals: "Control the northern routes.",
  currentAgenda: "Find the missing ledger.",
  resources: "Fast cutters.",
  headquarters: "The Salt House",
  tags: ["smugglers"],
  importance: 4,
  imageAttribution,
  members: [
    {
      characterId: npcSummary.id,
      characterName: npcSummary.name,
      rank: "captain",
      status: "active",
      notes: null,
    },
  ],
  relations: [
    {
      id: "00000000-0000-4000-8000-00000000000b",
      fromFactionId: factionSummary.id,
      fromName: factionSummary.name,
      toFactionId: "00000000-0000-4000-8000-000000000009",
      toName: "The Inquisition",
      kind: "rival",
      affinity: -40,
      notes: null,
    },
  ],
  reputations: [
    {
      characterId: characterSummary.id,
      characterName: "Kael",
      standing: -10,
      title: "Useful but suspect",
      notes: null,
    },
  ],
  truncated: ["members"],
};
