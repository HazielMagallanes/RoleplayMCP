CREATE INDEX "character_stats_stat_value_idx" ON "character_stats" USING btree ("stat_id","value");--> statement-breakpoint
CREATE INDEX "characters_campaign_lower_status_idx" ON "characters" USING btree ("campaign_id",lower("status"));--> statement-breakpoint
CREATE INDEX "factions_campaign_lower_status_idx" ON "factions" USING btree ("campaign_id",lower("status"));--> statement-breakpoint
CREATE INDEX "items_campaign_lower_type_idx" ON "items" USING btree ("campaign_id",lower("type"));--> statement-breakpoint
CREATE INDEX "items_campaign_lower_rarity_idx" ON "items" USING btree ("campaign_id",lower("rarity"));--> statement-breakpoint
CREATE INDEX "media_storage_key_idx" ON "media" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "relationships_campaign_created_idx" ON "relationships" USING btree ("campaign_id","created_at","id");