CREATE TABLE `host_boost_tiers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host_artist_id` integer NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`blurb` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
