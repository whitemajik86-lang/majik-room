ALTER TABLE `artists` ADD COLUMN `tagline` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `genre` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `website` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `banner_blob_key` text;
--> statement-breakpoint
CREATE TABLE `artist_photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_id` integer NOT NULL,
	`blob_key` text NOT NULL,
	`caption` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
