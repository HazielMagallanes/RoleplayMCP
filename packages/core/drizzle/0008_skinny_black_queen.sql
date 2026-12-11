CREATE INDEX "characters_image_idx" ON "characters" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "faction_relations_campaign_to_idx" ON "faction_relations" USING btree ("campaign_id","to_faction_id");--> statement-breakpoint
CREATE INDEX "factions_campaign_importance_idx" ON "factions" USING btree ("campaign_id","importance","influence","name","id");--> statement-breakpoint
CREATE INDEX "factions_image_idx" ON "factions" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "items_image_idx" ON "items" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "skills_image_idx" ON "skills" USING btree ("image_id");