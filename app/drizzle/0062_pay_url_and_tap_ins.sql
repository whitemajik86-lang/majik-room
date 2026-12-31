-- Pay link + tap-ins (White, 2026-12-30): artists run their own
-- money now (tips, boosts, highlights, shop sales go through the
-- artist's own link), so the artist row gains pay_url — their own
-- payment link, saved by any artist with no gate and served ungated.
-- Tap-ins: one row per listener per Chicago day; the unique index
-- makes a second tap the same day a no-op. The founder alone sees
-- the running total.
ALTER TABLE `artists` ADD COLUMN `pay_url` text;
--> statement-breakpoint
CREATE TABLE `tap_ins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_key` text NOT NULL,
	`day` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tap_ins_owner_day_unique` ON `tap_ins` (`owner_key`,`day`);
