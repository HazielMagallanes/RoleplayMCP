DROP INDEX "campaign_chat_sessions_opencode_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_chat_sessions_opencode_idx" ON "campaign_chat_sessions" USING btree ("opencode_session_id");