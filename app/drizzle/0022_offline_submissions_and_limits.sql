-- White's order (2026-12-10): hosts can accept submissions while offline.
-- `accept_offline_submissions` is off by default — a host opts in from
-- their own profile. Submissions sent while the host is offline land in
-- `offline_submissions` as 'pending' and join the live queue (as
-- is_submission items, in arrival order) the next time the host goes live
-- on the platform, where they are marked 'queued'. The fairness rule
-- still applies: a submitted song must be played.
-- `max_submissions` (NULL = no limit) caps the host's outstanding
-- submissions — pending offline ones plus unplayed submission items in
-- the live session. `max_submissions_per_listener_per_day` (NULL = no
-- limit) caps how many submissions one listener name can send to this
-- host per UTC day. Both are set by the host, enforced server-side.
ALTER TABLE `artists` ADD COLUMN `accept_offline_submissions` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `max_submissions` integer;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `max_submissions_per_listener_per_day` integer;
--> statement-breakpoint
CREATE TABLE `offline_submissions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`host_artist_id` integer NOT NULL,
	`track_id` integer NOT NULL,
	`submitted_by` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL
);
