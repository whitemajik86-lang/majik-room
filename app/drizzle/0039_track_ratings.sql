-- Fire / Cold weekly song ratings: one rating per listener per song
-- per week (week_key = that week's Monday, America/Chicago).
CREATE TABLE `track_ratings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`track_id` integer NOT NULL,
	`rating` text NOT NULL,
	`owner_key` text NOT NULL,
	`week_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `track_ratings_track_owner_week_unique` ON `track_ratings` (`track_id`,`owner_key`,`week_key`);
--> statement-breakpoint
ALTER TABLE `live_queue_items` ADD COLUMN `is_coldest_boost` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `offline_submissions` ADD COLUMN `is_coldest_boost` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `weekly_coldest_boosts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`week_key` text NOT NULL,
	`track_id` integer NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weekly_coldest_boosts_week_unique` ON `weekly_coldest_boosts` (`week_key`);
--> statement-breakpoint
CREATE TABLE `weekly_hottest_winners` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`week_key` text NOT NULL,
	`track_id` integer NOT NULL,
	`badge_starts_at` integer NOT NULL,
	`badge_ends_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `weekly_hottest_winners_week_unique` ON `weekly_hottest_winners` (`week_key`);
