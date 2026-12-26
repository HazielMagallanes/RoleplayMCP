import type { Theme, TurnChange } from "@roleplay/contracts";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { uuidv7 } from "uuidv7";

const newId = () => uuidv7();

export const characterRoleEnum = pgEnum("character_role", ["pc", "npc"]);
export const eventKindEnum = pgEnum("event_kind", ["turn", "scene", "milestone", "session"]);
export const mediaKindEnum = pgEnum("media_kind", ["portrait", "emblem", "icon"]);
export const mediaOriginEnum = pgEnum("media_origin", [
  "upload",
  "agent_search",
  "generated",
  "system",
]);
export const factionMemberStatusEnum = pgEnum("faction_member_status", ["active", "former"]);

export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    kind: mediaKindEnum("kind").notNull(),
    origin: mediaOriginEnum("origin").notNull(),
    mimeType: text("mime_type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    byteSize: integer("byte_size").notNull(),
    variants: jsonb("variants").$type<Record<string, string>>().notNull().default({}),
    sourceUrl: text("source_url"),
    sourcePage: text("source_page"),
    credit: text("credit"),
    query: text("query"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("media_sha256_kind_idx").on(table.sha256, table.kind),
    index("media_storage_key_idx").on(table.storageKey),
    check("media_dimensions_positive", sql`${table.width} > 0 and ${table.height} > 0`),
    check("media_byte_size_positive", sql`${table.byteSize} > 0`),
  ],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    system: text("system"),
    genre: text("genre"),
    tone: text("tone"),
    premise: text("premise"),
    description: text("description"),
    storySoFar: text("story_so_far"),
    worldYear: integer("world_year"),
    worldDateLabel: text("world_date_label"),
    worldTimeOfDay: text("world_time_of_day"),
    theme: jsonb("theme").$type<Theme>().notNull(),
    autoImagesEnabled: boolean("auto_images_enabled").notNull().default(true),
    allowAnyImageHost: boolean("allow_any_image_host").notNull().default(false),
    imageAllowedHosts: jsonb("image_allowed_hosts").$type<string[]>().notNull().default([]),
    lastPlayedAt: timestamp("last_played_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("campaigns_slug_idx").on(table.slug)],
);

export const campaignChatSessions = pgTable(
  "campaign_chat_sessions",
  {
    campaignId: uuid("campaign_id")
      .primaryKey()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    opencodeSessionId: text("opencode_session_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("campaign_chat_sessions_opencode_idx").on(table.opencodeSessionId)],
);

export const worldSections = pgTable(
  "world_sections",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    title: text("title").notNull(),
    icon: text("icon"),
    content: text("content").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("world_sections_campaign_key_idx").on(table.campaignId, table.key),
    index("world_sections_campaign_sort_idx").on(table.campaignId, table.sortOrder),
  ],
);

export const characters = pgTable(
  "characters",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    role: characterRoleEnum("role").notNull().default("npc"),
    status: text("status").notNull().default("alive"),
    summary: text("summary"),
    description: text("description"),
    personality: text("personality"),
    backstory: text("backstory"),
    appearance: text("appearance"),
    aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    importance: smallint("importance").notNull().default(2),
    // Agent-origin art is blocked for characters that are (or were ever) a
    // player character. The user's web upload/delete path bypasses this flag.
    agentImagesBlocked: boolean("agent_images_blocked").notNull().default(false),
    imageId: uuid("image_id").references(() => media.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("characters_campaign_idx").on(table.campaignId),
    index("characters_campaign_name_idx").on(table.campaignId, table.name),
    index("characters_campaign_role_idx").on(table.campaignId, table.role),
    index("characters_campaign_lower_status_idx").on(table.campaignId, sql`lower(${table.status})`),
    index("characters_image_idx").on(table.imageId),
    check("characters_importance_check", sql`${table.importance} between 1 and 5`),
  ],
);

export const factions = pgTable(
  "factions",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    ideology: text("ideology"),
    goals: text("goals"),
    currentAgenda: text("current_agenda"),
    resources: text("resources"),
    headquarters: text("headquarters"),
    status: text("status").notNull().default("active"),
    influence: smallint("influence").notNull().default(50),
    icon: text("icon").notNull().default("⚑"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    importance: smallint("importance").notNull().default(3),
    imageId: uuid("image_id").references(() => media.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("factions_campaign_idx").on(table.campaignId),
    index("factions_campaign_name_idx").on(table.campaignId, table.name),
    index("factions_campaign_lower_status_idx").on(table.campaignId, sql`lower(${table.status})`),
    index("factions_campaign_importance_idx").on(
      table.campaignId,
      table.importance,
      table.influence,
      table.name,
      table.id,
    ),
    index("factions_image_idx").on(table.imageId),
    check("factions_influence_check", sql`${table.influence} between 0 and 100`),
    check("factions_importance_check", sql`${table.importance} between 1 and 5`),
  ],
);

export const factionMembers = pgTable(
  "faction_members",
  {
    factionId: uuid("faction_id")
      .notNull()
      .references(() => factions.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    rank: text("rank"),
    status: factionMemberStatusEnum("status").notNull().default("active"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.factionId, table.characterId] }),
    index("faction_members_character_idx").on(table.characterId),
  ],
);

export const factionRelations = pgTable(
  "faction_relations",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    fromFactionId: uuid("from_faction_id")
      .notNull()
      .references(() => factions.id, { onDelete: "cascade" }),
    toFactionId: uuid("to_faction_id")
      .notNull()
      .references(() => factions.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("neutral"),
    affinity: smallint("affinity").notNull().default(0),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("faction_relations_unique_idx").on(
      table.campaignId,
      table.fromFactionId,
      table.toFactionId,
      table.kind,
    ),
    index("faction_relations_campaign_to_idx").on(table.campaignId, table.toFactionId),
    check("faction_relations_not_self", sql`${table.fromFactionId} <> ${table.toFactionId}`),
    check("faction_relations_affinity_check", sql`${table.affinity} between -100 and 100`),
  ],
);

export const factionReputation = pgTable(
  "faction_reputation",
  {
    factionId: uuid("faction_id")
      .notNull()
      .references(() => factions.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    standing: smallint("standing").notNull().default(0),
    title: text("title"),
    notes: text("notes"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.factionId, table.characterId] }),
    index("faction_reputation_character_idx").on(table.characterId),
    check("faction_reputation_standing_check", sql`${table.standing} between -100 and 100`),
  ],
);

export const relationships = pgTable(
  "relationships",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    fromCharacterId: uuid("from_character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    toCharacterId: uuid("to_character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("acquaintance"),
    affinity: smallint("affinity").notNull().default(0),
    trust: smallint("trust").notNull().default(0),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("relationships_unique_idx").on(
      table.campaignId,
      table.fromCharacterId,
      table.toCharacterId,
      table.kind,
    ),
    index("relationships_from_idx").on(table.fromCharacterId),
    index("relationships_to_idx").on(table.toCharacterId),
    index("relationships_campaign_created_idx").on(table.campaignId, table.createdAt, table.id),
    check("relationships_not_self", sql`${table.fromCharacterId} <> ${table.toCharacterId}`),
    check("relationships_affinity_check", sql`${table.affinity} between -100 and 100`),
    check("relationships_trust_check", sql`${table.trust} between 0 and 100`),
  ],
);

export const statDefinitions = pgTable(
  "stat_definitions",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category"),
    minValue: bigint("min_value", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    maxValue: bigint("max_value", { mode: "bigint" })
      .notNull()
      .default(sql`100`),
    defaultValue: bigint("default_value", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stat_definitions_campaign_key_idx").on(table.campaignId, table.key),
    index("stat_definitions_campaign_sort_idx").on(table.campaignId, table.sortOrder),
    check("stat_definitions_range_check", sql`${table.minValue} <= ${table.maxValue}`),
    check(
      "stat_definitions_default_range_check",
      sql`${table.defaultValue} between ${table.minValue} and ${table.maxValue}`,
    ),
    check("stat_definitions_sort_check", sql`${table.sortOrder} >= 0`),
  ],
);

export const characterStats = pgTable(
  "character_stats",
  {
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    statId: uuid("stat_id")
      .notNull()
      .references(() => statDefinitions.id, { onDelete: "cascade" }),
    value: bigint("value", { mode: "bigint" }).notNull(),
    maxValue: bigint("max_value", { mode: "bigint" }),
    notes: text("notes"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.characterId, table.statId] }),
    index("character_stats_stat_value_idx").on(table.statId, table.value),
    check(
      "character_stats_max_value_check",
      sql`${table.maxValue} is null or ${table.maxValue} >= ${table.value}`,
    ),
  ],
);

export const skills = pgTable(
  "skills",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category"),
    icon: text("icon").notNull().default("✦"),
    imageId: uuid("image_id").references(() => media.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("skills_campaign_name_idx").on(table.campaignId, table.name),
    index("skills_image_idx").on(table.imageId),
  ],
);

export const characterSkills = pgTable(
  "character_skills",
  {
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    mastery: smallint("mastery").notNull().default(0),
    rank: text("rank"),
    notes: text("notes"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.characterId, table.skillId] }),
    index("character_skills_skill_idx").on(table.skillId),
    check("character_skills_mastery_check", sql`${table.mastery} between 0 and 100`),
  ],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    type: text("type"),
    rarity: text("rarity").notNull().default("common"),
    icon: text("icon").notNull().default("◈"),
    modifiers: jsonb("modifiers")
      .$type<Record<string, string | number | boolean>>()
      .notNull()
      .default({}),
    lore: text("lore"),
    imageId: uuid("image_id").references(() => media.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("items_campaign_name_idx").on(table.campaignId, table.name),
    index("items_campaign_lower_type_idx").on(table.campaignId, sql`lower(${table.type})`),
    index("items_campaign_lower_rarity_idx").on(table.campaignId, sql`lower(${table.rarity})`),
    index("items_image_idx").on(table.imageId),
  ],
);

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    kind: eventKindEnum("kind").notNull().default("scene"),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    details: text("details"),
    worldYear: integer("world_year"),
    worldDateLabel: text("world_date_label"),
    worldTimeOfDay: text("world_time_of_day"),
    location: text("location"),
    importance: smallint("importance").notNull().default(3),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    changes: jsonb("changes").$type<TurnChange[] | null>(),
    sessionRef: text("session_ref"),
    idempotencyKey: text("idempotency_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("events_campaign_created_idx").on(table.campaignId, table.createdAt),
    index("events_campaign_kind_idx").on(table.campaignId, table.kind),
    index("events_campaign_world_year_idx").on(table.campaignId, table.worldYear),
    uniqueIndex("events_campaign_idempotency_idx").on(table.campaignId, table.idempotencyKey),
    check("events_importance_check", sql`${table.importance} between 1 and 5`),
  ],
);

export const eventParticipants = pgTable(
  "event_participants",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    role: text("role"),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.characterId] }),
    index("event_participants_character_idx").on(table.characterId),
  ],
);

export const eventFactions = pgTable(
  "event_factions",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    factionId: uuid("faction_id")
      .notNull()
      .references(() => factions.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.factionId] }),
    index("event_factions_faction_idx").on(table.factionId),
  ],
);

export const inventory = pgTable(
  "inventory",
  {
    id: uuid("id").primaryKey().$defaultFn(newId),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull().default(1),
    equipped: boolean("equipped").notNull().default(false),
    notes: text("notes"),
    acquiredEventId: uuid("acquired_event_id").references(() => events.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("inventory_character_item_idx").on(table.characterId, table.itemId),
    index("inventory_item_idx").on(table.itemId),
    check("inventory_quantity_positive", sql`${table.quantity} > 0`),
    check("inventory_quantity_max", sql`${table.quantity} <= 1000000`),
  ],
);

export type Campaign = typeof campaigns.$inferSelect;
export type WorldSection = typeof worldSections.$inferSelect;
export type Character = typeof characters.$inferSelect;
export type Faction = typeof factions.$inferSelect;
export type Relationship = typeof relationships.$inferSelect;
export type Event = typeof events.$inferSelect;
export type Media = typeof media.$inferSelect;
export type CharacterStat = typeof characterStats.$inferSelect;
export type Skill = typeof skills.$inferSelect;
export type CharacterSkill = typeof characterSkills.$inferSelect;
export type Item = typeof items.$inferSelect;
