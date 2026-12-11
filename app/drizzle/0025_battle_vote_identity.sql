-- Battle voting no longer asks for a name: a vote is tied to the voter's
-- account when logged in, or to a per-browser id when not. `voter_key`
-- carries that identity (`user:<id>` / `anon:<uuid>`); `voter_name` keeps
-- the display name for logged-in voters (listener badges) and stays blank
-- for anonymous votes. Old rows are backfilled from the name they voted
-- under, so an old vote still blocks a repeat in the same round.
ALTER TABLE `battle_votes` ADD COLUMN `voter_key` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE `battle_votes` SET `voter_key` = 'name:' || lower(trim(`voter_name`)) WHERE `voter_key` = '';
