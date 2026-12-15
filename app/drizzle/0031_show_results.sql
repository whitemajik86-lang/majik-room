-- Show results recap (White's order, 2026-12-15): when a host ends
-- live, they get a results card — duration, peak listeners, tune-ins,
-- chat, requests, submissions, tips/boosts. Most of that already lives
-- in existing rows (chat, requests, queue, tips, boosts are all
-- session- or timestamp-scoped); the two stats that were not tracked
-- get columns here.
-- `peak_listeners`: highest simultaneous listening-now count seen by
-- the presence heartbeat during the session.
ALTER TABLE `live_sessions` ADD COLUMN `peak_listeners` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- `play_count`: how many times this queue item actually started
-- playing, so "most played track of the show" is a real count.
-- Backfilled from the played flag for sessions already run.
ALTER TABLE `live_queue_items` ADD COLUMN `play_count` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `live_queue_items` SET `play_count` = 1 WHERE `played` = 1;
