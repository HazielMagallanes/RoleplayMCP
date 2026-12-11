DROP INDEX "media_sha256_idx";--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "events_campaign_idempotency_idx" ON "events" USING btree ("campaign_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "media_sha256_kind_idx" ON "media" USING btree ("sha256","kind");--> statement-breakpoint
ALTER TABLE "character_skills" ADD CONSTRAINT "character_skills_mastery_check" CHECK ("character_skills"."mastery" between 0 and 100);--> statement-breakpoint
ALTER TABLE "character_stats" ADD CONSTRAINT "character_stats_max_value_check" CHECK ("character_stats"."max_value" is null or "character_stats"."max_value" >= "character_stats"."value");--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_importance_check" CHECK ("characters"."importance" between 1 and 5);--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_importance_check" CHECK ("events"."importance" between 1 and 5);--> statement-breakpoint
ALTER TABLE "faction_relations" ADD CONSTRAINT "faction_relations_affinity_check" CHECK ("faction_relations"."affinity" between -100 and 100);--> statement-breakpoint
ALTER TABLE "faction_reputation" ADD CONSTRAINT "faction_reputation_standing_check" CHECK ("faction_reputation"."standing" between -100 and 100);--> statement-breakpoint
ALTER TABLE "factions" ADD CONSTRAINT "factions_influence_check" CHECK ("factions"."influence" between 0 and 100);--> statement-breakpoint
ALTER TABLE "factions" ADD CONSTRAINT "factions_importance_check" CHECK ("factions"."importance" between 1 and 5);--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_quantity_positive" CHECK ("inventory"."quantity" > 0);--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_dimensions_positive" CHECK ("media"."width" > 0 and "media"."height" > 0);--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_byte_size_positive" CHECK ("media"."byte_size" > 0);--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_affinity_check" CHECK ("relationships"."affinity" between -100 and 100);--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_trust_check" CHECK ("relationships"."trust" between 0 and 100);--> statement-breakpoint
ALTER TABLE "stat_definitions" ADD CONSTRAINT "stat_definitions_range_check" CHECK ("stat_definitions"."min_value" <= "stat_definitions"."max_value");--> statement-breakpoint
ALTER TABLE "stat_definitions" ADD CONSTRAINT "stat_definitions_default_range_check" CHECK ("stat_definitions"."default_value" between "stat_definitions"."min_value" and "stat_definitions"."max_value");--> statement-breakpoint
ALTER TABLE "stat_definitions" ADD CONSTRAINT "stat_definitions_sort_check" CHECK ("stat_definitions"."sort_order" >= 0);