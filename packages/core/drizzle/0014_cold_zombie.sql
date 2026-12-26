ALTER TABLE "character_stats" ALTER COLUMN "value" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "character_stats" ALTER COLUMN "max_value" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "stat_definitions" ALTER COLUMN "min_value" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "stat_definitions" ALTER COLUMN "min_value" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "stat_definitions" ALTER COLUMN "max_value" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "stat_definitions" ALTER COLUMN "max_value" SET DEFAULT 100;--> statement-breakpoint
ALTER TABLE "stat_definitions" ALTER COLUMN "default_value" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "stat_definitions" ALTER COLUMN "default_value" SET DEFAULT 0;