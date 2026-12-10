ALTER TABLE `artists` ADD COLUMN `twitch_url` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `tiktok_url` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `youtube_url` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `is_live` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `live_title` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `live_started_at` integer;
