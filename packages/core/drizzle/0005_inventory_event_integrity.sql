-- Defense in depth for inventory provenance: an acquired event must belong to
-- the same campaign as the character holding the item.
CREATE OR REPLACE FUNCTION roleplay_assert_inventory_event_campaign()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."acquired_event_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM "events" e
    JOIN "characters" c ON c."id" = NEW."character_id"
    WHERE e."id" = NEW."acquired_event_id"
      AND e."campaign_id" = c."campaign_id"
  ) THEN
    RAISE EXCEPTION 'roleplay: cross-campaign inventory event';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER roleplay_inventory_event_integrity
  BEFORE INSERT OR UPDATE ON "inventory"
  FOR EACH ROW EXECUTE FUNCTION roleplay_assert_inventory_event_campaign();
