CREATE TABLE `battles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`genre` text NOT NULL,
	`champion_track_id` integer,
	`challenger_track_id` integer,
	`champion_votes` integer DEFAULT 0 NOT NULL,
	`challenger_votes` integer DEFAULT 0 NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `battles_genre_unique` ON `battles` (`genre`);
--> statement-breakpoint
CREATE TABLE `battle_votes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`battle_id` integer NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`track_id` integer NOT NULL,
	`voter_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `battle_results` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`genre` text NOT NULL,
	`winner_track_id` integer,
	`loser_track_id` integer,
	`winner_title` text DEFAULT '' NOT NULL,
	`winner_artist_name` text DEFAULT '' NOT NULL,
	`loser_title` text DEFAULT '' NOT NULL,
	`loser_artist_name` text DEFAULT '' NOT NULL,
	`winner_votes` integer DEFAULT 0 NOT NULL,
	`loser_votes` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
