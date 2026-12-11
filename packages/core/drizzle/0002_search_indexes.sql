-- Trigram indexes for the case-insensitive searches used by lists and context.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "characters_name_trgm_idx"
  ON "characters" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "characters_summary_trgm_idx"
  ON "characters" USING gin ("summary" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "characters_campaign_status_idx"
  ON "characters" ("campaign_id", "status");

CREATE INDEX IF NOT EXISTS "items_name_trgm_idx"
  ON "items" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "items_description_trgm_idx"
  ON "items" USING gin ("description" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "events_title_trgm_idx"
  ON "events" USING gin ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "events_summary_trgm_idx"
  ON "events" USING gin ("summary" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "events_details_trgm_idx"
  ON "events" USING gin ("details" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "factions_name_trgm_idx"
  ON "factions" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "factions_description_trgm_idx"
  ON "factions" USING gin ("description" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "skills_name_trgm_idx"
  ON "skills" USING gin ("name" gin_trgm_ops);
