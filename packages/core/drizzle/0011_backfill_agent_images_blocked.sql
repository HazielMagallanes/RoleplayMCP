-- Existing player characters must keep the agent-image guard after the column
-- is introduced. The column is sticky in the service layer.
UPDATE "characters" SET "agent_images_blocked" = true WHERE "role" = 'pc';
