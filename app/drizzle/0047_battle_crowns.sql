-- Battle upgrade (White, 2026-12-20): the race drops to first to
-- 10, and every crown is written to a durable Crown Board record at
-- crown time. Battles reset and rotate the moment a winner is
-- crowned, so past champions can NOT be derived from live battle
-- state — this table is the record: the winning song and artist, the
-- song it beat, the final score, and the names of the signed-in
-- members who voted for the winner ("Called it"), snapshotted at
-- crown time so the board stays true even if an account later
-- changes or goes away. battle_result_id links the crown to the
-- Battle History row written in the same pass. called_it_names is a
-- JSON array of display names (guest votes carry no name and are
-- never listed). The newest crown also drives the winner's spoils:
-- front-page latest-crown line and Auto DJ priority, each for 24
-- hours from crowned_at, read at load time — no timer needed.
CREATE TABLE `battle_crowns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`battle_result_id` integer,
	`battle_id` integer NOT NULL,
	`genre` text NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`winner_track_id` integer,
	`winner_artist_id` integer,
	`winner_title` text DEFAULT '' NOT NULL,
	`winner_artist_name` text DEFAULT '' NOT NULL,
	`loser_track_id` integer,
	`loser_title` text DEFAULT '' NOT NULL,
	`loser_artist_name` text DEFAULT '' NOT NULL,
	`winner_votes` integer DEFAULT 0 NOT NULL,
	`loser_votes` integer DEFAULT 0 NOT NULL,
	`called_it_names` text DEFAULT '[]' NOT NULL,
	`crowned_at` integer NOT NULL
);
