import { eq } from "drizzle-orm";
import { campaigns } from "../db/schema.js";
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
  loadConfig,
  loadEnvFiles,
  recordEvent,
  setCharacterStats,
  setFactionMember,
  setFactionReputation,
  setRelationship,
  setWorldSection,
  updateCampaign,
} from "../index.js";

export async function seedDemo(connectionString: string): Promise<string | null> {
  const database = createDatabase(connectionString, { max: 2 });
  try {
    // Query the exact slug instead of walking the bounded campaign list: with
    // more than 200 campaigns the demo could otherwise be seeded twice.
    const [existing] = await database.db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(eq(campaigns.slug, "the-ashen-crown"))
      .limit(1);
    if (existing) return null;

    const campaign = await createCampaign(database.db, {
      name: "The Ashen Crown",
      genre: "Dark fantasy",
      tone: "Melancholic, dangerous, hopeful",
      premise: "A drowned kingdom and a crown that remembers every oath.",
      worldYear: 342,
      worldDateLabel: "12th of Frostfall",
      worldTimeOfDay: "evening",
    });

    const pc = await createCharacter(database.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
      summary: "A disgraced oathbreaker trying to buy back his name.",
      appearance: "Grey coat, an old scar across the jaw, a lantern that burns cold.",
      personality: "Patient until pushed, then recklessly honest.",
      backstory: "He broke an oath at the salt chapel and has been paying for it ever since.",
      importance: 5,
      tags: ["oathbreaker", "lantern-bearer"],
    });
    const npc = await createCharacter(database.db, {
      campaign: campaign.id,
      name: "Mira Voss",
      role: "npc",
      summary: "One-eyed smuggler captain of the East Docks.",
      appearance: "Salt-crusted coat, black eyepatch, silver rings on every finger.",
      personality: "Wry, transactional, quietly loyal once trust is earned.",
      importance: 4,
      tags: ["smuggler", "guild"],
    });
    const faction = await createFaction(database.db, {
      campaign: campaign.id,
      name: "Harbor Guild",
      description: "The smugglers and dockmasters who really run the drowned port.",
      ideology: "The sea takes; the Guild decides who gets it back.",
      goals: "Control the northern routes and keep the crown's tax collectors out.",
      currentAgenda: "Find the missing ledger before the Inquisition does.",
      resources: "Fast cutters, bribed clerks, a ledger nobody admits exists.",
      headquarters: "The Salt House, East Docks",
      influence: 62,
      icon: "⚓",
      tags: ["smugglers", "docks"],
    });
    const skill = await createSkill(database.db, {
      campaign: campaign.id,
      name: "Shadowstep",
      category: "Stealth",
      description: "Move unseen through crowds and alleys.",
      icon: "🌒",
    });
    const item = await createItem(database.db, {
      campaign: campaign.id,
      name: "Guild token",
      description: "A lead coin stamped with a wave; the Guild honors it once.",
      type: "trinket",
      rarity: "uncommon",
      icon: "🪙",
      modifiers: { reputation: "+1 Harbor Guild" },
      lore: "Given to those who did the Guild a favor it cannot publicly acknowledge.",
    });

    await defineStats(database.db, [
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
      {
        campaign: campaign.id,
        key: "shadow",
        name: "Shadow",
        minValue: 0,
        maxValue: 10,
        defaultValue: 4,
        sortOrder: 3,
      },
    ]);
    await setCharacterStats(database.db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [
        { key: "hp", value: 16, maxValue: 20 },
        { key: "will", value: 6, maxValue: 10 },
      ],
    });
    await assignSkill(database.db, {
      campaign: campaign.id,
      character: pc.name,
      skill: skill.name,
      mastery: 42,
    });
    await addInventory(database.db, {
      campaign: campaign.id,
      character: pc.name,
      item: item.name,
    });
    await setRelationship(database.db, {
      campaign: campaign.id,
      from: pc.name,
      to: npc.name,
      kind: "informant",
      affinity: 25,
      trust: 40,
      notes: "She knows what Kael did at the salt chapel.",
    });
    await setFactionMember(database.db, {
      campaign: campaign.id,
      faction: faction.name,
      character: npc.name,
      rank: "captain",
    });
    await setFactionReputation(database.db, {
      campaign: campaign.id,
      faction: faction.name,
      character: pc.name,
      standing: -10,
      notes: "Useful, but not forgiven for the chapel.",
    });
    await setWorldSection(database.db, {
      campaign: campaign.id,
      title: "Current situation",
      icon: "🌫️",
      content:
        "The lower docks are flooded again. The Inquisition is asking about the salt chapel. The Guild's ledger is missing.",
    });
    await setWorldSection(database.db, {
      campaign: campaign.id,
      title: "Open threads",
      icon: "🕯️",
      content:
        "- Find the missing Guild ledger before the Inquisition.\n- Learn who Kael swore the broken oath to.\n- Decide whether to trust Mira's route north.",
    });
    await recordEvent(database.db, {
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
    });
    await commitTurn(database.db, {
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
    });
    await updateCampaign(database.db, {
      campaign: campaign.id,
      storySoFar:
        "Kael returned to the drowned port with a lantern that burns cold and a debt he cannot name. He freed Mira Voss from a customs hold, bought a smuggler's route with the last of his coin, and learned that the Harbor Guild is watching him. The Inquisition is asking about the salt chapel, and the Guild's ledger is missing.",
    });

    return campaign.slug;
  } finally {
    await database.close();
  }
}

/* v8 ignore start -- Process-only CLI wiring; exercised by process-scripts.test.ts. */
if (import.meta.url === `file://${process.argv[1]}`) {
  loadEnvFiles();
  const config = loadConfig();
  const slug = await seedDemo(config.databaseUrl);
  console.log(
    slug ? `seeded demo campaign: ${slug}` : "a campaign already exists; demo seed skipped",
  );
}
/* v8 ignore stop */
