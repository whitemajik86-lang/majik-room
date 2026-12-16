-- Host blessing (White, 2026-12-16): 5 free boosts when an artist
-- signs up as a host, spent before any paid boost. Granted once ever
-- (free_boosts_granted is the guard). Existing hosts — the founder
-- included — get theirs here.
ALTER TABLE `artists` ADD COLUMN `free_boosts_balance` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `artists` ADD COLUMN `free_boosts_granted` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `artists` SET `free_boosts_balance` = 5, `free_boosts_granted` = 1 WHERE `is_host` = 1 OR `is_founder` = 1;
