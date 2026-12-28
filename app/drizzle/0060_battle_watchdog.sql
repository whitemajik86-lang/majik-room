-- Battle watchdog (White, 2026-12-28): flags voteBattle writes when it
-- catches a repeat vote attempt in a matchup, or a vote that arrives
-- with no human box ticked. The founder reads them in the Battle
-- Watchdog list on the Battles tab. Flags never act on their own —
-- they are the founder's eyes.
CREATE TABLE `battle_watchdog_flags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`battle_id` integer NOT NULL,
	`round` integer DEFAULT 1 NOT NULL,
	`kind` text DEFAULT '' NOT NULL,
	`voter_key` text DEFAULT '' NOT NULL,
	`browser_key` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL
);
