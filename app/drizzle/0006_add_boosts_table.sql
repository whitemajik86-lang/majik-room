CREATE TABLE `boosts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`track_id` integer NOT NULL,
	`host_artist_id` integer NOT NULL,
	`booster_name` text DEFAULT '' NOT NULL,
	`amount_cents` integer NOT NULL,
	`platform_fee_cents` integer DEFAULT 0 NOT NULL,
	`host_share_cents` integer DEFAULT 0 NOT NULL,
	`tier_name` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
