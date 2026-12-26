CREATE TABLE "campaign_chat_sessions" (
	"campaign_id" uuid PRIMARY KEY NOT NULL,
	"opencode_session_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaign_chat_sessions" ADD CONSTRAINT "campaign_chat_sessions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_chat_sessions_opencode_idx" ON "campaign_chat_sessions" USING btree ("opencode_session_id");