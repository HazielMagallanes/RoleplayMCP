CREATE TYPE "public"."character_role" AS ENUM('pc', 'npc');--> statement-breakpoint
CREATE TYPE "public"."event_kind" AS ENUM('turn', 'scene', 'milestone', 'session');--> statement-breakpoint
CREATE TYPE "public"."faction_member_status" AS ENUM('active', 'former');--> statement-breakpoint
CREATE TYPE "public"."media_kind" AS ENUM('portrait', 'emblem', 'icon');--> statement-breakpoint
CREATE TYPE "public"."media_origin" AS ENUM('upload', 'agent_search', 'generated', 'system');--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"system" text,
	"genre" text,
	"tone" text,
	"premise" text,
	"description" text,
	"story_so_far" text,
	"world_year" integer,
	"world_date_label" text,
	"world_time_of_day" text,
	"theme" jsonb NOT NULL,
	"auto_images_enabled" boolean DEFAULT true NOT NULL,
	"last_played_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "character_skills" (
	"character_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"mastery" smallint DEFAULT 0 NOT NULL,
	"rank" text,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "character_skills_character_id_skill_id_pk" PRIMARY KEY("character_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "character_stats" (
	"character_id" uuid NOT NULL,
	"stat_id" uuid NOT NULL,
	"value" integer NOT NULL,
	"max_value" integer,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "character_stats_character_id_stat_id_pk" PRIMARY KEY("character_id","stat_id")
);
--> statement-breakpoint
CREATE TABLE "characters" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"name" text NOT NULL,
	"role" character_role DEFAULT 'npc' NOT NULL,
	"status" text DEFAULT 'alive' NOT NULL,
	"summary" text,
	"description" text,
	"personality" text,
	"backstory" text,
	"appearance" text,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"importance" smallint DEFAULT 2 NOT NULL,
	"image_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_factions" (
	"event_id" uuid NOT NULL,
	"faction_id" uuid NOT NULL,
	CONSTRAINT "event_factions_event_id_faction_id_pk" PRIMARY KEY("event_id","faction_id")
);
--> statement-breakpoint
CREATE TABLE "event_participants" (
	"event_id" uuid NOT NULL,
	"character_id" uuid NOT NULL,
	"role" text,
	CONSTRAINT "event_participants_event_id_character_id_pk" PRIMARY KEY("event_id","character_id")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"kind" "event_kind" DEFAULT 'scene' NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"details" text,
	"world_year" integer,
	"world_date_label" text,
	"world_time_of_day" text,
	"location" text,
	"importance" smallint DEFAULT 3 NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"changes" jsonb,
	"session_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faction_members" (
	"faction_id" uuid NOT NULL,
	"character_id" uuid NOT NULL,
	"rank" text,
	"status" "faction_member_status" DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faction_members_faction_id_character_id_pk" PRIMARY KEY("faction_id","character_id")
);
--> statement-breakpoint
CREATE TABLE "faction_relations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"from_faction_id" uuid NOT NULL,
	"to_faction_id" uuid NOT NULL,
	"kind" text DEFAULT 'neutral' NOT NULL,
	"affinity" smallint DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faction_relations_not_self" CHECK ("faction_relations"."from_faction_id" <> "faction_relations"."to_faction_id")
);
--> statement-breakpoint
CREATE TABLE "faction_reputation" (
	"faction_id" uuid NOT NULL,
	"character_id" uuid NOT NULL,
	"standing" smallint DEFAULT 0 NOT NULL,
	"title" text,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faction_reputation_faction_id_character_id_pk" PRIMARY KEY("faction_id","character_id")
);
--> statement-breakpoint
CREATE TABLE "factions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"ideology" text,
	"goals" text,
	"current_agenda" text,
	"resources" text,
	"headquarters" text,
	"status" text DEFAULT 'active' NOT NULL,
	"influence" smallint DEFAULT 50 NOT NULL,
	"icon" text DEFAULT '⚑' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"importance" smallint DEFAULT 3 NOT NULL,
	"image_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory" (
	"id" uuid PRIMARY KEY NOT NULL,
	"character_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"equipped" boolean DEFAULT false NOT NULL,
	"notes" text,
	"acquired_event_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"type" text,
	"rarity" text DEFAULT 'common' NOT NULL,
	"icon" text DEFAULT '◈' NOT NULL,
	"modifiers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"lore" text,
	"image_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"kind" "media_kind" NOT NULL,
	"origin" "media_origin" NOT NULL,
	"mime_type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"byte_size" integer NOT NULL,
	"variants" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source_url" text,
	"source_page" text,
	"credit" text,
	"query" text,
	"fetched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "relationships" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"from_character_id" uuid NOT NULL,
	"to_character_id" uuid NOT NULL,
	"kind" text DEFAULT 'acquaintance' NOT NULL,
	"affinity" smallint DEFAULT 0 NOT NULL,
	"trust" smallint DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "relationships_not_self" CHECK ("relationships"."from_character_id" <> "relationships"."to_character_id")
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category" text,
	"icon" text DEFAULT '✦' NOT NULL,
	"image_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stat_definitions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category" text,
	"min_value" integer DEFAULT 0 NOT NULL,
	"max_value" integer DEFAULT 100 NOT NULL,
	"default_value" integer DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "world_sections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"icon" text,
	"content" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "character_skills" ADD CONSTRAINT "character_skills_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "character_skills" ADD CONSTRAINT "character_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "character_stats" ADD CONSTRAINT "character_stats_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "character_stats" ADD CONSTRAINT "character_stats_stat_id_stat_definitions_id_fk" FOREIGN KEY ("stat_id") REFERENCES "public"."stat_definitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_factions" ADD CONSTRAINT "event_factions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_factions" ADD CONSTRAINT "event_factions_faction_id_factions_id_fk" FOREIGN KEY ("faction_id") REFERENCES "public"."factions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participants" ADD CONSTRAINT "event_participants_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_participants" ADD CONSTRAINT "event_participants_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faction_members" ADD CONSTRAINT "faction_members_faction_id_factions_id_fk" FOREIGN KEY ("faction_id") REFERENCES "public"."factions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faction_members" ADD CONSTRAINT "faction_members_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faction_relations" ADD CONSTRAINT "faction_relations_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faction_relations" ADD CONSTRAINT "faction_relations_from_faction_id_factions_id_fk" FOREIGN KEY ("from_faction_id") REFERENCES "public"."factions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faction_relations" ADD CONSTRAINT "faction_relations_to_faction_id_factions_id_fk" FOREIGN KEY ("to_faction_id") REFERENCES "public"."factions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faction_reputation" ADD CONSTRAINT "faction_reputation_faction_id_factions_id_fk" FOREIGN KEY ("faction_id") REFERENCES "public"."factions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faction_reputation" ADD CONSTRAINT "faction_reputation_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factions" ADD CONSTRAINT "factions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "factions" ADD CONSTRAINT "factions_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_acquired_event_id_events_id_fk" FOREIGN KEY ("acquired_event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_from_character_id_characters_id_fk" FOREIGN KEY ("from_character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_to_character_id_characters_id_fk" FOREIGN KEY ("to_character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stat_definitions" ADD CONSTRAINT "stat_definitions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "world_sections" ADD CONSTRAINT "world_sections_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "campaigns_slug_idx" ON "campaigns" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "character_skills_skill_idx" ON "character_skills" USING btree ("skill_id");--> statement-breakpoint
CREATE INDEX "characters_campaign_idx" ON "characters" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "characters_campaign_name_idx" ON "characters" USING btree ("campaign_id","name");--> statement-breakpoint
CREATE INDEX "characters_campaign_role_idx" ON "characters" USING btree ("campaign_id","role");--> statement-breakpoint
CREATE INDEX "event_factions_faction_idx" ON "event_factions" USING btree ("faction_id");--> statement-breakpoint
CREATE INDEX "event_participants_character_idx" ON "event_participants" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX "events_campaign_created_idx" ON "events" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE INDEX "events_campaign_kind_idx" ON "events" USING btree ("campaign_id","kind");--> statement-breakpoint
CREATE INDEX "events_campaign_world_year_idx" ON "events" USING btree ("campaign_id","world_year");--> statement-breakpoint
CREATE INDEX "faction_members_character_idx" ON "faction_members" USING btree ("character_id");--> statement-breakpoint
CREATE UNIQUE INDEX "faction_relations_unique_idx" ON "faction_relations" USING btree ("campaign_id","from_faction_id","to_faction_id","kind");--> statement-breakpoint
CREATE INDEX "faction_reputation_character_idx" ON "faction_reputation" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX "factions_campaign_idx" ON "factions" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "factions_campaign_name_idx" ON "factions" USING btree ("campaign_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_character_item_idx" ON "inventory" USING btree ("character_id","item_id");--> statement-breakpoint
CREATE INDEX "inventory_item_idx" ON "inventory" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "items_campaign_name_idx" ON "items" USING btree ("campaign_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "media_sha256_idx" ON "media" USING btree ("sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "relationships_unique_idx" ON "relationships" USING btree ("campaign_id","from_character_id","to_character_id","kind");--> statement-breakpoint
CREATE INDEX "relationships_from_idx" ON "relationships" USING btree ("from_character_id");--> statement-breakpoint
CREATE INDEX "relationships_to_idx" ON "relationships" USING btree ("to_character_id");--> statement-breakpoint
CREATE INDEX "skills_campaign_name_idx" ON "skills" USING btree ("campaign_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "stat_definitions_campaign_key_idx" ON "stat_definitions" USING btree ("campaign_id","key");--> statement-breakpoint
CREATE INDEX "stat_definitions_campaign_sort_idx" ON "stat_definitions" USING btree ("campaign_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "world_sections_campaign_key_idx" ON "world_sections" USING btree ("campaign_id","key");--> statement-breakpoint
CREATE INDEX "world_sections_campaign_sort_idx" ON "world_sections" USING btree ("campaign_id","sort_order");