import {
  addInventory,
  assignSkill,
  commitTurn,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  createDatabase,
  defineStats,
  getCampaignContext,
  loadConfig,
  loadEnvFiles,
  recordEvent,
  setCharacterStats,
  setFactionReputation,
  setRelationship,
  setWorldSection,
  listCampaigns,
} from "@roleplay/core";

loadEnvFiles();
const config = loadConfig();
const database = createDatabase(config.databaseUrl, { max: 2 });

try {
  let [campaign] = await listCampaigns(database.db);
  if (!campaign) {
    campaign = await createCampaign(database.db, {
      name: "The Ashen Crown",
      genre: "Dark fantasy",
      tone: "Melancholic, dangerous, hopeful",
      premise: "A drowned kingdom and a crown that remembers every oath.",
      worldYear: 342,
      worldDateLabel: "12th of Frostfall",
      worldTimeOfDay: "evening",
    });
    console.log("created campaign", campaign.slug);
  }

  const pc = await createCharacter(
    database.db,
    {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
      summary: "A disgraced oathbreaker trying to buy back his name.",
      appearance: "Grey coat, old scar across the jaw, carries a lantern that burns cold.",
      importance: 5,
    },
    campaign.id,
  );
  const npc = await createCharacter(
    database.db,
    {
      campaign: campaign.id,
      name: "Mira Voss",
      role: "npc",
      summary: "One-eyed smuggler captain of the East Docks.",
      appearance: "Salt-crusted coat, black eyepatch, silver rings on every finger.",
      importance: 4,
    },
    campaign.id,
  );
  const faction = await createFaction(
    database.db,
    {
      campaign: campaign.id,
      name: "Harbor Guild",
      description: "The smugglers and dockmasters who really run the drowned port.",
      ideology: "The sea takes, the Guild decides who gets it back.",
      goals: "Control the northern routes and keep the crown's tax collectors out.",
      currentAgenda: "Find the missing ledger before the Inquisition does.",
      influence: 62,
      icon: "⚓",
    },
    campaign.id,
  );
  const skill = await createSkill(
    database.db,
    {
      campaign: campaign.id,
      name: "Shadowstep",
      category: "Stealth",
      description: "Move unseen through crowds and alleys.",
      icon: "🌒",
    },
    campaign.id,
  );
  const item = await createItem(
    database.db,
    {
      campaign: campaign.id,
      name: "Guild token",
      description: "A lead coin stamped with a wave; the Guild honors it once.",
      type: "trinket",
      rarity: "uncommon",
      icon: "🪙",
      modifiers: { reputation: "+1 Harbor Guild" },
    },
    campaign.id,
  );

  await defineStats(
    database.db,
    [
      {
        campaign: campaign.id,
        key: "hp",
        name: "Health",
        minValue: 0,
        maxValue: 20,
        defaultValue: 20,
        sortOrder: 1,
      },
      {
        campaign: campaign.id,
        key: "will",
        name: "Will",
        minValue: 0,
        maxValue: 10,
        defaultValue: 6,
        sortOrder: 2,
      },
    ],
    campaign.id,
  );
  await setCharacterStats(
    database.db,
    { campaign: campaign.id, character: pc.name, stats: [{ key: "hp", value: 16, maxValue: 20 }] },
    campaign.id,
  );
  await assignSkill(
    database.db,
    { campaign: campaign.id, character: pc.name, skill: skill.name, mastery: 42 },
    campaign.id,
  );
  await addInventory(
    database.db,
    { campaign: campaign.id, character: pc.name, item: item.name, quantity: 1 },
    campaign.id,
  );
  await setRelationship(
    database.db,
    {
      campaign: campaign.id,
      from: pc.name,
      to: npc.name,
      kind: "informant",
      affinity: 25,
      trust: 40,
      notes: "She knows what Kael did at the salt chapel.",
    },
    campaign.id,
  );
  await setFactionReputation(
    database.db,
    {
      campaign: campaign.id,
      faction: faction.name,
      character: pc.name,
      standing: -10,
      notes: "Useful, but not forgiven for the chapel.",
    },
    campaign.id,
  );
  await setWorldSection(
    database.db,
    {
      campaign: campaign.id,
      title: "Current situation",
      icon: "🌫️",
      content:
        "The lower docks are flooded again. The Inquisition is asking about the salt chapel. The Guild's ledger is missing.",
    },
    campaign.id,
  );
  await recordEvent(
    database.db,
    {
      campaign: campaign.id,
      title: "A favor at the East Docks",
      summary: "Kael bailed Mira out of a customs hold in exchange for a name.",
      participants: [pc.name, npc.name],
      factions: [faction.name],
      worldYear: 342,
      worldDateLabel: "12th of Frostfall",
      location: "East Docks",
      importance: 3,
      tags: ["guild", "favor"],
    },
    campaign.id,
  );
  await commitTurn(
    database.db,
    {
      campaign: campaign.id,
      summary:
        "Kael pays the dockmaster for the smuggler's route and learns the Guild is watching.",
      participants: [pc.name],
      factions: [faction.name],
      worldYear: 342,
      worldDateLabel: "12th of Frostfall",
      worldTimeOfDay: "night",
      changes: [
        { op: "stat", character: pc.name, key: "hp", delta: -2 },
        { op: "relationship", from: pc.name, to: npc.name, trustDelta: 5 },
        { op: "time", worldTimeOfDay: "night" },
      ],
    },
    campaign.id,
  );

  const context = await getCampaignContext(database.db, campaign.id, campaign.id, {
    recentEvents: 5,
  });
  console.log(
    JSON.stringify(
      {
        campaign: context.campaign.name,
        date: [
          context.campaign.worldDateLabel,
          context.campaign.worldYear,
          context.campaign.worldTimeOfDay,
        ],
        pcs: context.playerCharacters.map((character) => ({
          name: character.name,
          stats: character.stats,
          skills: character.skills.map((entry) => `${entry.name}:${entry.mastery}`),
          inventory: character.inventory.map((entry) => entry.name),
        })),
        npcs: context.keyNpcs.map((character) => character.name),
        factions: context.factions.map(
          (entry) => `${entry.name}:${entry.influence}:${entry.standing}`,
        ),
        recentEvents: context.recentEvents.map((event) => `${event.kind}:${event.title}`),
      },
      null,
      2,
    ),
  );
} finally {
  await database.close();
}
