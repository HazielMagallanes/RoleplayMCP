-- Defense in depth: join rows must reference entities from the same campaign.
-- Application resolvers already scope every lookup; these triggers protect
-- against direct SQL or future code paths that bypass those services.
CREATE OR REPLACE FUNCTION roleplay_assert_campaign_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'relationships' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "characters" c
        WHERE c."id" = NEW."from_character_id" AND c."campaign_id" = NEW."campaign_id"
      ) OR NOT EXISTS (
        SELECT 1 FROM "characters" c
        WHERE c."id" = NEW."to_character_id" AND c."campaign_id" = NEW."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign character relationship';
      END IF;

    WHEN 'faction_relations' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "factions" f
        WHERE f."id" = NEW."from_faction_id" AND f."campaign_id" = NEW."campaign_id"
      ) OR NOT EXISTS (
        SELECT 1 FROM "factions" f
        WHERE f."id" = NEW."to_faction_id" AND f."campaign_id" = NEW."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign faction relation';
      END IF;

    WHEN 'faction_members' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "factions" f
        JOIN "characters" c ON c."id" = NEW."character_id"
        WHERE f."id" = NEW."faction_id" AND f."campaign_id" = c."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign faction membership';
      END IF;

    WHEN 'faction_reputation' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "factions" f
        JOIN "characters" c ON c."id" = NEW."character_id"
        WHERE f."id" = NEW."faction_id" AND f."campaign_id" = c."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign faction reputation';
      END IF;

    WHEN 'event_participants' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "events" e
        JOIN "characters" c ON c."id" = NEW."character_id"
        WHERE e."id" = NEW."event_id" AND e."campaign_id" = c."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign event participant';
      END IF;

    WHEN 'event_factions' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "events" e
        JOIN "factions" f ON f."id" = NEW."faction_id"
        WHERE e."id" = NEW."event_id" AND e."campaign_id" = f."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign event faction';
      END IF;

    WHEN 'character_skills' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "characters" c
        JOIN "skills" s ON s."id" = NEW."skill_id"
        WHERE c."id" = NEW."character_id" AND c."campaign_id" = s."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign character skill';
      END IF;

    WHEN 'character_stats' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "characters" c
        JOIN "stat_definitions" d ON d."id" = NEW."stat_id"
        WHERE c."id" = NEW."character_id" AND c."campaign_id" = d."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign character stat';
      END IF;

    WHEN 'inventory' THEN
      IF NOT EXISTS (
        SELECT 1 FROM "characters" c
        JOIN "items" i ON i."id" = NEW."item_id"
        WHERE c."id" = NEW."character_id" AND c."campaign_id" = i."campaign_id"
      ) THEN
        RAISE EXCEPTION 'roleplay: cross-campaign inventory entry';
      END IF;
  END CASE;
  RETURN NEW;
END;
$$;

CREATE TRIGGER roleplay_campaign_integrity_relationships
  BEFORE INSERT OR UPDATE ON "relationships"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_faction_relations
  BEFORE INSERT OR UPDATE ON "faction_relations"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_faction_members
  BEFORE INSERT OR UPDATE ON "faction_members"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_faction_reputation
  BEFORE INSERT OR UPDATE ON "faction_reputation"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_event_participants
  BEFORE INSERT OR UPDATE ON "event_participants"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_event_factions
  BEFORE INSERT OR UPDATE ON "event_factions"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_character_skills
  BEFORE INSERT OR UPDATE ON "character_skills"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_character_stats
  BEFORE INSERT OR UPDATE ON "character_stats"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();

CREATE TRIGGER roleplay_campaign_integrity_inventory
  BEFORE INSERT OR UPDATE ON "inventory"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_campaign_integrity();
