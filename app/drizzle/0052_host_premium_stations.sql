-- Host Premium stations (White, 2026-12-21): two new perks.
-- (1) The named station link: the primary station row carries a
-- unique `slug` — themajikroom.com/live/<slug> — Host Premium only;
-- it stays saved through a lapse and stops resolving until the
-- premium is back. (2) A second station + a co-host: a `stations`
-- table gives every current host their station #1 (backfilled from
-- the artist row, name = station_name), a Host Premium host may add
-- one more, live sessions and offline submissions learn which
-- station they belong to, and `artists.co_host_artist_id` names the
-- host's one co-host. Nothing is deleted anywhere by a lapse.
CREATE TABLE `stations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host_artist_id` integer NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`slug` text,
	`is_primary` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stations_slug_uidx` ON `stations` (`slug`);
--> statement-breakpoint
CREATE INDEX `stations_host_idx` ON `stations` (`host_artist_id`);
--> statement-breakpoint
INSERT INTO `stations` (`host_artist_id`, `name`, `slug`, `is_primary`, `created_at`)
SELECT `id`, `station_name`, NULL, 1, `created_at` FROM `artists` WHERE `is_host` = 1 OR `is_founder` = 1;
--> statement-breakpoint
ALTER TABLE `live_sessions` ADD COLUMN `station_id` integer;
--> statement-breakpoint
UPDATE `live_sessions` SET `station_id` = (SELECT `id` FROM `stations` WHERE `stations`.`host_artist_id` = `live_sessions`.`host_artist_id` AND `stations`.`is_primary` = 1) WHERE `station_id` IS NULL;
--> statement-breakpoint
ALTER TABLE `offline_submissions` ADD COLUMN `station_id` integer;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `co_host_artist_id` integer;
