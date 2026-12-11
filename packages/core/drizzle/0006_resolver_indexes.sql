-- Equality lookups in resolvers use lower(name); without functional indexes
-- those queries cannot use the raw-name trigram/btree indexes.
CREATE INDEX IF NOT EXISTS "campaigns_lower_name_idx"
  ON "campaigns" (lower("name"));
CREATE INDEX IF NOT EXISTS "campaigns_lower_slug_idx"
  ON "campaigns" (lower("slug"));

CREATE INDEX IF NOT EXISTS "characters_campaign_lower_name_idx"
  ON "characters" ("campaign_id", lower("name"));
CREATE INDEX IF NOT EXISTS "factions_campaign_lower_name_idx"
  ON "factions" ("campaign_id", lower("name"));
CREATE INDEX IF NOT EXISTS "skills_campaign_lower_name_idx"
  ON "skills" ("campaign_id", lower("name"));
CREATE INDEX IF NOT EXISTS "items_campaign_lower_name_idx"
  ON "items" ("campaign_id", lower("name"));

-- listFactions searches goals with ILIKE; the original trigram migration
-- covered name/description only.
CREATE INDEX IF NOT EXISTS "factions_goals_trgm_idx"
  ON "factions" USING gin ("goals" gin_trgm_ops);
